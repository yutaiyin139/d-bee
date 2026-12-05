/**
 * 在生产机上跑。只打印档位、金额、微信错误码和订单状态。
 * 不打印密钥、openid、完整单号、签名。
 */
const fs = require('fs')
const crypto = require('crypto')
const { Client } = require('/opt/dbee-gateway/node_modules/pg')

function loadEnv(path) {
  const out = {}
  for (const line of fs.readFileSync(path, 'utf8').split('\n')) {
    const s = line.trim()
    if (!s || s.startsWith('#') || !s.includes('=')) continue
    const i = s.indexOf('=')
    out[s.slice(0, i).trim()] = s.slice(i + 1).trim().replace(/^['"]|['"]$/g, '')
  }
  return out
}

function hmac(key, msg) {
  return crypto.createHmac('sha256', key).update(msg, 'utf8').digest('hex')
}

async function token(env) {
  let fromList = ''
  let secretFromList = ''
  for (const seg of (env.WECHAT_MINI_SECRETS || '').split(',')) {
    const s = seg.trim()
    const eq = s.indexOf('=')
    if (eq <= 0) continue
    fromList = s.slice(0, eq).trim()
    secretFromList = s.slice(eq + 1).trim()
    if (fromList && secretFromList) break
  }
  const appid = (env.XPAY_APPID || fromList || env.WECHAT_APPID || '').trim()
  const secret = (secretFromList || env.WECHAT_SECRET || '').trim()
  const url = 'https://api.weixin.qq.com/cgi-bin/token?' + new URLSearchParams({
    grant_type: 'client_credential', appid, secret,
  })
  const data = await fetch(url).then((r) => r.json())
  if (!data.access_token) {
    console.log('token_fail', data.errcode, String(data.errmsg || '').slice(0, 80))
    process.exit(2)
  }
  return data.access_token
}

async function xpay(env, access, uri, bodyObj) {
  const body = JSON.stringify(bodyObj)
  const paySig = hmac(env.XPAY_APP_KEY, uri + '&' + body)
  const url = 'https://api.weixin.qq.com' + uri + '?' + new URLSearchParams({
    access_token: access, pay_sig: paySig,
  })
  return fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body,
  }).then((r) => r.json())
}

function tail(s) {
  return 'tail' + String(s || '').slice(-4)
}

async function main() {
  const env = loadEnv('/etc/dbee/gateway.env')
  const access = await token(env)
  const db = new Client({
    host: '127.0.0.1',
    database: env.DBEE_DB || 'dbee',
    user: env.DBEE_USER || 'dbee_app',
    password: env.DBEE_PWD,
  })
  await db.connect()
  const { rows } = await db.query(`
    SELECT order_no, product_id, amount_cents, status, owner_id, pg_typeof(amount_cents)::text AS amt_type
    FROM payment_orders
    WHERE provider = 'wechat_xpay' AND created_at > now() - interval '1 day'
      AND (
        created_at > now() - interval '3 hours'
        OR status = 'paid'
      )
    ORDER BY created_at DESC
    LIMIT 8
  `)
  for (const row of rows) {
    const openid = String(row.owner_id || '').startsWith('wx:') ? String(row.owner_id).slice(3) : ''
    const data = openid
      ? await xpay(env, access, '/xpay/query_order', { openid, env: 0, order_id: row.order_no })
      : { errcode: -1, errmsg: 'no_openid' }
    const order = data.order || {}
    console.log([
      row.product_id,
      'cents=' + row.amount_cents,
      'pg=' + row.amt_type,
      'local=' + row.status,
      tail(row.order_no),
      'wx=' + (data.errcode ?? '?'),
      'msg=' + String(data.errmsg || '').slice(0, 100),
      'st=' + (order.status ?? '-'),
      'fee=' + (order.order_fee ?? '-'),
      'env=' + (order.env_type ?? '-'),
      'type=' + (order.order_type ?? '-'),
      'paid=' + (order.paid_fee ?? '-'),
    ].join(' '))
  }
  for (const uri of ['/xpay/query_publish_goods', '/xpay/query_upload_goods']) {
    const data = await xpay(env, access, uri, { env: 0 })
    const items = data.publish_item || data.upload_item || []
    console.log(uri, 'errcode=' + data.errcode, 'status=' + data.status, 'n=' + items.length)
    for (const item of items) {
      console.log(' item', item.id, 'price=' + (item.price ?? '-'), 'pub=' + (item.publish_status ?? '-'), 'up=' + (item.upload_status ?? '-'), 'err=' + String(item.errmsg || '').slice(0, 80))
    }
  }
  await db.end()
}

main().catch((err) => {
  console.log('probe_fail', err && err.message ? err.message.slice(0, 160) : 'error')
  process.exit(1)
})
