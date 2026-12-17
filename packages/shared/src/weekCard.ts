/**
 * 首页「近 7 天」一句话。
 * 窗口、达标口径和体重差与饮食报告的「近 7 天」相同。
 * 不打分，也不区分会员。
 */
import { roundTo } from './numfmt'

export const WEEK_CARD_DAYS = 7
export const WEEK_CARD_TITLE = '近 7 天'
export const WEEK_CARD_LINK = '查看 7 天报告'
/** 与报告「达标」相同：当日热量落在预算的 90% 到 110%。 */
export const CALORIE_TARGET_BAND = 0.1

export interface WeekMealRow {
  log_date: string
  calories: number
}

export interface WeekWeightRow {
  log_date: string
  weight_kg: number
}

export interface WeekCardModel {
  title: string
  link: string
  loggedDays: number
  onTargetDays: number
  weightChange: number | null
  sentence: string
}

function shiftIso(iso: string, delta: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1))
  dt.setUTCDate(dt.getUTCDate() + delta)
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(dt.getUTCDate()).padStart(2, '0')
  return `${dt.getUTCFullYear()}-${mm}-${dd}`
}

export function weekWindow(today: string, days = WEEK_CARD_DAYS): { start: string; end: string; dates: string[] } {
  const dates: string[] = []
  for (let i = days - 1; i >= 0; i--) dates.push(shiftIso(today, -i))
  return { start: dates[0] || today, end: today, dates }
}

export function dayWithinCalorieTarget(kcal: number, targetKcal: number): boolean {
  if (!(targetKcal > 0)) return false
  const low = targetKcal * (1 - CALORIE_TARGET_BAND)
  const high = targetKcal * (1 + CALORIE_TARGET_BAND)
  return kcal >= low && kcal <= high
}

export function dayOverCalorieTarget(kcal: number, targetKcal: number): boolean {
  return targetKcal > 0 && kcal > targetKcal * (1 + CALORIE_TARGET_BAND)
}

/** 窗口内按日期排序后，最后一次减去第一次。不足两次为 null。 */
export function weightChangeInRange(weights: WeekWeightRow[], start: string, end: string): number | null {
  const series = weights
    .filter((row) => row.log_date >= start && row.log_date <= end && Number.isFinite(Number(row.weight_kg)))
    .map((row) => ({ date: row.log_date, weight: Number(row.weight_kg) }))
    .sort((a, b) => a.date.localeCompare(b.date))
  if (series.length < 2) return null
  return roundTo(series[series.length - 1].weight - series[0].weight, 1)
}

function weightPhrase(change: number): string {
  if (change === 0) return '体重持平'
  const sign = change > 0 ? '+' : ''
  return `体重 ${sign}${change} kg`
}

export function buildWeekCard(input: {
  today: string
  targetKcal: number
  meals: WeekMealRow[]
  weights: WeekWeightRow[]
}): WeekCardModel {
  const window = weekWindow(input.today)
  const inWindow = new Set(window.dates)
  const byDate = new Map<string, number>()
  for (const meal of input.meals) {
    if (!inWindow.has(meal.log_date)) continue
    byDate.set(meal.log_date, (byDate.get(meal.log_date) ?? 0) + (Number(meal.calories) || 0))
  }
  const loggedDays = byDate.size
  let onTargetDays = 0
  for (const kcal of byDate.values()) {
    if (dayWithinCalorieTarget(kcal, input.targetKcal)) onTargetDays += 1
  }
  const weightChange = weightChangeInRange(input.weights, window.start, window.end)
  const weight = weightChange === null ? '' : `，${weightPhrase(weightChange)}`
  const sentence = loggedDays === 0
    ? `这 ${WEEK_CARD_DAYS} 天还没有饮食记录${weight}。`
    : `这 ${WEEK_CARD_DAYS} 天记了 ${loggedDays} 天，其中 ${onTargetDays} 天热量达标${weight}。`
  return {
    title: WEEK_CARD_TITLE,
    link: WEEK_CARD_LINK,
    loggedDays,
    onTargetDays,
    weightChange,
    sentence,
  }
}

export type CalendarWeekKind = 'this' | 'last'

function isoWeekday(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1)).getUTCDay()
}

/** 周日看本周（周一到今天），周一看上周（周一到周日）。其他日子不显示。 */
export function calendarWeekKind(iso: string): CalendarWeekKind | null {
  const day = isoWeekday(iso)
  if (day === 0) return 'this'
  if (day === 1) return 'last'
  return null
}

export function calendarWeekRange(today: string, kind: CalendarWeekKind): { start: string; end: string; title: string } {
  if (kind === 'this') return { start: shiftIso(today, -6), end: today, title: '本周' }
  return { start: shiftIso(today, -7), end: shiftIso(today, -1), title: '上周' }
}

export interface CalendarWeekMeal {
  log_date: string
  meal_type?: string
  calories: number
}

export function summarizeCalendarWeek(
  meals: CalendarWeekMeal[],
  start: string,
  end: string,
): { loggedDays: number; avgKcal: number; breakfastDays: number } | null {
  const byDate = new Map<string, { kcal: number; breakfast: boolean }>()
  for (const meal of meals) {
    if (meal.log_date < start || meal.log_date > end) continue
    const row = byDate.get(meal.log_date) ?? { kcal: 0, breakfast: false }
    row.kcal += Number(meal.calories) || 0
    if (meal.meal_type === 'breakfast') row.breakfast = true
    byDate.set(meal.log_date, row)
  }
  if (byDate.size === 0) return null
  let total = 0
  let breakfastDays = 0
  for (const row of byDate.values()) {
    total += row.kcal
    if (row.breakfast) breakfastDays += 1
  }
  return {
    loggedDays: byDate.size,
    avgKcal: Math.round(total / byDate.size),
    breakfastDays,
  }
}

export function calendarWeekSentence(
  title: string,
  summary: { loggedDays: number; avgKcal: number; breakfastDays: number },
): string {
  return `${title}记录 ${summary.loggedDays} 天，平均 ${summary.avgKcal} 千卡，早餐完成 ${summary.breakfastDays} 天。`
}
