/**
 * 退款金额。纯函数，不读数据库。
 *
 * 规则（公示口径）：
 *   · 原路退回。不退积分、代金券、蜜糖。
 *   · 购买当天，以及自支付成功次日起的 7 天，全额退。
 *     用上海日历比较：今天早于「支付日 + 8 天」即全额。
 *     例：12 月 5 日支付，12 月 12 日仍全额，12 月 13 日起按未使用部分退。
 *   · 月会员：实付 − 已使用天数 × 每天 60 分。
 *     ¥18 按 30 天计是每天整 ¥0.60。公示里的「约 ¥0.59」是约数，
 *     用 60 分才能在用满 30 天时刚好退完，不会剩下 0.30 元。
 *   · 年会员：实付 − 已使用整月数 × 1800 分。整月按上海日历计算，
 *     1 月 31 日加一个月落到 2 月 28 日或 29 日。
 *     ¥128 用满 7 个整月还剩 ¥2，用满 8 个整月为 0。
 *     公示「约满 7 个月后不再退」指的是这笔剩余已经很少。
 *   · 终身会员：7 天内全额，之后不退。
 *   · 会员已经到期则不再退。月会员再按剩余天数封顶，不超过到期日。
 */

export const REFUND_DAILY_CENTS = 60
export const REFUND_MONTH_STANDARD_CENTS = 1800
const SHANGHAI = 'Asia/Shanghai'

function shanghaiParts(date) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: SHANGHAI,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date)
  const pick = (type) => Number(parts.find((part) => part.type === type)?.value)
  return { y: pick('year'), m: pick('month'), d: pick('day') }
}

function dayNumber(parts) {
  return Math.floor(Date.UTC(parts.y, parts.m - 1, parts.d) / 86400000)
}

function addDays(parts, days) {
  const utc = new Date(Date.UTC(parts.y, parts.m - 1, parts.d + days))
  return { y: utc.getUTCFullYear(), m: utc.getUTCMonth() + 1, d: utc.getUTCDate() }
}

function addMonths(parts, count) {
  const total = parts.y * 12 + (parts.m - 1) + count
  const y = Math.floor(total / 12)
  const monthIndex = total % 12
  const lastDay = new Date(Date.UTC(y, monthIndex + 1, 0)).getUTCDate()
  return { y, m: monthIndex + 1, d: Math.min(parts.d, lastDay) }
}

function compareDays(left, right) {
  return dayNumber(left) - dayNumber(right)
}

function wholeMonths(pay, today) {
  let count = 0
  while (count < 240 && compareDays(addMonths(pay, count + 1), today) <= 0) count += 1
  return count
}

function yuan(cents) {
  const value = Number(cents)
  if (!Number.isFinite(value) || value <= 0) return '¥0'
  return value % 100 === 0 ? `¥${value / 100}` : `¥${(value / 100).toFixed(2)}`
}

function none(message) {
  return {
    refundable: false,
    refundCents: 0,
    full: false,
    grantMonths: 0,
    keepMonths: 0,
    keepDays: 0,
    message,
  }
}

function quoted({ refundCents, price, grantMonths, keepMonths, keepDays, message }) {
  const cents = Math.max(0, Math.min(price, Math.floor(refundCents)))
  const full = cents > 0 && cents >= price
  return {
    refundable: cents > 0,
    refundCents: cents,
    full,
    grantMonths,
    keepMonths: full ? 0 : keepMonths,
    keepDays: full ? 0 : keepDays,
    message,
  }
}

/**
 * @param {object} input
 * @param {string|number|Date} input.paidAt
 * @param {string|number|Date} [input.now]
 * @param {string} input.plan
 * @param {number|null} input.months
 * @param {number} input.amountCents
 * @param {string|null} [input.entPlan]
 * @param {string|number|Date|null} [input.entUntil]
 */
