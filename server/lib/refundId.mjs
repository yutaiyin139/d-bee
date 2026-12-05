/**
 * 用户自助退款单号。微信虚拟支付要求长度 [8,32]，只含字母、数字、下划线和减号。
 * 同一笔支付订单每次重试都用同一个退款单号，避免重复点击打出两笔退款。
 * @param {string} orderNo 我方支付单号
 * @returns {string}
 */
export function makeRefundOrderId(orderNo) {
  const raw = String(orderNo || '').replace(/[^A-Za-z0-9_-]/g, '')
  const id = (`RF${raw}`).slice(0, 32)
  if (id.length >= 8) return id
  return (id + '00000000').slice(0, 8)
}
