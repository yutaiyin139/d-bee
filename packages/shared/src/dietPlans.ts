/**
 * 饮食计划目录。84 份模板来自原型，食材与依据不在这里改写。
 * 页面上的「食材合计」只按食物库逐项相加，不把模板标注热量当成已经吃到的数。
 */
import { diffDateKeys } from './datefmt'
import { DIET_FOODS, DIET_PLAN_TEMPLATES } from './dietPlanCatalog'
import { DIET_PLAN_COVERS } from './dietPlanCovers'

export interface DietFood {
  id: string
  name: string
  kcal: number
  protein: number
  carbs: number
  fat: number
  serve: string
  units: readonly string[]
}

export interface DietFoodUse {
  food: string
  qty: number
  unit: string
}

export interface DietDay {
  breakfast: DietFoodUse[]
  lunch: DietFoodUse[]
  dinner: DietFoodUse[]
  snack?: DietFoodUse[]
}

export type DietMealSlot = 'breakfast' | 'lunch' | 'dinner' | 'snack'

export interface DietPlan {
  id: string
  title: string
  desc: string
  days: number
  /** 模板写明的每日热量。食材合计另算，两者不一致时都展示，不互相覆盖。 */
  daily: number
  expected: string
  tag: string
  cat: string
  evidence: string
  /** 封面地址，与计划 id 一一对应。自定义参考食谱没有封面。 */
  image: string
  marks: (string | null)[]
  meals: DietDay[]
}

export interface DietLine {
  name: string
  kcal: number
  amount: string
  protein: number
  carbs: number
  fat: number
}

export interface DietDayTotals {
  kcal: number
  protein: number
  carbs: number
  fat: number
}

export const DIET_PLAN_FILTERS = [
  '全部', '减脂', '增肌', '丰胸', '明星同款', '轻断食', '经典', '场景跟吃', '短期急救', '调理养护',
] as const

export const DIET_PLAN_FEATURED_IDS = ['shape7', 'muscle-fit', 'muscle-std', 'breast'] as const

export const DIET_MEAL_SLOTS: { id: DietMealSlot; name: string; time: string }[] = [
  { id: 'breakfast', name: '早餐', time: '07:00–09:00' },
  { id: 'lunch', name: '午餐', time: '11:30–13:30' },
  { id: 'dinner', name: '晚餐', time: '17:30–19:30' },
  { id: 'snack', name: '加餐', time: '15:00–16:00' },
]

export const DIET_PLAN_FROM_NOTE = '来自饮食计划'

const CUSTOM_CYCLE: DietDay[] = [
  { breakfast: [{ food: 'soy-milk', qty: 1, unit: '杯' }, { food: 'oatmeal', qty: 1, unit: '碗' }, { food: 'egg', qty: 1, unit: '个' }], lunch: [{ food: 'rice', qty: 1, unit: '碗' }, { food: 'chicken', qty: 1, unit: '克' }, { food: 'broccoli', qty: 1, unit: '克' }], dinner: [{ food: 'tofu', qty: 1, unit: '克' }, { food: 'mushroom', qty: 1, unit: '克' }, { food: 'sweet-potato', qty: 1, unit: '克' }] },
  { breakfast: [{ food: 'milk', qty: 1, unit: '杯' }, { food: 'egg', qty: 1, unit: '个' }, { food: 'banana', qty: 1, unit: '根' }], lunch: [{ food: 'quinoa', qty: 1, unit: '克' }, { food: 'shrimp', qty: 1, unit: '克' }, { food: 'pepper', qty: 1, unit: '个' }], dinner: [{ food: 'corn', qty: 1, unit: '根' }, { food: 'salmon', qty: 1, unit: '克' }, { food: 'cucumber', qty: 1, unit: '根' }] },
  { breakfast: [{ food: 'yogurt', qty: 1, unit: '杯' }, { food: 'oatmeal', qty: 0.8, unit: '碗' }, { food: 'apple', qty: 1, unit: '个' }], lunch: [{ food: 'rice', qty: 1, unit: '碗' }, { food: 'beef', qty: 0.8, unit: '克' }, { food: 'broccoli', qty: 1, unit: '克' }], dinner: [{ food: 'tofu', qty: 1, unit: '克' }, { food: 'rice', qty: 0.8, unit: '碗' }, { food: 'mushroom', qty: 1, unit: '克' }] },
]

