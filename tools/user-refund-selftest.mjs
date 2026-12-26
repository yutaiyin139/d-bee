/**
 * 用户自助退款：7 天内全额、超过 7 天按规则部分退、苹果单不退、蜜糖兑换退回蜜糖。
 * 运行：node tools/user-refund-selftest.mjs
 */
import { generateKeyPairSync } from 'node:crypto'
import { createXpayHandlers } from '../server/lib/xpay.mjs'
import { createAppPayHandlers } from '../server/lib/apppay.mjs'
import { createUserRefundHandlers } from '../server/lib/userRefund.mjs'
import { makeRefundOrderId } from '../server/lib/refundId.mjs'
import { quotePaidRefund } from '../server/lib/refundQuote.mjs'
import { signJwt } from '../server/lib/jwt.mjs'

let failed = 0
let passed = 0
const assert = (label, ok, detail = '') => {
  if (ok) passed++
  else failed++
  console.log(`  ${ok ? '✓' : '✗'} ${label}${detail ? ' — ' + detail : ''}`)
}

const JWT_SECRET = 'test-jwt-secret-0123456789abcdef0123456789abcdef'
const OPENID = 'oMock_user_openid_12345'
const OWNER = `wx:${OPENID}`
const ORDER = 'PO20261205220000123'
const logger = { info() {}, warn() {}, error() {} }

assert('退款单号长度在 8 到 32', (() => {
  const id = makeRefundOrderId(ORDER)
  return id.length >= 8 && id.length <= 32 && /^[A-Za-z0-9_-]+$/.test(id) && id.startsWith('RF')
})())
assert('同一订单的退款单号稳定', makeRefundOrderId(ORDER) === makeRefundOrderId(ORDER))

function token() {
  return signJwt({ sub: OWNER, ver: 1 }, JWT_SECRET, 3600)
}
function req() {
  return { headers: { authorization: `Bearer ${token()}` } }
}

const xpayCfg = {
  jwtSecret: JWT_SECRET,
  xpayOfferId: '1450000001',
  xpayAppid: 'wxb7c7122de9c3ab1f',
  xpayAppKey: 'testProdAppKey0123456789abcdef',
  xpaySandboxAppKey: '',
  xpayEnv: 0,
  xpayPushToken: 'TestPushToken',
  xpayPushAesKey: 'a'.repeat(43),
  wechatSessionEncKey: 'b'.repeat(64),
  xpaySessionKeyTtlHours: 72,
  xpayApiBase: 'https://api.weixin.qq.com',
  xpayTimeoutMs: 5000,
  wechatMiniSecrets: new Map([['wxb7c7122de9c3ab1f', 'mocksecret']]),
}

let mode = 'cash'
let queryCount = 0
const refundBodies = []
const xpayFetch = async (url, init) => {
  const u = String(url)
  if (u.includes('/cgi-bin/token')) {
    return { ok: true, status: 200, json: async () => ({ access_token: 'tok', expires_in: 7200 }) }
  }
  if (u.includes('/xpay/query_order')) {
    queryCount += 1
    const status = mode === 'apple' ? 4 : (queryCount === 1 ? 4 : 8)
    return {
      ok: true,
      status: 200,
      json: async () => ({
        errcode: 0,
        order: {
          status,
          left_fee: 12800,
          paid_fee: 12800,
          order_fee: 12800,
          order_type: mode === 'apple' ? 7 : 0,
          order_id: ORDER,
        },
      }),
    }
  }
  if (u.includes('/xpay/refund_order')) {
    const body = JSON.parse(String(init?.body || '{}'))
    refundBodies.push(body)
    return { ok: true, status: 200, json: async () => ({ errcode: 0 }) }
  }
  throw new Error(`unexpected ${u}`)
}

