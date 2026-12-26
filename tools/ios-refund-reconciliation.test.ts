import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createIapHandlers } from '../server/lib/iap.mjs'

const db = new PGlite()
const monthly = 'dbee_pro_monthly'
const yearly = 'dbee_pro_yearly'
const lifetime = 'dbee_lifetime'
const monthEnd = Date.now() + 30 * 86400_000
const bundleId = 'com.dbee.selfdiscipline'
async function migration(name: string) {
  try {
    await db.exec(readFileSync(`db/migrations/${name}.sql`, 'utf8'))
  } catch (error) {
    throw new Error(`Applying migration ${name}: ${String(error)}`, { cause: error })
  }
}

beforeAll(async () => {
  await db.exec('CREATE ROLE dbee_app NOLOGIN')
  await migration('0030-schema')
  await migration('0031-app-users')
  await migration('0034-schema-migrations')
  await migration('0037-apple-iap-settlement')
  await migration('0046-wechat-xpay-settlement')
  await migration('0047-app-payment-settlement')
  await migration('0056-apple-txn-anonymize')
  await migration('0065-xpay-refund-reconcile')
  await migration('0067-refund-policy')
  await migration('0077-apple-refund-reconciliation')
  await migration('0077-apple-refund-reconciliation') // rerunning must be safe
  await db.exec(`
    INSERT INTO payment_products (product_id, plan, months, amount_cents) VALUES
      ('${monthly}', 'pro', 1, 1800), ('${yearly}', 'pro', 12, 11800), ('${lifetime}', 'lifetime', NULL, 29800)
    ON CONFLICT (product_id) DO NOTHING;
  `)
}, 30_000)

beforeEach(async () => {
  await db.exec('TRUNCATE entitlements, payment_orders, apple_transactions, apple_notifications, apple_revocation_receipts')
})
afterAll(async () => db.close())

async function rpc(name: 'settle_apple_purchase' | 'revoke_apple_purchase', args: unknown[]) {
  const { rows } = await db.query<{ r: unknown }>(
    `SELECT public.${name}(${args.map((_, i) => `$${i + 1}`).join(',')}) AS r`, args,
  )
  return rows[0].r
}

function settle(id: string, {
  product = monthly, original = id, expires = product === lifetime ? null : monthEnd,
  owner = 'ios-owner', order = null,
}: { product?: string; original?: string; expires?: number | null; owner?: string | null; order?: string | null } = {}) {
  return rpc('settle_apple_purchase', [
    owner, order, product, id, original, expires == null ? null : String(expires), null, 'Production', null,
  ])
}

const revoke = (id: string, original = id) => rpc('revoke_apple_purchase', [id, original, 'refund'])
const entitlement = async (owner = 'ios-owner') => (await db.query(
  'SELECT plan, pro_until, source FROM entitlements WHERE owner_id = $1', [owner],
)).rows[0]
const transaction = async (id: string) => (await db.query(
  'SELECT revoked, revoked_at FROM apple_transactions WHERE transaction_id = $1', [id],
)).rows[0]
const logs = async () => (await db.query(
  'SELECT notification_uuid, processed, error FROM apple_notifications ORDER BY id',
)).rows

