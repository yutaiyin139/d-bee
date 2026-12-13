/**
 * reportMetrics 纯函数护栏（报告页一期新增）。
 *
 * 覆盖 shared/src/reportMetrics.ts 的 waterByDate / exerciseByDate / bmiCursor：
 *  - 窗口外记录被丢弃
 *  - 同日多条累加
 *  - 无记录日返回 0 结构（而非 undefined）
 *  - bmiCursor 的 15–40 截断、段界、null 不渲染游标
 *
 * 运行：npx vitest run tools/report-metrics.test.ts
 */
import { describe, expect, it } from 'vitest'
import { waterByDate, exerciseByDate, bmiCursor } from '../packages/shared/src/reportMetrics'

const DATES = ['2026-12-08', '2026-12-09', '2026-12-10']

describe('waterByDate', () => {
  it('无记录日返回 0 结构，不返回 undefined', () => {
    const map = waterByDate([], DATES)
    expect(map.size).toBe(3)
    for (const d of DATES) {
      expect(map.get(d)).toEqual({ ml: 0, entries: 0 })
    }
  })

  it('同日多条累加', () => {
    const map = waterByDate(
      [
        { log_date: '2026-12-09', amount_ml: 300 },
        { log_date: '2026-12-09', amount_ml: 250 },
        { log_date: '2026-12-10', amount_ml: 500 },
      ],
      DATES,
    )
    expect(map.get('2026-12-09')).toEqual({ ml: 550, entries: 2 })
    expect(map.get('2026-12-10')).toEqual({ ml: 500, entries: 1 })
    expect(map.get('2026-12-08')).toEqual({ ml: 0, entries: 0 })
  })

  it('窗口外记录被丢弃', () => {
    const map = waterByDate(
      [{ log_date: '2026-11-30', amount_ml: 999 }],
      DATES,
    )
    for (const d of DATES) expect(map.get(d)!.ml).toBe(0)
  })

  it('非法数值不污染累加', () => {
    const map = waterByDate(
      [
        { log_date: '2026-12-09', amount_ml: 300 },
        { log_date: '2026-12-09', amount_ml: Number.NaN },
      ],
      DATES,
    )
    expect(map.get('2026-12-09')).toEqual({ ml: 300, entries: 2 })
  })
})

describe('exerciseByDate', () => {
  it('无记录日返回 0 结构', () => {
    const map = exerciseByDate([], DATES)
    expect(map.get('2026-12-09')).toEqual({ minutes: 0, kcal: 0, count: 0 })
  })

  it('同日多条累加分钟与卡路里', () => {
    const map = exerciseByDate(
      [
        { log_date: '2026-12-09', minutes: 30, calories: 200 },
        { log_date: '2026-12-09', minutes: 15, calories: 90 },
      ],
      DATES,
    )
    expect(map.get('2026-12-09')).toEqual({ minutes: 45, kcal: 290, count: 2 })
  })

  it('窗口外记录被丢弃', () => {
    const map = exerciseByDate(
      [{ log_date: '2026-12-01', minutes: 60, calories: 400 }],
      DATES,
    )
    expect(map.get('2026-12-09')!.minutes).toBe(0)
  })
})

describe('bmiCursor', () => {
  it('15 以下截断到 0%', () => {
    expect(bmiCursor(14).pct).toBe(0)
  })

  it('40 以上截断到 100%', () => {
    expect(bmiCursor(45).pct).toBe(100)
  })

  it('段界值精确落在段界', () => {
    // 18.5 是「偏瘦/标准」界，落标准段（bandKey = standard）
    expect(bmiCursor(18.5).bandKey).toBe('standard')
    // 24 是「标准/偏重」界，落偏重段（heavy）
    expect(bmiCursor(24).bandKey).toBe('heavy')
    // 28 是「偏重/超重」界，落超重段（obese）
    expect(bmiCursor(28).bandKey).toBe('obese')
  })

  it('数值连续定位', () => {
    // 15 对应 0%，40 对应 100%，中点 27.5 对应 50%
    expect(bmiCursor(27.5).pct).toBe(50)
  })

  it('null / 非有限值返回空游标', () => {
    expect(bmiCursor(null).pct).toBeNull()
    expect(bmiCursor(undefined).pct).toBeNull()
    expect(bmiCursor(Number.NaN).pct).toBeNull()
    expect(bmiCursor(null).bandKey).toBeNull()
  })
})
