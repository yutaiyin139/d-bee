/**
 * 年卡留存里可以算清楚的三件事：下周热量、晚饭草稿、钠和纤维一句。
 * 不改档案。确认写入和恢复公式由各端调用现有的档案保存。
 */
import { FREE_DAILY_AI, FREE_REPORT_DAYS } from './constants'

export const WEEK_KCAL_WINDOW_DAYS = 14
export const WEEK_KCAL_MIN_LOG_DAYS = 7
export const WEEK_KCAL_MIN_SPAN_DAYS = 7
export const WEEK_KCAL_PER_KG = 7700
export const WEEK_KCAL_MOVE_MAX = 150
export const WEEK_KCAL_NEED_MORE = '记录还不够，先按现在的目标。'
export const WEEK_KCAL_NEED_PROFILE = '先在「我的」补全性别、年龄、身高、体重和活动量，才能恢复公式目标。'
export const WEEK_KCAL_SAVED = '已写入每日目标。'
export const WEEK_KCAL_RESTORED = '已恢复公式目标。'
export const WEEK_KCAL_UNAVAILABLE = '周热量暂时算不出来，先按现在的目标。'
export const WEEK_KCAL_APPLY = '就按这个'
export const WEEK_KCAL_RESTORE = '恢复公式目标'
export const WEEK_KCAL_PAYWALL_REASON = '下周热量建议是会员功能。确认之后才会改每日目标。'

export const DINNER_LIGHT = '今天已经吃到目标附近，晚饭可以少吃一点。'
export const DINNER_EMPTY = '先从食物库记几餐，晚饭建议才会出现。'
export const DINNER_UNMATCHED = '常吃的食物份量对不上今天剩下的热量，可以自己选。'
export const DINNER_TITLE = '晚饭可以这样记'
export const DINNER_CONFIRM = '去确认'

export const MINERAL_SODIUM_HIGH = '今天的钠偏高。'
export const MINERAL_FIBER_LOW = '膳食纤维还差一截。'
export const MINERAL_BOTH = '今天的钠偏高，膳食纤维还差一截。'

const SODIUM_HIGH_MG = 2000
const FIBER_LOW_G = 15
const MINERAL_COVERAGE = 0.5

export interface WeekKcalMeal {
  date: string
  calories: number
}

export interface WeekKcalWeight {
  date: string
  kg: number
}

export interface WeekKcalInput {
  today: string
  gender: 'male' | 'female' | null
  goal: 'lose' | 'keep' | 'gain' | null
  weeklyRateKg: number | null
  currentTarget: number | null
  meals: readonly WeekKcalMeal[]
  weights: readonly WeekKcalWeight[]
}

export type WeekKcalSuggestion =
  | { status: 'insufficient'; sentence: string }
  | { status: 'ready'; calories: number; sentence: string }

export interface MacroTargets {
  calories: number
  protein_g: number
  carb_g: number
  fat_g: number
}

export interface DinnerFood {
  name: string
  grams: number
  calories: number
  protein_g: number
  carb_g: number
  fat_g: number
  sodium_mg?: number | null
  fiber_g?: number | null
}

export type DinnerSuggestion =
  | { status: 'hidden' }
  | { status: 'note'; message: string }
  | { status: 'plate'; title: string; items: DinnerFood[] }

export interface MineralRow {
  calories: number
  sodium_mg?: number | null
  fiber_g?: number | null
}

function shiftIso(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  dt.setUTCDate(dt.getUTCDate() + days)
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(dt.getUTCDate()).padStart(2, '0')
  return `${dt.getUTCFullYear()}-${mm}-${dd}`
}

function daySpan(start: string, end: string): number {
  const [ay, am, ad] = start.split('-').map(Number)
  const [by, bm, bd] = end.split('-').map(Number)
  const ms = Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)
  return Math.round(ms / 86400000)
}

function floorFor(gender: 'male' | 'female' | null): number {
  return gender === 'male' ? 1500 : 1200
}

function oneDecimal(n: number): number {
  return Math.round(Math.abs(n) * 10) / 10
}