let target = {
  order_no: ORDER,
  provider: 'wechat_xpay',
  channel: 'wechat',
  product_id: 'dbee_pro_yearly',
  plan: 'pro',
  months: 12,
  amount_cents: 12800,
  paid_at: new Date().toISOString(),
  ent_plan: 'pro',
  ent_until: new Date(Date.now() + 86400000 * 300).toISOString(),
}
let honeyOffer = null
const revokes = []
const finishes = []
const honeyUndos = []
const pool = {
  async query(sql, params) {
    const s = String(sql)
    if (s.includes('latest_refundable_order')) return { rows: [{ r: target }] }
    if (s.includes('honey_pro_refund_offer')) return { rows: [{ r: honeyOffer }] }
    if (s.includes('undo_honey_pro')) {
      honeyUndos.push(params)
      return { rows: [{ r: { ok: true, points: 100, days: 1 } }] }
    }
    if (s.includes('finish_user_refund')) {
      finishes.push(params)
      return { rows: [{ r: { ok: true } }] }
    }
    if (s.includes('revoke_xpay_purchase') || s.includes('revoke_app_payment')) {
      revokes.push(params)
      return { rows: [{ r: { revoked: true, ok: true } }] }
    }
    if (s.includes('payment_orders')) return { rows: [] }
    throw new Error(s.slice(0, 120))
  },
}

const xpay = createXpayHandlers({ cfg: xpayCfg, pool, gatewayPool: null, logger, fetchImpl: xpayFetch })
const refund = createUserRefundHandlers({ cfg: xpayCfg, pool, gatewayPool: null, logger, xpay, apppay: null })

const preview = await refund.preview(req(), {})
assert('现金单预览可以申请', preview.status === 200 && preview.body.refundable === true, JSON.stringify(preview.body))
assert('7 天内预览写明全额', typeof preview.body.message === 'string' && preview.body.message.includes('全额'))
assert('预览不返回订单号', !JSON.stringify(preview.body).includes(ORDER))

queryCount = 0
refundBodies.length = 0
const submitted = await refund.submit(req(), {})
assert('现金单退款成功并收回会员', submitted.status === 200 && submitted.body.refunded === true, JSON.stringify(submitted.body))
assert('收回函数被调用一次', revokes.length === 1)
assert('退款金额等于剩余可退金额', refundBodies[0]?.refund_fee === 12800 && refundBodies[0]?.left_fee === 12800)
assert('来源是用户自己发起', refundBodies[0]?.req_from === '2' && refundBodies[0]?.refund_reason === '3')

mode = 'apple'
target = { ...target, channel: 'apple' }
queryCount = 0
refundBodies.length = 0
revokes.length = 0
const applePreview = await refund.preview(req(), {})
assert('苹果单预览不可由我们退', applePreview.status === 200 && applePreview.body.refundable === false && applePreview.body.channel === 'apple')
const appleSubmit = await refund.submit(req(), {})
assert('苹果单提交被拒绝', appleSubmit.status === 409 && appleSubmit.body.error === 'apple_refund')
assert('苹果单没有调用退款接口', refundBodies.length === 0 && revokes.length === 0)

honeyOffer = { points: 100, days: 1 }
honeyUndos.length = 0
const honeyAfterApple = await refund.preview(req(), {})
assert('旧苹果订单不能挡住仍有效的蜜糖撤销', honeyAfterApple.body.refundable === true && honeyAfterApple.body.channel === 'honey')
honeyOffer = null

target = { ...target, channel: 'wechat', provider: 'wechat_xpay' }
mode = 'apple'
const typed = await xpay.refundPaidOrder(OWNER, target)
assert('平台订单类型为苹果时不退款', typed.status === 409 && typed.body.error === 'apple_refund')

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const pem = privateKey.export({ type: 'pkcs8', format: 'pem' })
const appCfg = {
  jwtSecret: JWT_SECRET,
  publicBaseUrl: 'https://d-bee.cn',
  wechatPayAppId: 'wx445446f6e074ca96',
  wechatPayMchid: '1900000001',
  wechatPaySerialNo: 'SERIAL',
  wechatPayPrivateKey: pem,
  wechatPayApiV3Key: 'a'.repeat(32),
  wechatPayPlatformCert: 'cert',
  alipayAppId: '',
  alipayPrivateKey: '',
  alipayPublicKey: '',
}
let appRefundBody = null
const appFetch = async (url, init) => {
  const u = String(url)
  if (u.includes('/v3/refund/domestic/refunds')) {
    appRefundBody = JSON.parse(String(init.body))
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ status: 'SUCCESS', transaction_id: 'wx-txn' }),
      json: async () => ({ status: 'SUCCESS', transaction_id: 'wx-txn' }),
    }
  }
  throw new Error(`unexpected ${u}`)
}
const apppay = createAppPayHandlers({
  cfg: appCfg, pool, gatewayPool: null, logger, fetchImpl: appFetch,
  clock: { now: () => 1700000000 }, nonceImpl: () => 'nonce-fixed-0123456789abcdef',
})
revokes.length = 0
const appResult = await apppay.refundPaidOrder(OWNER, {
  order_no: ORDER, provider: 'wechat', amount_cents: 1800,
})
assert('安卓微信退款成功', appResult.status === 200 && appResult.body.refunded === true, JSON.stringify(appResult.body))
assert('安卓退款金额与订单一致', appRefundBody?.amount?.refund === 1800 && appRefundBody?.amount?.total === 1800)
assert('安卓退款后收回会员', revokes.length === 1 && String(revokes[0]?.[2]) === 'refund')
const channels = await apppay.channels()
assert('渠道探测只暴露开关', channels.body.wechat === true && channels.body.alipay === false)
assert('渠道探测不含商户号', !JSON.stringify(channels.body).includes('1900000001'))

