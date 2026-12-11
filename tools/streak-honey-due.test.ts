/**
 * 连续打卡补发、拍照先扣免费次数、蜜糖会员来源、饮水目标。四端同一口径。
 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { streakHoneyDue, streakMilestoneHoney } from '../packages/shared/src/streakHoney'
import { waterTargetMl } from '../src/lib/nutrition'

const root = resolve('.')
const read = (path: string) => readFileSync(resolve(root, path), 'utf8')

function daysEnding(today: string, count: number): string[] {
  const out: string[] = []
  for (let i = count - 1; i >= 0; i -= 1) {
    const d = new Date(`${today}T00:00:00Z`)
    d.setUTCDate(d.getUTCDate() - i)
    const y = d.getUTCFullYear()
    const m = String(d.getUTCMonth() + 1).padStart(2, '0')
    const day = String(d.getUTCDate()).padStart(2, '0')
    out.push(`${y}-${m}-${day}`)
  }
  return out
}

describe('补记跳档仍补发当前连续段里的每一档', () => {
  it('正好第 3 天只发 3 天那一档，日期就是今天', () => {
    const due = streakHoneyDue(daysEnding('2026-12-11', 3), '2026-12-11')
    expect(due).toEqual([{ days: 3, amount: 15, refId: '3d-2026-12-11' }])
  })

  it('一次补到第 5 天，补发第 3 天那一档', () => {
    const due = streakHoneyDue(daysEnding('2026-12-11', 5), '2026-12-11')
    expect(due).toEqual([{ days: 3, amount: 15, refId: '3d-2026-12-09' }])
  })

  it('第 7 天同时有 3 天和 7 天', () => {
    const due = streakHoneyDue(daysEnding('2026-12-11', 7), '2026-12-11')
    expect(due.map((row) => row.refId)).toEqual(['3d-2026-12-07', '7d-2026-12-11'])
    expect(due.map((row) => row.amount)).toEqual([15, 40])
  })

  it('今天没记餐不发', () => {
    expect(streakHoneyDue(daysEnding('2026-12-10', 7), '2026-12-11')).toEqual([])
  })

  it('非里程碑天数积分为 0', () => {
    expect(streakMilestoneHoney(5)).toBe(0)
  })
})

describe('四端和库函数用同一条规则', () => {
  it('今日页两端都按连续段补发', () => {
    const pages = ['src/pages/Dashboard.tsx', 'mini/src/pages/index/index.tsx'].map(read)
    expect(pages.every((text) => text.includes('streakHoneyDue(loggedDates, today)'))).toBe(true)
  })

  it('里程碑表只在共享包里写一份', () => {
    const ends = ['src/lib/invite.ts', 'mini/src/lib/invite.ts'].map(read)
    expect(ends.every((text) => text.includes("streakMilestoneHoney } from '@dbee/shared'") || text.includes('streakMilestoneHoney, type HoneyRewardKind'))).toBe(true)
    expect(ends.every((text) => !text.includes('3: 15'))).toBe(true)
  })

  it('库函数先扣免费次数，再按连续段补发，过期蜜糖会员写上来源', () => {
    const sql = [read('db/functions.sql'), read('db/migrations/0071-honey-quota-consistency.sql')]
    expect(sql.every((text) => text.indexOf('先扣当天免费次数') < text.indexOf('免费用完再扣最早到期的赠送次数'))).toBe(true)
    expect(sql.every((text) => text.includes('v_today - (v_streak - v_n)'))).toBe(true)
    expect(sql.every((text) => text.includes("source = 'honey'"))).toBe(true)
    expect(sql.every((text) => text.includes('v_source IS DISTINCT FROM \'honey\''))).toBe(true)
  })

  it('饮水目标与页面公式一致', () => {
    expect(waterTargetMl(null)).toBe(1800)
    expect(waterTargetMl(60)).toBe(1900)
    const sql = read('db/migrations/0071-honey-quota-consistency.sql')
    expect(sql.includes('(round((p_weight * 32) / 50.0))::integer * 50')).toBe(true)
    expect(sql.includes('THEN 1800')).toBe(true)
  })
})
