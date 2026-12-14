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

  it('首页卡片不锁进会员', () => {
    const home = readFileSync('src/pages/Dashboard.tsx', 'utf8')
    const mini = readFileSync('mini/src/pages/index/index.tsx', 'utf8')
    expect(home).toMatch(/buildWeekCard/)
    expect(home).toMatch(/onOpenReport/)
    expect(mini).toMatch(/buildWeekCard/)
    expect(mini).toMatch(/\/pages\/report\/report/)
    expect(home.slice(home.indexOf('week-card'), home.indexOf('近 7 天热量迷你趋势'))).not.toMatch(/openPaywall|pro\b/)
    const mainReport = readFileSync('src/lib/report.ts', 'utf8')
    const miniReport = readFileSync('mini/src/lib/report.ts', 'utf8')
    expect(mainReport).toMatch(/dayWithinCalorieTarget/)
    expect(miniReport).toMatch(/weightChangeInRange/)
  })

  it('小程序近 7 天标题行与主工程同一套字和横向排布', () => {
    const scss = readFileSync('mini/src/pages/index/index.scss', 'utf8')
    const headAt = scss.indexOf('.mt-head {')
    const titleAt = scss.indexOf('.mt-title {')
    const lineAt = scss.indexOf('.week-card-line {')
    const head = scss.slice(headAt, titleAt)
    const title = scss.slice(titleAt, scss.indexOf('.mt-sub {'))
    const line = scss.slice(lineAt, lineAt + 240)
    expect(head).toMatch(/flex-direction:\s*row/)
    expect(head).toMatch(/justify-content:\s*space-between/)
    expect(title).toMatch(/font-family:\s*\$font-family/)
    expect(title).toMatch(/font-size:\s*27px/)
    expect(line).toMatch(/font-family:\s*\$font-family/)
    expect(line).toMatch(/font-size:\s*28px/)
    const page = readFileSync('mini/src/pages/index/index.tsx', 'utf8')
    const card = page.slice(page.indexOf('week-card'), page.indexOf('近 7 天热量'))
    expect(card).toMatch(/flexDirection:\s*'row'/)
    expect(card).toMatch(/fontSize:\s*'27rpx'/)
    expect(card).toMatch(/fontSize:\s*'28rpx'/)
    expect(scss).toMatch(/\.index\.dash\s*\{[^}]*text\s*\{[^}]*font-family:\s*\$font-family/)
  })
})