describe('Apple 单笔撤销 / PostgreSQL', () => {
  it('退旧月订不影响买断；再退买断时回落到仍有效的年订', async () => {
    await settle('old-month')
    await settle('one-off', { product: lifetime })
    await settle('valid-year', { product: yearly, expires: monthEnd + 86400_000 })
    expect(await revoke('old-month')).toMatchObject({ revoked: true })
    expect(await entitlement()).toEqual({ plan: 'lifetime', pro_until: null, source: 'apple' })
    expect(await transaction('old-month')).toMatchObject({ revoked: true })
    expect(await transaction('valid-year')).toMatchObject({ revoked: false })
    const after = await transaction('old-month')
    expect(await revoke('old-month')).toMatchObject({ revoked: true, duplicate: true })
    expect(await transaction('old-month')).toEqual(after)
    await revoke('one-off')
    expect(await entitlement()).toEqual({
      plan: 'pro', pro_until: new Date(monthEnd + 86400_000), source: 'apple',
    })
    await revoke('valid-year')
    expect(await entitlement()).toEqual({ plan: 'free', pro_until: null, source: null })
  })

  it('同订阅组的未匹配交易不撤掉续订；先退后核销也不再发权益', async () => {
    await settle('original')
    await settle('renewal', { original: 'original', owner: null, expires: monthEnd + 86400_000 })
    expect(await revoke('missing-renewal', 'original')).toMatchObject({ deferred: true })
    expect(await revoke('renewal', 'wrong-original')).toMatchObject({ error: 'transaction_mismatch' })
    expect(await settle('missing-renewal', { original: 'original', owner: null })).toEqual({ error: 'apple_revoked' })
    expect(await transaction('renewal')).toMatchObject({ revoked: false })
    expect(await entitlement()).toMatchObject({ pro_until: new Date(monthEnd + 86400_000) })
    await revoke('renewal', 'original')
    expect(await entitlement()).toMatchObject({ pro_until: new Date(monthEnd) })
  })

  it('以期限判断剩余权益，即使历史月订使用的是迁移前的交易记录', async () => {
    await db.query(
      `INSERT INTO apple_transactions (transaction_id, original_transaction_id, owner_id, product_id, plan, expires_at)
       VALUES ('legacy', 'legacy', 'ios-owner', $1, 'pro', $2)`,
      [monthly, new Date(Date.now() - 86400_000)],
    )
    await settle('current')
    await revoke('current')
    expect(await entitlement()).toMatchObject({ plan: 'free', source: null })
  })

  it('只更新对应账号的 Apple 订单，并恢复仍有效的蜜糖权益', async () => {
    await db.query(
      "INSERT INTO entitlements (owner_id, plan, pro_until, source) VALUES ('ios-owner', 'pro', $1, 'honey')",
      [new Date(monthEnd)],
    )
    await db.query(`
      INSERT INTO payment_orders (order_no, owner_id, provider, product_id, plan, amount_cents, status, provider_txn_id)
      VALUES ('ios-order', 'ios-owner', 'apple', $1, 'lifetime', 29800, 'pending', NULL),
             ('cash-order', 'ios-owner', 'alipay', $1, 'lifetime', 29800, 'paid', 'buyout'),
             ('other-order', 'other-owner', 'apple', $1, 'lifetime', 29800, 'paid', 'buyout')
    `, [lifetime])
    await settle('buyout', { product: lifetime, order: 'ios-order' })
    await revoke('buyout')
    expect(await entitlement()).toEqual({ plan: 'pro', pro_until: new Date(monthEnd), source: 'honey' })
    expect((await db.query('SELECT order_no, status FROM payment_orders ORDER BY order_no')).rows).toEqual([
      { order_no: 'cash-order', status: 'paid' },
      { order_no: 'ios-order', status: 'refunded' },
      { order_no: 'other-order', status: 'paid' },
    ])
  })

  it('自营权益在 Apple 买断生效期间被退款时，不会在退 Apple 买断后复活', async () => {
    await db.query(
      "INSERT INTO entitlements (owner_id, plan, pro_until, source) VALUES ('ios-owner', 'pro', $1, 'alipay')",
      [new Date(monthEnd)],
    )
    await db.query(`
      INSERT INTO payment_orders (order_no, owner_id, provider, product_id, plan, amount_cents, status)
      VALUES ('cash-order', 'ios-owner', 'alipay', $1, 'pro', 1800, 'paid')
    `, [monthly])
    await settle('buyout', { product: lifetime })
    await db.exec("UPDATE payment_orders SET status = 'refunded', updated_at = clock_timestamp() WHERE order_no = 'cash-order'")
    await revoke('buyout')
    expect(await entitlement()).toEqual({ plan: 'free', pro_until: null, source: null })
  })

  it('网关可用既有函数，但不能直接改交易、退款凭证或调用内部重算', async () => {
    await db.exec('SET ROLE dbee_app')
    try {
      expect(await settle('gateway-order')).toMatchObject({ settled: true })
      expect(await revoke('gateway-order')).toMatchObject({ revoked: true })
      await expect(db.query('SELECT * FROM apple_revocation_receipts')).rejects.toThrow(/permission denied/)
      await expect(db.query("SELECT public.project_apple_entitlement('ios-owner')")).rejects.toThrow(/permission denied/)
    } finally {
      await db.exec('RESET ROLE')
    }
  })
})

