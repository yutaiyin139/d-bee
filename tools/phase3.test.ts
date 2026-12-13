import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { applyPersonalDefault, PERSONAL_CALORIE_NOTE } from '../packages/shared/src/dailyLog'
import { buildMonthPoster } from '../packages/shared/src/monthPoster'

const personal = [{
  food_name: '番茄炒蛋',
  grams: 200,
  calories: 360,
  protein_g: 20,
  carb_g: 10,
  fat_g: 24,
  quantity_text: '200 克',
}]

describe('同一菜名用改过的热量', () => {
  it('按这次的克数换算，并注明是你的改正', () => {
    const detected = {
      food_name: '番茄炒蛋',
      grams: 100,
      calories: 999,
      protein_g: 1,
      carb_g: 1,
      fat_g: 1,
      quantity_text: '一份',
    }
    const result = applyPersonalDefault(detected, personal)
    expect(result.applied).toBe(true)
    expect(result.item.grams).toBe(100)
    expect(result.item.calories).toBe(180)
    expect(result.item.protein_g).toBe(10)
    expect(result.item.quantity_text).toBe('一份')
    expect(result.item.note).toBe(PERSONAL_CALORIE_NOTE)
    expect(result.item).not.toHaveProperty('image_url')
  })

  it('菜名不同时保留识别结果', () => {
    const detected = {
      food_name: '米饭',
      grams: 150,
      calories: 174,
      protein_g: 4,
      carb_g: 39,
      fat_g: 0,
    }
    const result = applyPersonalDefault(detected, personal)
    expect(result.applied).toBe(false)
    expect(result.item).toEqual(detected)
  })
})

describe('月报长图文案', () => {
  const today = '2026-12-07'
  const meals = [
    { log_date: '2026-12-07', calories: 1800 },
    { log_date: '2026-12-06', calories: 1800 },
    { log_date: '2026-12-05', calories: 2200 },
    { log_date: '2026-11-30', calories: 1000 },
  ]
  const weights = [
    { log_date: '2026-12-01', weight_kg: 70 },
    { log_date: '2026-12-07', weight_kg: 69.5 },
  ]

  it('只统计本月到今天，并带上月对比和体重', () => {
    const poster = buildMonthPoster({ today, targetKcal: 1800, meals, weights })
    expect(poster.title).toBe('2026年12月')
    expect(poster.leadBlanks).toBe(1)
    expect(poster.days).toHaveLength(7)
    expect(poster.days[0].logged).toBe(false)
    expect(poster.lines.join('')).toContain('本月记了 3 天，其中 2 天热量达标。')
    expect(poster.lines.join('')).toContain('有记录的日子日均 1933 kcal。')
    expect(poster.lines.join('')).toContain('体重 -0.5 kg。')
    expect(poster.lines.join('')).toContain('本月日均比上月多 93%。')
    expect(poster.lines.join('')).not.toContain('评分')
  })

  it('没有记录时不编造数字', () => {
    const poster = buildMonthPoster({ today, targetKcal: 1800, meals: [], weights: [] })
    expect(poster.lines).toEqual(['本月还没有饮食记录。'])
  })
})

describe('四端接到同一套规则', () => {
  const mainLog = readFileSync('src/pages/LogSheet.tsx', 'utf8')
  const miniLog = readFileSync('mini/src/components/LogSheet.tsx', 'utf8')
  const report = readFileSync('src/pages/ReportScreen.tsx', 'utf8')
  const miniReport = readFileSync('mini/src/pages/report/report.tsx', 'utf8')
  const shared = readFileSync('packages/shared/src/dailyLog.ts', 'utf8')
    + readFileSync('packages/shared/src/monthPoster.ts', 'utf8')

  it('拍照和文字会改用个人热量，条码包装不改', () => {
    expect(mainLog).toContain('applyPersonalDefault')
    expect(miniLog).toContain('applyPersonalDefault')
    const packaged = mainLog.slice(
      mainLog.indexOf('async function handlePackagePhoto'),
      mainLog.indexOf('async function handlePickPackagePhoto'),
    )
    expect(packaged).toContain('identifyPackagedFood')
    expect(packaged).not.toContain('applyPersonalDefault')
    expect(miniLog).not.toContain('identifyPackagedFood')
  })

  it('四端都生成同一张月报长图', () => {
    const handler = report.slice(report.indexOf('async function handleMonthPoster'), report.indexOf('const tone ='))
    const miniHandler = miniReport.slice(miniReport.indexOf('async function handleMonthPoster'), miniReport.indexOf('const bars'))
    expect(handler).toContain('buildMonthPoster')
    expect(handler).toContain('drawMonthPoster')
    expect(handler).not.toContain('openPaywall')
    expect(report).toContain('生成月报长图')
    expect(miniReport).toContain('生成月报长图')
    expect(miniReport).not.toContain('复制月报')
    expect(miniHandler).toContain('buildMonthPoster')
    expect(miniHandler).toContain('shareMonthPoster')
    expect(miniHandler).not.toContain('openPaywall')
    expect(miniHandler).not.toContain('setClipboardData')
  })

  it('不保存图片指纹', () => {
    expect(shared).not.toMatch(/fingerprint|phash|image_hash/i)
  })
})
