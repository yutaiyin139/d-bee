/**
 * 公示退款金额。一天一条边界，避免把 0.59 或「满 7 个月归零」写回去。
 */
import { describe, expect, it } from 'vitest'
import { quotePaidRefund, REFUND_DAILY_CENTS, REFUND_MONTH_STANDARD_CENTS } from '../server/lib/refundQuote.mjs'

const monthly = {
  plan: 'pro',
  months: 1,
  amountCents: 1800,
  entPlan: 'pro',
  entUntil: '2027-06-01T00:00:00+08:00',
}
const yearly = {
  plan: 'pro',
  months: 12,
  amountCents: 12800,
  entPlan: 'pro',
  entUntil: '2027-06-01T00:00:00+08:00',
}
const lifetime = {
  plan: 'lifetime',
  months: null,
  amountCents: 29800,
  entPlan: 'lifetime',
  entUntil: null,
}

describe('退款报价', () => {
  it('每天 60 分，30 天正好等于月费', () => {
    expect(REFUND_DAILY_CENTS * 30).toBe(1800)
  })

  it('整月扣除按月会员标准价 1800 分', () => {
    expect(REFUND_MONTH_STANDARD_CENTS).toBe(1800)
  })

  it('购买当天全额退月会员', () => {
    const quote = quotePaidRefund({ ...monthly, paidAt: '2026-12-05T10:00:00+08:00', now: '2026-12-05T23:00:00+08:00' })
    expect(quote.refundable && quote.full && quote.refundCents === 1800).toBe(true)
  })

  it('支付次日起第 7 天仍全额', () => {
    const quote = quotePaidRefund({ ...monthly, paidAt: '2026-12-05T10:00:00+08:00', now: '2026-12-12T23:30:00+08:00' })
    expect(quote.full && quote.refundCents === 1800).toBe(true)
  })

  it('第 8 天起按已使用天数扣除', () => {
    const quote = quotePaidRefund({ ...monthly, paidAt: '2026-12-05T10:00:00+08:00', now: '2026-12-13T00:30:00+08:00' })
    expect(quote.refundable && !quote.full && quote.refundCents === 1320 && quote.keepDays === 8).toBe(true)
  })

  it('用满 29 天还剩一天的钱', () => {
    const quote = quotePaidRefund({ ...monthly, paidAt: '2026-12-05T10:00:00+08:00', now: '2027-01-03T10:00:00+08:00' })
    expect(quote.refundCents).toBe(60)
  })

  it('用满 30 天不再退', () => {
    const quote = quotePaidRefund({ ...monthly, paidAt: '2026-12-05T10:00:00+08:00', now: '2027-01-04T10:00:00+08:00' })
    expect(quote.refundable).toBe(false)
  })

  it('上海时区跨日按当地日期计算', () => {
    const quote = quotePaidRefund({
      ...monthly,
      paidAt: '2026-12-05T16:00:00Z',
      now: '2026-12-13T16:00:00Z',
    })
    expect(quote.refundCents).toBe(1320)
  })

  it('会员已经到期不再退', () => {
    const quote = quotePaidRefund({
      ...monthly,
      paidAt: '2026-12-05T10:00:00+08:00',
      now: '2026-12-13T10:00:00+08:00',
      entUntil: '2026-12-12T00:00:00+08:00',
    })
    expect(quote.refundable).toBe(false)
  })

  it('月会员退款不超过到期前剩余天数', () => {
    const quote = quotePaidRefund({
      ...monthly,
      paidAt: '2026-12-05T10:00:00+08:00',
      now: '2026-12-13T10:00:00+08:00',
      entUntil: '2026-12-15T10:00:00+08:00',
    })
    expect(quote.refundCents).toBe(120)
  })

  it('年会员超过 7 天但未满整月仍全额', () => {
    const quote = quotePaidRefund({ ...yearly, paidAt: '2026-01-05T10:00:00+08:00', now: '2026-01-15T10:00:00+08:00' })
    expect(quote.full && quote.refundCents === 12800).toBe(true)
  })

  it('年会员用满 7 个整月还剩 2 元', () => {
    const quote = quotePaidRefund({ ...yearly, paidAt: '2026-01-05T10:00:00+08:00', now: '2026-08-05T10:00:00+08:00' })
    expect(quote.refundable && quote.refundCents === 200 && quote.keepMonths === 7).toBe(true)
  })

  it('年会员用满 8 个整月不再退', () => {
    const quote = quotePaidRefund({ ...yearly, paidAt: '2026-01-05T10:00:00+08:00', now: '2026-09-05T10:00:00+08:00' })
    expect(quote.refundable).toBe(false)
  })

  it('1 月 31 日到平年 2 月 28 日算满 1 个整月', () => {
    const quote = quotePaidRefund({ ...yearly, paidAt: '2025-01-31T08:00:00+08:00', now: '2025-02-28T08:00:00+08:00' })
    expect(quote.keepMonths === 1 && quote.refundCents === 11000).toBe(true)
  })

  it('闰年 2 月 28 日还没满从 1 月 31 日起的整月', () => {
    const quote = quotePaidRefund({ ...yearly, paidAt: '2024-01-31T08:00:00+08:00', now: '2024-02-28T08:00:00+08:00' })
    expect(quote.full).toBe(true)
  })

  it('闰年 2 月 29 日算满 1 个整月', () => {
    const quote = quotePaidRefund({ ...yearly, paidAt: '2024-01-31T08:00:00+08:00', now: '2024-02-29T08:00:00+08:00' })
    expect(quote.keepMonths === 1 && quote.refundCents === 11000).toBe(true)
  })

  it('终身会员 7 天内全额', () => {
    const quote = quotePaidRefund({ ...lifetime, paidAt: '2026-12-05T10:00:00+08:00', now: '2026-12-12T10:00:00+08:00' })
    expect(quote.full && quote.refundCents === 29800).toBe(true)
  })

  it('终身会员满 7 天后不退', () => {
    const quote = quotePaidRefund({ ...lifetime, paidAt: '2026-12-05T10:00:00+08:00', now: '2026-12-13T10:00:00+08:00' })
    expect(quote.refundable).toBe(false)
  })

  it('没有支付时间时不能退', () => {
    const quote = quotePaidRefund({ ...monthly, paidAt: '', now: '2026-12-05T10:00:00+08:00' })
    expect(quote.refundable).toBe(false)
  })

  it('时钟早于支付时间时按刚购买处理', () => {
    const quote = quotePaidRefund({ ...monthly, paidAt: '2026-12-05T10:00:00+08:00', now: '2026-12-05T09:00:00+08:00' })
    expect(quote.full).toBe(true)
  })
})