// Only verification of already-signed data is substituted. The handler executes the real database RPCs.
function notification(type: string, id: string, original = id) {
  const uuid = '7bd0f07a-25cb-44ad-8241-021f4792dbdf'
  let writeToFail: string | undefined
  const iap = createIapHandlers({
    cfg: { appleBundleId: bundleId, appleAllowedEnvs: new Set(['Production']) },
    logger: { info() {}, warn() {}, error() {} },
    pool: {
      async query(sql: string, params: unknown[]) {
        if (writeToFail && sql.includes(writeToFail)) {
          writeToFail = undefined
          throw new Error('injected transient database failure')
        }
        return db.query(sql, params)
      },
    },
    verifyJwsImpl: (payload: string) => payload === 'signed-notification'
      ? {
          notificationType: type, notificationUUID: uuid,
          data: { bundleId, environment: 'Production', signedTransactionInfo: 'signed-transaction' },
        }
      : { bundleId, transactionId: id, originalTransactionId: original, productId: monthly, expiresDate: monthEnd },
  })
  return {
    uuid,
    failOnce: (op: string) => { writeToFail = op },
    async deliver() {
      let status: number | undefined
      let body: unknown
      const result = await iap.notifications({}, {
        writeHead(code: number) { status = code },
        end(payload: Buffer) { body = JSON.parse(payload.toString()) },
      }, { signedPayload: 'signed-notification' })
      return result ?? { status, body }
    },
  }
}

describe('Apple 通知重送 / 网关 + PostgreSQL', () => {
  it('业务失败返回 503；同一 UUID 重送成功并更新既有留痕', async () => {
    await settle('to-refund')
    const n = notification('REFUND', 'to-refund')
    n.failOnce('revoke_apple_purchase')
    expect(await n.deliver()).toMatchObject({ status: 503, body: { error: 'notification_retry' } })
    expect(await logs()).toEqual([{ notification_uuid: n.uuid, processed: false, error: 'notification_processing_failed' }])
    expect(await transaction('to-refund')).toMatchObject({ revoked: false })
    expect(await n.deliver()).toMatchObject({ status: 200, body: { processed: true } })
    expect(await logs()).toEqual([{ notification_uuid: n.uuid, processed: true, error: null }])
    await db.query('SELECT public.log_apple_notification($1,$2,$3,$4,$5)', [
      JSON.stringify({ notificationUUID: n.uuid, notificationType: 'REFUND' }), 'to-refund', 'to-refund', false, 'late_failure',
    ])
    expect(await logs()).toEqual([{ notification_uuid: n.uuid, processed: true, error: null }])
  })

  it('退款已提交但留痕失败仍返回 503；重送不重复撤销', async () => {
    await settle('to-refund')
    const n = notification('REFUND', 'to-refund')
    n.failOnce('log_apple_notification')
    expect(await n.deliver()).toMatchObject({ status: 503 })
    const refunded = await transaction('to-refund')
    expect(refunded).toMatchObject({ revoked: true })
    expect(await logs()).toEqual([])
    expect(await n.deliver()).toMatchObject({ status: 200, body: { processed: true } })
    expect(await n.deliver()).toMatchObject({ status: 200, body: { processed: true } })
    expect(await transaction('to-refund')).toEqual(refunded)
    expect(await logs()).toEqual([{ notification_uuid: n.uuid, processed: true, error: null }])
  })

  it('续订未解析到账号时要求重送，客户端先认领后可成功核销', async () => {
    const n = notification('DID_RENEW', 'renewal', 'first')
    expect(await n.deliver()).toMatchObject({ status: 503 })
    expect(await logs()).toEqual([{ notification_uuid: n.uuid, processed: false, error: 'owner_unresolved' }])
    await settle('first')
    expect(await n.deliver()).toMatchObject({ status: 200, body: { processed: true } })
    expect(await transaction('renewal')).toMatchObject({ revoked: false })
    expect(await logs()).toEqual([{ notification_uuid: n.uuid, processed: true, error: null }])
  })

  it('未知退款持久化后即可确认，不撤同组交易且不允许后来补发', async () => {
    await settle('original')
    const n = notification('REFUND', 'unknown', 'original')
    expect(await n.deliver()).toMatchObject({ status: 200, body: { processed: true } })
    expect(await n.deliver()).toMatchObject({ status: 200, body: { processed: true } })
    expect(await logs()).toEqual([{ notification_uuid: n.uuid, processed: true, error: null }])
    expect(await transaction('original')).toMatchObject({ revoked: false })
    expect(await settle('unknown', { original: 'original' })).toEqual({ error: 'apple_revoked' })
  })
})