export function dietFoods(): DietFood[] {
  return DIET_FOODS as unknown as DietFood[]
}

export function dietPlanTemplates(): DietPlan[] {
  return (DIET_PLAN_TEMPLATES as unknown as Omit<DietPlan, 'image'>[]).map((plan) => ({
    ...plan,
    image: DIET_PLAN_COVERS[plan.id] ?? '',
  }))
}

export function dietFoodById(id: string): DietFood | undefined {
  return dietFoods().find((food) => food.id === id)
}

export function dietPlanById(id: string): DietPlan | undefined {
  return dietPlanTemplates().find((plan) => plan.id === id)
}

export function dietPlanMatches(plan: DietPlan, filter: string): boolean {
  if (filter === '全部') return true
  return plan.cat.includes(filter)
}

export function dietSlotItems(day: DietDay, slot: DietMealSlot): DietFoodUse[] {
  return day[slot] ?? []
}

export function dietFoodPortion(food: DietFood, qty: number): string {
  const match = /^([0-9.]+)(.*)$/.exec(food.serve)
  if (match && match[2].includes('克')) return `${Math.round(Number(match[1]) * qty)} 克`
  if (match && match[2].trim()) return `${qty} ${match[2].trim()}`
  return `${qty} 份`
}

export function dietLine(item: DietFoodUse, foods?: readonly DietFood[]): DietLine | null {
  const food = foods ? foods.find((row) => row.id === item.food) : dietFoodById(item.food)
  if (!food || !Number.isFinite(item.qty) || item.qty <= 0) return null
  return {
    name: food.name,
    kcal: Math.round(food.kcal * item.qty),
    amount: dietFoodPortion(food, item.qty),
    protein: food.protein * item.qty,
    carbs: food.carbs * item.qty,
    fat: food.fat * item.qty,
  }
}

export function dietDayTotals(day: DietDay, foods?: readonly DietFood[]): DietDayTotals {
  const totals = { kcal: 0, protein: 0, carbs: 0, fat: 0 }
  for (const slot of DIET_MEAL_SLOTS) {
    for (const item of dietSlotItems(day, slot.id)) {
      const line = dietLine(item, foods)
      if (!line) continue
      totals.kcal += line.kcal
      totals.protein += line.protein
      totals.carbs += line.carbs
      totals.fat += line.fat
    }
  }
  return {
    kcal: totals.kcal,
    protein: Math.round(totals.protein),
    carbs: Math.round(totals.carbs),
    fat: Math.round(totals.fat),
  }
}

/** 各天食材合计的平均数。卡片上的热量用这个数，保证能从食材加出来。 */
export function dietPlanFoodDaily(plan: DietPlan, foods?: readonly DietFood[]): number {
  if (plan.meals.length === 0) return 0
  const sum = plan.meals.reduce((acc, day) => acc + dietDayTotals(day, foods).kcal, 0)
  return Math.round(sum / plan.meals.length)
}

export function dietMacroSplit(day: DietDay, foods?: readonly DietFood[]): { kcal: number; proteinPct: number; carbPct: number; fatPct: number } {
  let protein = 0
  let carbs = 0
  let fat = 0
  let kcal = 0
  for (const slot of DIET_MEAL_SLOTS) {
    for (const item of dietSlotItems(day, slot.id)) {
      const line = dietLine(item, foods)
      if (!line) continue
      protein += line.protein
      carbs += line.carbs
      fat += line.fat
      kcal += line.kcal
    }
  }
  const energy = protein * 4 + carbs * 4 + fat * 9
  if (energy <= 0) return { kcal, proteinPct: 0, carbPct: 0, fatPct: 0 }
  const proteinPct = Math.round((protein * 4 / energy) * 100)
  const carbPct = Math.min(100 - proteinPct, Math.round((carbs * 4 / energy) * 100))
  const fatPct = Math.max(0, 100 - proteinPct - carbPct)
  return { kcal, proteinPct, carbPct, fatPct }
}