export function quotePaidRefund(input) {
  const price = Math.floor(Number(input?.amountCents))
  const paid = new Date(input?.paidAt)
  const at = input?.now == null ? new Date() : new Date(input.now)
  if (!Number.isFinite(price) || price <= 0 || Number.isNaN(paid.getTime()) || Number.isNaN(at.getTime())) {
    return none('缺少支付时间，暂时不能计算退款')
  }

  const payDate = shanghaiParts(paid)
  const today = shanghaiParts(at.getTime() < paid.getTime() ? paid : at)
  const usedDays = Math.max(0, dayNumber(today) - dayNumber(payDate))
  const withinSevenDays = compareDays(today, addDays(payDate, 8)) < 0
  const months = Number(input?.months)
  const grantMonths = Number.isFinite(months) && months >= 1 ? Math.min(36, Math.floor(months)) : 1
  const lifetime = input?.plan === 'lifetime'
  const entUntil = input?.entUntil == null ? null : new Date(input.entUntil)
  const entKnown = entUntil && !Number.isNaN(entUntil.getTime())
  const expired = input?.entPlan !== 'lifetime'
    && entKnown
    && entUntil.getTime() <= at.getTime()

  if (expired) return none('会员已到期，不能再退款')

  if (lifetime) {
    if (withinSevenDays) {
      return quoted({
        refundCents: price,
        price,
        grantMonths: 0,
        keepMonths: 0,
        keepDays: 0,
        message: `购买后 7 天内可全额退回 ${yuan(price)}。钱退回原支付方式，终身会员回到购买前的到期日。`,
      })
    }
    return none('终身会员是一次性买断，购买满 7 天后不能退款')
  }

  if (withinSevenDays) {
    return quoted({
      refundCents: price,
      price,
      grantMonths,
      keepMonths: 0,
      keepDays: 0,
      message: `购买后 7 天内可全额退回 ${yuan(price)}。钱退回原支付方式，这笔订单增加的会员时长会一并收回。`,
    })
  }

  if (grantMonths >= 12) {
    const usedMonths = wholeMonths(payDate, today)
    const refundCents = Math.max(0, price - usedMonths * REFUND_MONTH_STANDARD_CENTS)
    if (usedMonths >= grantMonths || refundCents <= 0) {
      return none('年会员已使用的整月按每月 ¥18 折算后，没有可退金额')
    }
    if (refundCents >= price) {
      return quoted({
        refundCents: price,
        price,
        grantMonths,
        keepMonths: 0,
        keepDays: 0,
        message: `尚未用满 1 个整月，可全额退回 ${yuan(price)}。钱退回原支付方式，这笔订单增加的会员时长会一并收回。`,
      })
    }
    return quoted({
      refundCents,
      price,
      grantMonths,
      keepMonths: usedMonths,
      keepDays: 0,
      message: `已使用 ${usedMonths} 个整月，已使用部分按每月 ¥18 计算。可退 ${yuan(refundCents)}，退回原支付方式。`,
    })
  }

  if (usedDays >= 30) return none('月会员已使用满 30 天，不能再退款')
  let refundCents = Math.max(0, price - usedDays * REFUND_DAILY_CENTS)
  if (entKnown && input?.entPlan !== 'lifetime') {
    const leftDays = Math.max(0, dayNumber(shanghaiParts(entUntil)) - dayNumber(today))
    refundCents = Math.min(refundCents, leftDays * REFUND_DAILY_CENTS)
  }
  if (refundCents <= 0) return none('月会员按已使用天数折算后，没有可退金额')
  if (refundCents >= price) {
    return quoted({
      refundCents: price,
      price,
      grantMonths,
      keepMonths: 0,
      keepDays: 0,
      message: `可全额退回 ${yuan(price)}。钱退回原支付方式，这笔订单增加的会员时长会一并收回。`,
    })
  }
  return quoted({
    refundCents,
    price,
    grantMonths,
    keepMonths: 0,
    keepDays: usedDays,
    message: `已使用 ${usedDays} 天，按每天 ¥0.60 扣除。可退 ${yuan(refundCents)}，退回原支付方式，并保留已使用的天数。`,
  })
}
