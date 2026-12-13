import { bmiBandOf, type BmiBand } from './healthPlan'

/** 报告页行为指标聚合。只处理调用方给出的连续日期，不隐式补值。 */
export interface WaterDay {
  ml: number
  entries: number
}

export interface ExerciseDay {
  minutes: number
  kcal: number
  count: number
}

export function waterByDate(
  rows: { log_date: string; amount_ml: number }[],
  dates: string[],
): Map<string, WaterDay> {
  const days = new Map<string, WaterDay>(
    dates.map((date) => [date, { ml: 0, entries: 0 }]),
  )
  for (const row of rows) {
    const day = days.get(row.log_date)
    if (!day) continue
    const amount = Number(row.amount_ml)
    day.ml += Number.isFinite(amount) ? Math.max(0, amount) : 0
    day.entries += 1
  }
  return days
}

export function exerciseByDate(
  rows: { log_date: string; minutes: number; calories: number }[],
  dates: string[],
): Map<string, ExerciseDay> {
  const days = new Map<string, ExerciseDay>(
    dates.map((date) => [date, { minutes: 0, kcal: 0, count: 0 }]),
  )
  for (const row of rows) {
    const day = days.get(row.log_date)
    if (!day) continue
    const minutes = Number(row.minutes)
    const kcal = Number(row.calories)
    day.minutes += Number.isFinite(minutes) ? Math.max(0, minutes) : 0
    day.kcal += Number.isFinite(kcal) ? Math.max(0, kcal) : 0
    day.count += 1
  }
  return days
}

export interface BmiCursor {
  /** 15–40 数值轴上的连续位置；无有效 BMI 时为 null。 */
  pct: number | null
  bandKey: BmiBand['key'] | null
}

export function bmiCursor(bmi: number | null | undefined): BmiCursor {
  if (bmi == null || !Number.isFinite(bmi)) return { pct: null, bandKey: null }
  const clamped = Math.min(40, Math.max(15, bmi))
  return {
    pct: ((clamped - 15) / 25) * 100,
    bandKey: bmiBandOf(bmi)?.key ?? null,
  }
}
