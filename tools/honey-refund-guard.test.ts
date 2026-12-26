/**
 * 蜜糖撤销、兑换守卫，以及过期后页面显示免费版时不能再退回蜜糖。
 */
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const db = new PGlite()

async function migration(name: string) {
  try {
    await db.exec(readFileSync(`db/migrations/${name}.sql`, 'utf8'))
  } catch (error) {
    throw new Error(`Applying migration ${name}: ${String(error)}`, { cause: error })
  }
}

async function asUser(uid: string) {
  await db.query(`SELECT set_config('app.user_id', $1, false)`, [uid])
}

async function offer(owner: string) {
  const { rows } = await db.query<{ r: { points: number; days: number } | null }>(
    `SELECT public.honey_pro_refund_offer($1) AS r`,
    [owner],
  )
  return rows[0].r
}

async function undo(owner: string) {
  const { rows } = await db.query<{ r: { ok: boolean; error?: string; points?: number } }>(
    `SELECT public.undo_honey_pro($1) AS r`,
    [owner],
  )
  return rows[0].r
}

async function entitlement(owner: string) {
  const { rows } = await db.query<{ plan: string; source: string | null; active: boolean }>(
    `SELECT plan, source, COALESCE(pro_until > now(), false) AS active FROM entitlements WHERE owner_id = $1`,
    [owner],
  )
  return rows[0]
}

beforeAll(async () => {
  await db.exec('CREATE ROLE dbee_app NOLOGIN')
  for (const name of [
    '0030-schema',
    '0031-app-users',
    '0034-schema-migrations',
    '0037-apple-iap-settlement',
    '0046-wechat-xpay-settlement',
    '0047-app-payment-settlement',
    '0056-apple-txn-anonymize',
    '0065-xpay-refund-reconcile',
    '0066-user-refund',
    '0067-refund-policy',
    '0071-honey-quota-consistency',
    '0077-apple-refund-reconciliation',
    '0078-honey-refund-active-only',
  ]) await migration(name)
  await migration('0078-honey-refund-active-only')
}, 30_000)

afterAll(async () => db.close())

describe('蜜糖退款只在会员仍有效时开放', () => {
  it('有效的蜜糖会员可以预览并退回最近一笔兑换', async () => {
    await db.exec(`
      INSERT INTO entitlements (owner_id, plan, pro_until, source)
      VALUES ('honey-active', 'pro', now() + interval '12 hours', 'honey');
      INSERT INTO honey_ledger (owner_id, amount, reason) VALUES ('honey-active', -100, 'redeem');
    `)
    expect(await offer('honey-active')).toEqual({ points: 100, days: 1 })
    expect(await undo('honey-active')).toMatchObject({ ok: true, points: 100 })
    expect(await entitlement('honey-active')).toMatchObject({ plan: 'free', source: null, active: false })
    expect(await offer('honey-active')).toBeNull()
  })

  it('蜜糖会员过期后页面是免费版，不能再预览或退回蜜糖', async () => {
    await db.exec(`
      INSERT INTO entitlements (owner_id, plan, pro_until, source)
      VALUES ('honey-expired', 'pro', now() - interval '1 hour', 'honey');
      INSERT INTO honey_ledger (owner_id, amount, reason) VALUES ('honey-expired', -100, 'redeem');
    `)
    expect(await offer('honey-expired')).toBeNull()
    expect(await undo('honey-expired')).toMatchObject({ ok: false, error: 'expired' })
    expect(await entitlement('honey-expired')).toMatchObject({ plan: 'pro', source: 'honey', active: false })
    const ledger = await db.query(`SELECT reason FROM honey_ledger WHERE owner_id = 'honey-expired'`)
    expect(ledger.rows).toEqual([{ reason: 'redeem' }])
  })

  it('库内已是免费档时，即使留有兑换流水也不能退回蜜糖', async () => {
    await db.exec(`
      INSERT INTO entitlements (owner_id, plan, pro_until, source)
      VALUES ('true-free', 'free', NULL, NULL);
      INSERT INTO honey_ledger (owner_id, amount, reason) VALUES ('true-free', -2600, 'redeem');
    `)
    expect(await offer('true-free')).toBeNull()
    expect(await undo('true-free')).toMatchObject({ ok: false })
  })

  it('现金或苹果来源的有效会员不能退回蜜糖', async () => {
    await db.exec(`
      INSERT INTO entitlements (owner_id, plan, pro_until, source) VALUES
        ('paid-active', 'pro', now() + interval '10 days', 'alipay'),
        ('apple-active', 'pro', now() + interval '10 days', 'apple');
      INSERT INTO honey_ledger (owner_id, amount, reason) VALUES
        ('paid-active', -100, 'redeem'),
        ('apple-active', -100, 'redeem');
    `)
    expect(await offer('paid-active')).toBeNull()
    expect(await offer('apple-active')).toBeNull()
  })
})

describe('蜜糖兑换守卫', () => {
  async function grant(owner: string, amount: number) {
    await db.query(
      `INSERT INTO honey_ledger (owner_id, amount, reason, expires_at)
       VALUES ($1, $2, 'newbie', now() + interval '30 days')`,
      [owner, amount],
    )
  }

  async function redeem(owner: string, kind: string) {
    await asUser(owner)
    const { rows } = await db.query<{ r: boolean }>(`SELECT public.redeem_honey($1) AS r`, [kind])
    return rows[0].r
  }

  it('终身会员和仍有效的非蜜糖会员不能兑会员天数', async () => {
    await grant('life', 3000)
    await grant('apple-live', 3000)
    await grant('alipay-live', 3000)
    await db.exec(`
      INSERT INTO entitlements (owner_id, plan, pro_until, source) VALUES
        ('life', 'lifetime', NULL, 'apple'),
        ('apple-live', 'pro', now() + interval '10 days', 'apple'),
        ('alipay-live', 'pro', now() + interval '10 days', 'alipay')
    `)
    expect(await redeem('life', 'pro1Day')).toBe(false)
    expect(await redeem('apple-live', 'pro30Day')).toBe(false)
    expect(await redeem('alipay-live', 'pro1Day')).toBe(false)
  })

  it('过期后的非蜜糖会员可以再兑，来源写成 honey，随后可以撤销', async () => {
    await grant('apple-expired', 3000)
    await db.exec(`
      INSERT INTO entitlements (owner_id, plan, pro_until, source)
      VALUES ('apple-expired', 'pro', now() - interval '1 day', 'apple')
    `)
    expect(await redeem('apple-expired', 'pro1Day')).toBe(true)
    expect(await entitlement('apple-expired')).toMatchObject({ plan: 'pro', source: 'honey', active: true })
    expect(await offer('apple-expired')).toEqual({ points: 100, days: 1 })
    expect(await undo('apple-expired')).toMatchObject({ ok: true, points: 100 })
  })

  it('余额不足不能兑换；拍照兑换每天最多两次', async () => {
    await grant('broke', 10)
    await grant('scanner', 200)
    expect(await redeem('broke', 'pro1Day')).toBe(false)
    expect(await redeem('broke', 'ai1Scan')).toBe(false)
    expect(await redeem('scanner', 'ai1Scan')).toBe(true)
    expect(await redeem('scanner', 'ai1Scan')).toBe(true)
    expect(await redeem('scanner', 'ai1Scan')).toBe(false)
  })
})
