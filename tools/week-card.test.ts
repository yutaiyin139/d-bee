import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  buildWeekCard,
  dayOverCalorieTarget,
  dayWithinCalorieTarget,
} from '../packages/shared/src/weekCard'

describe('近 7 天一句话', () => {
  const today = '2026-12-07'
  const meals = [
    { log_date: '2026-12-07', calories: 1800 },
    { log_date: '2026-12-06', calories: 900 },
    { log_date: '2026-12-06', calories: 900 },
    { log_date: '2026-12-05', calories: 2200 },
    { log_date: '2026-12-01', calories: 1000 },
  ]
  const weights = [
    { log_date: '2026-11-01', weight_kg: 80 },
    { log_date: '2026-12-02', weight_kg: 70 },
    { log_date: '2026-12-07', weight_kg: 69.6 },
  ]

  it('记了几天、达标几天、窗口内体重差', () => {
    const card = buildWeekCard({ today, targetKcal: 1800, meals, weights })
    expect(card.loggedDays).toBe(4)
    expect(card.onTargetDays).toBe(2)
    expect(card.weightChange).toBe(-0.4)
    expect(dayWithinCalorieTarget(1620, 1800)).toBe(true)
    expect(dayWithinCalorieTarget(1980, 1800)).toBe(true)
    expect(dayOverCalorieTarget(1981, 1800)).toBe(true)
    expect(card.sentence).toBe('这 7 天记了 4 天，其中 2 天热量达标，体重 -0.4 kg。')
    expect(card.sentence).not.toMatch(/评分|状态分|优秀|良好/)
  })

  it('没有记录、只有一次体重时不编造变化', () => {
    const card = buildWeekCard({
      today,
      targetKcal: 1800,
      meals: [],
      weights: [{ log_date: '2026-12-07', weight_kg: 70 }],
    })
    expect(card.loggedDays).toBe(0)
    expect(card.weightChange).toBeNull()
    expect(card.sentence).toBe('这 7 天还没有饮食记录。')
  })

  /*
   * 📌 2026-12-22 整改：本组断言原先钉的是「今日页**不再放**近 7 天报告入口」。
   * 但 33c1048（2026-12-17「记录更省事，年卡留存四件事四端对齐」）**有意**在两端
   * 今日页恢复了该入口（主端 `week-summary` 按钮 → onOpenReport；mini `week-summary`
   * → navigateTo('/pages/report/report')），提交时未同步本护栏 → 断言自 12-17 起即为
   * 存量红（非回归、非本次 iOS 整改引入）。
   *
   * 护栏职责随之升级：入口的存在与否属产品决策（已定：要有），护栏该钉的是
   * **两端同源**——一句话必须出自 shared 的 calendarWeekSentence（而不是各端自己拼、
   * 或退回旧的 buildWeekCard 周卡口径），入口文案两端逐字一致，且点击后落到同一份
   * 报告页口径。任何一端单独漂移都应变红。
   */
  describe('今日页近 7 天入口必须两端同源（33c1048 起为有意功能）', () => {
    const home = readFileSync('src/pages/Dashboard.tsx', 'utf8')
    const mini = readFileSync('mini/src/pages/index/index.tsx', 'utf8')
    const mainCss = readFileSync('src/styles.css', 'utf8')
    const miniScss = readFileSync('mini/src/pages/index/index.scss', 'utf8')
    const BOTH = [home, mini]

    it('两端今日页一句话都必须出自 shared calendarWeekSentence（禁止各端自拼）', () => {
      expect(
        BOTH.every((src) => /calendarWeekSentence\(/.test(src)),
        '有一端今日页的「近 7 天一句话」不是走 shared calendarWeekSentence → 两端口径会各自漂移',
      ).toBe(true)
    })

    it('两端今日页都禁止退回旧周卡口径 buildWeekCard / week-card（与报告页周卡不同源）', () => {
      expect(
        [...BOTH, mainCss, miniScss].every((src) => !/week-card|buildWeekCard/.test(src)),
        '今日页又出现了 buildWeekCard / week-card → 今日页与报告页会各算一套「近 7 天」',
      ).toBe(true)
    })

    it('两端入口文案逐字一致（查看 7 天报告）', () => {
      expect(
        BOTH.every((src) => /查看 7 天报告/.test(src)),
        '有一端今日页入口文案缺「查看 7 天报告」或改写 → 四端文案分叉',
      ).toBe(true)
    })

    it('主端入口点击必须走 onOpenReport（不是自建第二套报告渲染）', () => {
      expect(/onOpenReport\?\.\(\)|onOpenReport\(/.test(home)).toBe(true)
    })

    it('mini 入口点击必须跳报告页路由（不是自建第二套报告渲染）', () => {
      expect(/navigateTo\(\{ url: '\/pages\/report\/report' \}\)/.test(mini)).toBe(true)
    })

    it('报告页两端仍用同一套达标口径与「近 7 天」标签', () => {
      const mainReport = readFileSync('src/lib/report.ts', 'utf8')
      const miniReport = readFileSync('mini/src/lib/report.ts', 'utf8')
      const mainPage = readFileSync('src/pages/ReportScreen.tsx', 'utf8')
      const miniPage = readFileSync('mini/src/pages/report/report.tsx', 'utf8')
      expect(mainReport).toMatch(/dayWithinCalorieTarget/)
      expect(miniReport).toMatch(/weightChangeInRange/)
      expect(mainPage).toMatch(/label: '近 7 天'/)
      expect(miniPage).toMatch(/label: '近 7 天'/)
    })
  })
})