export function memberExpiryNote(): string {
  return `到期后拍照回到每天 ${FREE_DAILY_AI} 次，报告回到 ${FREE_REPORT_DAYS} 天，导出和周热量建议停止。`
}

/** 近 14 天的摄入和体重，给出下周每天热量。数据不够时不给数字。 */
export function suggestWeekCalories(input: WeekKcalInput): WeekKcalSuggestion {
  const insufficient = { status: 'insufficient' as const, sentence: WEEK_KCAL_NEED_MORE }
  const start = shiftIso(input.today, -(WEEK_KCAL_WINDOW_DAYS - 1))
  const inWindow = (date: string) => date >= start && date <= input.today

  const byDay = new Map<string, number>()
  for (const meal of input.meals) {
    if (!inWindow(meal.date)) continue
    byDay.set(meal.date, (byDay.get(meal.date) ?? 0) + (Number(meal.calories) || 0))
  }
  if (byDay.size < WEEK_KCAL_MIN_LOG_DAYS) return insufficient

  const weightOn = new Map<string, number>()
  for (const row of input.weights) {
    if (!inWindow(row.date) || !Number.isFinite(row.kg) || row.kg <= 0) continue
    weightOn.set(row.date, row.kg)
  }
  const dates = [...weightOn.keys()].sort()
  if (dates.length < 2) return insufficient
  const first = dates[0]
  const last = dates[dates.length - 1]
  const span = daySpan(first, last)
  if (span < WEEK_KCAL_MIN_SPAN_DAYS) return insufficient

  let intake = 0
  for (const kcal of byDay.values()) intake += kcal
  const avgIntake = intake / byDay.size
  const deltaKg = (weightOn.get(last) ?? 0) - (weightOn.get(first) ?? 0)
  const expenditure = avgIntake - (deltaKg * WEEK_KCAL_PER_KG) / span
  const rate = Number(input.weeklyRateKg) || 0
  const goalPerDay = input.goal === 'lose' ? -(rate * WEEK_KCAL_PER_KG) / 7
    : input.goal === 'gain' ? (rate * WEEK_KCAL_PER_KG) / 7
      : 0
  const floor = floorFor(input.gender)
  let calories = Math.round(Math.max(expenditure + goalPerDay, floor))
  const current = Math.round(Number(input.currentTarget) || 0)
  if (current > 0) {
    calories = Math.min(current + WEEK_KCAL_MOVE_MAX, Math.max(current - WEEK_KCAL_MOVE_MAX, calories))
    calories = Math.max(calories, floor)
  }

  const weeklyKg = deltaKg / (span / 7)
  const shown = oneDecimal(weeklyKg)
  const pace = shown === 0
    ? '近两周体重基本没变'
    : weeklyKg < 0
      ? `近两周体重平均每周下降 ${shown} 公斤`
      : `近两周体重平均每周上升 ${shown} 公斤`
  return {
    status: 'ready',
    calories,
    sentence: `${pace}，按这个速度，下周每天 ${calories} 千卡。`,
  }
}

/** 确认后的新目标。蛋白质、脂肪、碳水按原来的比例缩放。 */
export function scaleMacroTargets(
  currentCalories: number,
  protein: number,
  carb: number,
  fat: number,
  nextCalories: number,
): MacroTargets {
  const calories = Math.max(1, Math.round(nextCalories))
  const base = Math.round(currentCalories)
  const ratio = base > 0 ? calories / base : 1
  return {
    calories,
    protein_g: Math.round((Number(protein) || 0) * ratio),
    carb_g: Math.round((Number(carb) || 0) * ratio),
    fat_g: Math.round((Number(fat) || 0) * ratio),
  }
}

function foodKey(name: string): string {
  return name.trim().toLowerCase()
}

