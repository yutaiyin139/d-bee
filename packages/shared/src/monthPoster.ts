/**
 * 月报长图上的事实。
 * 达标口径与饮食报告相同。不打分，也不放会员才看的营养明细。
 */
import { roundTo } from './numfmt'
import { dayWithinCalorieTarget, weightChangeInRange, type WeekWeightRow } from './weekCard'

export interface MonthCompare {
  thisMonthAvg: number | null
  lastMonthAvg: number | null
  /** 变化百分数，正数表示本月日均更高 */
  deltaPct: number | null
}

export interface MonthPosterDay {
  date: string
  kcal: number
  logged: boolean
}

export interface MonthPoster {
  title: string
  lines: string[]
  /** 1 日是星期几：周一为 0 */
  leadBlanks: number
  days: MonthPosterDay[]
}

function iso(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

function addDays(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number)
  const next = new Date(Date.UTC(year, month - 1, day + days))
  return iso(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate())
}

function mondayIndex(date: string): number {
  const [year, month, day] = date.split('-').map(Number)
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay()
  return (weekday + 6) % 7
}

/** 本自然月（截至今天所在月的全部记录）与上个自然月的日均摄入。 */
export function monthCompare(
  meals: { log_date: string; calories: number }[],
  today: string,
): MonthCompare {
  const [year, month] = today.split('-').map(Number)
  const thisKey = iso(year, month, 1).slice(0, 7)
  const prev = new Date(Date.UTC(year, month - 2, 1))
  const lastKey = iso(prev.getUTCFullYear(), prev.getUTCMonth() + 1, 1).slice(0, 7)
  const sum = new Map<string, { kcal: number; days: Set<string> }>([
    [thisKey, { kcal: 0, days: new Set() }],
    [lastKey, { kcal: 0, days: new Set() }],
  ])
  for (const meal of meals) {
    const bucket = sum.get(meal.log_date.slice(0, 7))
    if (!bucket) continue
    bucket.kcal += Number(meal.calories) || 0
    bucket.days.add(meal.log_date)
  }
  const avg = (key: string) => {
    const bucket = sum.get(key)!
    return bucket.days.size > 0 ? roundTo(bucket.kcal / bucket.days.size, 0) : null
  }
  const thisMonthAvg = avg(thisKey)
  const lastMonthAvg = avg(lastKey)
  const deltaPct =
    thisMonthAvg != null && lastMonthAvg != null && lastMonthAvg > 0
      ? Math.round(((thisMonthAvg - lastMonthAvg) / lastMonthAvg) * 100)
      : null
  return { thisMonthAvg, lastMonthAvg, deltaPct }
}

export function buildMonthPoster(input: {
  today: string
  targetKcal: number
  meals: { log_date: string; calories: number }[]
  weights: WeekWeightRow[]
}): MonthPoster {
  const [year, month] = input.today.split('-').map(Number)
  const start = iso(year, month, 1)
  const byDate = new Map<string, number>()
  for (const meal of input.meals) {
    if (meal.log_date < start || meal.log_date > input.today) continue
    byDate.set(meal.log_date, (byDate.get(meal.log_date) || 0) + (Number(meal.calories) || 0))
  }
  let logged = 0
  let onTarget = 0
  for (const kcal of byDate.values()) {
    logged += 1
    if (dayWithinCalorieTarget(kcal, input.targetKcal)) onTarget += 1
  }
  const compare = monthCompare(input.meals, input.today)
  const weight = weightChangeInRange(input.weights, start, input.today)
  const lines: string[] = []
  if (logged === 0) lines.push('本月还没有饮食记录。')
  else {
    lines.push(`本月记了 ${logged} 天，其中 ${onTarget} 天热量达标。`)
    if (compare.thisMonthAvg != null) lines.push(`有记录的日子日均 ${compare.thisMonthAvg} kcal。`)
  }
  if (weight != null) lines.push(weight === 0 ? '体重持平。' : `体重 ${weight > 0 ? '+' : ''}${weight} kg。`)
  if (compare.deltaPct != null) {
    lines.push(
      compare.deltaPct === 0
        ? '本月日均与上月持平。'
        : `本月日均比上月${compare.deltaPct > 0 ? '多' : '少'} ${Math.abs(compare.deltaPct)}%。`,
    )
  }
  const days: MonthPosterDay[] = []
  for (let date = start; date <= input.today; date = addDays(date, 1)) {
    const kcal = byDate.get(date) ?? 0
    days.push({ date, kcal: Math.round(kcal), logged: byDate.has(date) })
  }
  return { title: `${year}年${month}月`, lines, leadBlanks: mondayIndex(start), days }
}
