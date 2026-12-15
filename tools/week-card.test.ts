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

  it('今日页不再放近 7 天报告入口，报告页仍用同一套达标口径', () => {
    const home = readFileSync('src/pages/Dashboard.tsx', 'utf8')
    const mini = readFileSync('mini/src/pages/index/index.tsx', 'utf8')
    const mainCss = readFileSync('src/styles.css', 'utf8')
    const miniScss = readFileSync('mini/src/pages/index/index.scss', 'utf8')
    for (const src of [home, mini, mainCss, miniScss]) {
      expect(src).not.toMatch(/week-card|buildWeekCard|查看 7 天报告/)
    }
    expect(home).not.toMatch(/onOpenReport/)
    expect(mini).not.toMatch(/\/pages\/report\/report/)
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