export function dietSearchFoods(query: string, foods?: readonly DietFood[]): DietFood[] {
  const keyword = query.trim().toLowerCase()
  return [...(foods ?? dietFoods())].filter((food) => !keyword || food.name.toLowerCase().includes(keyword))
}

export function cloneDietPlan(plan: DietPlan): DietPlan {
  return JSON.parse(JSON.stringify(plan)) as DietPlan
}

function dayAt(plan: DietPlan, dayIndex: number): DietDay {
  const day = plan.meals[dayIndex]
  return {
    breakfast: [...(day?.breakfast ?? [])],
    lunch: [...(day?.lunch ?? [])],
    dinner: [...(day?.dinner ?? [])],
    snack: [...(day?.snack ?? [])],
  }
}

export function dietPlanReplaceFood(plan: DietPlan, dayIndex: number, slot: DietMealSlot, index: number, item: DietFoodUse): DietPlan {
  const next = cloneDietPlan(plan)
  const day = dayAt(next, dayIndex)
  const list = dietSlotItems(day, slot)
  if (index < 0 || index >= list.length) return plan
  list[index] = item
  day[slot] = list
  next.meals[dayIndex] = day
  return next
}

export function dietPlanAddFood(plan: DietPlan, dayIndex: number, slot: DietMealSlot, item: DietFoodUse): DietPlan {
  const next = cloneDietPlan(plan)
  const day = dayAt(next, dayIndex)
  day[slot] = [...dietSlotItems(day, slot), item]
  next.meals[dayIndex] = day
  return next
}

export function dietPlanRemoveFood(plan: DietPlan, dayIndex: number, slot: DietMealSlot, index: number): DietPlan {
  const next = cloneDietPlan(plan)
  const day = dayAt(next, dayIndex)
  const list = dietSlotItems(day, slot).filter((_, i) => i !== index)
  day[slot] = list
  next.meals[dayIndex] = day
  return next
}

export function buildCustomDietPlan(input: { days: number; goalLabel: string; dailyBudget: number | null }): DietPlan | null {
  if (input.dailyBudget == null || !Number.isFinite(input.dailyBudget) || input.dailyBudget <= 0) return null
  const days = Math.min(90, Math.max(7, Math.round(input.days)))
  const label = input.goalLabel.trim() || '当前目标'
  return {
    id: 'custom',
    title: `${label} · ${days}天参考食谱`,
    desc: '三天食材轮换，来自参考食谱。热量按食材库逐项相加；每日预算用你档案里的热量目标。',
    days,
    daily: Math.round(input.dailyBudget),
    expected: '',
    tag: '参考 · 自定义',
    cat: '专属',
    evidence: '食材是参考食谱里的三日轮换，不是按体重重新配出来的一餐。每日预算取档案中的热量目标，不按天数推算公斤数。吃的时候以食材合计和当日预算对照。',
    image: '',
    marks: [],
    meals: Array.from({ length: days }, (_, index) => JSON.parse(JSON.stringify(CUSTOM_CYCLE[index % CUSTOM_CYCLE.length])) as DietDay),
  }
}

export type DietPlanDayState = 'before' | 'active' | 'after'

export function dietPlanDayIndex(startedOn: string, date: string, days: number): { index: number; state: DietPlanDayState } | null {
  const diff = diffDateKeys(startedOn, date)
  if (diff == null || days < 1) return null
  if (diff < 0) return { index: 0, state: 'before' }
  if (diff >= days) return { index: days - 1, state: 'after' }
  return { index: diff, state: 'active' }
}

export interface DietPlanRun {
  startedOn: string
  plan: DietPlan
}

export function parseDietPlanRun(raw: string | null | undefined): DietPlanRun | null {
  if (!raw) return null
  try {
    const data = JSON.parse(raw) as DietPlanRun
    if (!data || typeof data.startedOn !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(data.startedOn)) return null
    const plan = data.plan
    if (!plan || typeof plan.id !== 'string' || typeof plan.title !== 'string') return null
    if (!Array.isArray(plan.meals) || plan.meals.length < 1) return null
    if (typeof plan.days !== 'number' || plan.days < 1) return null
    return data
  } catch {
    return null
  }
}

export function serializeDietPlanRun(run: DietPlanRun): string {
  return JSON.stringify(run)
}