const partialPaidAt = new Date(Date.now() - 10 * 86400000).toISOString()
const partialUntil = new Date(Date.now() + 40 * 86400000).toISOString()
const partialQuote = quotePaidRefund({
  paidAt: partialPaidAt,
  plan: 'pro',
  months: 1,
  amountCents: 1800,
  entPlan: 'pro',
  entUntil: partialUntil,
})
assert('超过 7 天的月会员按天退', partialQuote.refundable === true && partialQuote.full === false && partialQuote.refundCents > 0 && partialQuote.refundCents < 1800, JSON.stringify(partialQuote))
target = {
  order_no: ORDER,
  provider: 'wechat_xpay',
  channel: 'wechat',
  product_id: 'dbee_pro_monthly',
  plan: 'pro',
  months: 1,
  amount_cents: 1800,
  paid_at: partialPaidAt,
  ent_plan: 'pro',
  ent_until: partialUntil,
}
mode = 'cash'
queryCount = 0
refundBodies.length = 0
revokes.length = 0
finishes.length = 0
const partialPreview = await refund.preview(req(), {})
assert('部分退款预览写出可退金额', partialPreview.body.refundable === true && partialPreview.body.refund_cents === partialQuote.refundCents)
const partialSubmit = await refund.submit(req(), {})
assert('部分退款提交成功', partialSubmit.status === 200 && partialSubmit.body.refunded === true, JSON.stringify(partialSubmit.body))
assert('部分退款只退计算出的金额', refundBodies[0]?.refund_fee === partialQuote.refundCents && refundBodies[0]?.refund_fee < refundBodies[0]?.left_fee)
assert('部分退款调整时长且不再整笔收回', finishes.length === 1 && revokes.length === 0 && finishes[0]?.[1] === partialQuote.refundCents)

appRefundBody = null
finishes.length = 0
revokes.length = 0
const appPartial = await apppay.refundPaidOrder(OWNER, {
  order_no: ORDER,
  provider: 'wechat',
  amount_cents: 1800,
  refund_cents: 1200,
  refund_full: false,
  grant_months: 1,
  keep_months: 0,
  keep_days: 10,
})
assert('安卓部分退款成功', appPartial.status === 200 && appPartial.body.refunded === true, JSON.stringify(appPartial.body))
assert('安卓部分退款金额与订单总额分开', appRefundBody?.amount?.refund === 1200 && appRefundBody?.amount?.total === 1800)
assert('安卓部分退款不整笔收回', finishes.length === 1 && revokes.length === 0)

honeyOffer = { points: 100, days: 1 }
target = null
honeyUndos.length = 0
const honeyPreview = await refund.preview(req(), {})
assert('没有现金可退时可以退回蜜糖', honeyPreview.status === 200 && honeyPreview.body.refundable === true && honeyPreview.body.channel === 'honey')
const honeySubmit = await refund.submit(req(), {})
assert('蜜糖撤销成功', honeySubmit.status === 200 && honeySubmit.body.refunded === true && honeySubmit.body.message.includes('100'))
assert('蜜糖撤销调用了退回函数', honeyUndos.length === 1)

const none = await refund.preview({ headers: {} }, { writeHead() {}, end() {} })
assert('未登录不能查询退款', none == null)

console.log(`\n${failed === 0 ? 'ok' : 'fail'} user-refund-selftest: ${passed} passed, ${failed} failed`)
process.exit(failed === 0 ? 0 : 1)
