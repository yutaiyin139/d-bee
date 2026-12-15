/**
 * 四端共用的退款文案。小程序、网页、安卓、iPhone 都读这里，避免各写一句。
 * 具体能退多少由服务端按公示规则计算，确认框直接展示那句话。
 * 苹果支付不能由我们退钱，文案只说明去 App Store 申请。
 */

export const REFUND_BUTTON = '申请退款'
export const REFUND_HONEY_BUTTON = '退回蜜糖'
export const REFUND_APPLE_BUTTON = '如何申请退款'
export const REFUND_WORKING = '正在提交退款…'
export const REFUND_PENDING = '退款已提交，钱会退回原支付方式。会员时长会按这笔订单调整，重新打开本页即可看到。'
export const REFUND_DONE = '退款已处理。钱退回原支付方式，会员时长已按这笔订单调整。'
/** 申请结果既无 message 也非 pending/refunded 时的兜底（不得谎报「退款已处理」） */
export const REFUND_FAILED = '退款没有完成，请稍后重试'
export const REFUND_APPLE_BODY = '这笔是苹果支付。请用付款的 Apple ID 打开 App Store，点头像进入购买记录，找到自律蜜蜂后点「报告问题」，再选「请求退款」。也可以打开 reportaproblem.apple.com。'
export const REFUND_RULE_SUMMARY = '购买后 7 天内（自支付成功次日起算，含购买当天）可全额退款。满 7 天后，月会员按每天 ¥0.60 扣除已使用天数（¥18 按 30 天计），年会员已使用的整月按每月 ¥18 从实付金额中扣除，用满 8 个整月后不再退；终身会员满 7 天不退。钱退回原支付方式，不退积分、代金券和蜜糖。用蜜糖兑换的会员，撤销时退回蜜糖，蜜糖不能提现。'

export function refundConfirmText(message?: string | null, amountCents?: number | null): string {
  const text = typeof message === 'string' ? message.trim() : ''
  if (text) return `确认申请退款？${text}`
  const cents = Number(amountCents)
  const yuan = Number.isFinite(cents) && cents > 0
    ? `（${cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2)} 元）`
    : ''
  return `确认申请退款${yuan}？钱退回原支付方式，并按未使用的时长调整会员。`
}