/** 我的食物在前，其余按近 30 天出现次数。同名只留一份。 */
export function rankDinnerFoods(personal: readonly DinnerFood[], recent: readonly DinnerFood[]): DinnerFood[] {
  const seen = new Set<string>()
  const out: DinnerFood[] = []
  const usable = (food: DinnerFood) => {
    const key = foodKey(food.name)
    return !!key && food.grams > 0 && food.calories > 0 && !seen.has(key)
  }
  for (const food of personal) {
    if (!usable(food)) continue
    seen.add(foodKey(food.name))
    out.push({ ...food, name: food.name.trim() })
  }
  const counts = new Map<string, number>()
  for (const food of recent) {
    const key = foodKey(food.name)
    if (!key) continue
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  const rest = recent.filter(usable).map((food) => ({ ...food, name: food.name.trim() }))
  rest.sort((a, b) => (counts.get(foodKey(b.name)) ?? 0) - (counts.get(foodKey(a.name)) ?? 0))
  for (const food of rest) {
    const key = foodKey(food.name)
    if (seen.has(key)) continue
    seen.add(key)
    out.push(food)
  }
  return out
}

/** 午餐已记、晚餐还空时，用常吃的食物配今天剩下的热量。不自动保存。 */
export function suggestDinner(
  remainingKcal: number,
  lunchLogged: boolean,
  dinnerLogged: boolean,
  candidates: readonly DinnerFood[],
): DinnerSuggestion {
  if (!lunchLogged || dinnerLogged) return { status: 'hidden' }
  if (remainingKcal < 200) return { status: 'note', message: DINNER_LIGHT }
  const pool = candidates.filter((food) => food.calories > 0 && food.calories <= remainingKcal * 1.1).slice(0, 8)
  if (candidates.length === 0) return { status: 'note', message: DINNER_EMPTY }
  const low = remainingKcal * 0.8
  const high = remainingKcal * 1.1
  let best: DinnerFood[] | null = null
  let bestGap = Number.POSITIVE_INFINITY
  const sizes = [1, 2, 3]
  for (const size of sizes) {
    const choose = (start: number, picked: DinnerFood[]) => {
      if (picked.length === size) {
        const sum = picked.reduce((acc, food) => acc + food.calories, 0)
        if (sum < low || sum > high) return
        const gap = Math.abs(sum - remainingKcal)
        if (gap < bestGap) {
          bestGap = gap
          best = picked.slice()
        }
        return
      }
      for (let i = start; i < pool.length; i++) choose(i + 1, [...picked, pool[i]])
    }
    choose(0, [])
  }
  if (!best) return { status: 'note', message: candidates.length === 0 ? DINNER_EMPTY : DINNER_UNMATCHED }
  return { status: 'plate', title: DINNER_TITLE, items: best }
}

/**
 * 钠、纤维各看带数字的记录是否盖住当天至少一半热量。
 * 没有数字的记录不当成 0。两个都正常，或数据不够，就不显示。
 */
export function dayMineralLine(rows: readonly MineralRow[]): string | null {
  const total = rows.reduce((sum, row) => sum + (Number(row.calories) || 0), 0)
  if (total <= 0) return null
  const sodiumRows = rows.filter((row) => row.sodium_mg != null && Number.isFinite(Number(row.sodium_mg)))
  const fiberRows = rows.filter((row) => row.fiber_g != null && Number.isFinite(Number(row.fiber_g)))
  const sodiumCover = sodiumRows.reduce((sum, row) => sum + (Number(row.calories) || 0), 0) / total
  const fiberCover = fiberRows.reduce((sum, row) => sum + (Number(row.calories) || 0), 0) / total
  const sodium = sodiumRows.reduce((sum, row) => sum + (Number(row.sodium_mg) || 0), 0)
  const fiber = fiberRows.reduce((sum, row) => sum + (Number(row.fiber_g) || 0), 0)
  const highSodium = sodiumCover >= MINERAL_COVERAGE && sodium > SODIUM_HIGH_MG
  const lowFiber = fiberCover >= MINERAL_COVERAGE && fiber < FIBER_LOW_G
  if (highSodium && lowFiber) return MINERAL_BOTH
  if (highSodium) return MINERAL_SODIUM_HIGH
  if (lowFiber) return MINERAL_FIBER_LOW
  return null
}
