/**
 * 饮食计划目录。84 份模板来自原型，食材与依据不在这里改写。
 * 页面上的「食材合计」只按食物库逐项相加，不把模板标注热量当成已经吃到的数。
 */
import { diffDateKeys, shiftDateKey } from './datefmt'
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
  /** 封面地址。参考食谱用 custom.jpg，其余与计划 id 一一对应。 */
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
  /** 参考份量能折成克时给出。碗、个、杯没有克数，记入后改正不能按 1 克放大热量。 */
  grams: number | null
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

export const CUSTOM_DIET_COVER = '/plan-covers/custom.jpg'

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

/** 全部：推荐单独成组，其余进「更多」。某个分类：匹配的计划都列出，推荐位不再被藏起来。 */
export function dietPlanGallery(plans: readonly DietPlan[], featuredIds: readonly string[], filter: string): { featured: DietPlan[]; more: DietPlan[] } {
  const featuredSet = new Set(featuredIds)
  const featured = filter === '全部' ? plans.filter((plan) => featuredSet.has(plan.id)) : []
  const more = plans.filter((plan) => dietPlanMatches(plan, filter) && (filter !== '全部' || !featuredSet.has(plan.id)))
  return { featured, more }
}

export function dietSlotItems(day: DietDay, slot: DietMealSlot): DietFoodUse[] {
  return day[slot] ?? []
}

export const DIET_COUNT_MAX = 12
export const DIET_GRAM_MAX = 500
/** 按「个」计的食物：中 = 目录里的 1 个，小是半个，大是 1.5 个。 */
export const DIET_PIECE_SIZE: Record<string, number> = { 小: 0.5, 中: 1, 大: 1.5 }

export function dietPieceSize(unit: string): number | null {
  const factor = DIET_PIECE_SIZE[unit]
  return factor == null ? null : factor
}

export function dietServeMeasure(serve: string): { amount: number; unit: string } {
  const text = serve.trim()
  const half = /^半\s*(.*)$/.exec(text)
  if (half) return { amount: 0.5, unit: half[1].trim() || '份' }
  const match = /^([0-9.]+)\s*(.*)$/.exec(text)
  if (!match) return { amount: 1, unit: '' }
  const amount = Number(match[1])
  return { amount: Number.isFinite(amount) && amount > 0 ? amount : 1, unit: match[2].trim() }
}

/** 编辑器能算清的单位。克、毫升只在参考量本身就是这个单位时出现。 */
export function dietEditorUnits(food: DietFood): string[] {
  const serve = dietServeMeasure(food.serve)
  if (serve.unit === '个' && serve.amount === 1) {
    const extra = food.units.filter((unit) => unit !== '个' && unit !== '克' && unit !== '毫升')
    return ['小', '中', '大', ...extra]
  }
  if (serve.unit.includes('克')) return ['份', '克']
  const base = serve.unit || '份'
  if (serve.amount === 1 || base === '份') return [base]
  return ['份', base]
}

export function dietEditorStops(unit: string): number[] {
  const max = unit === '克' ? DIET_GRAM_MAX : DIET_COUNT_MAX
  return Array.from({ length: max + 1 }, (_, n) => n)
}

function formatMeasure(value: number): string {
  const rounded = Math.round(value * 100) / 100
  if (Math.abs(rounded - Math.round(rounded)) < 0.001) return String(Math.round(rounded))
  return String(rounded)
}

/** 滚轮上的数换成食物库的份数。小/中/大按个数缩放；份是 1 份；克和「3颗」按参考量拆开。 */
export function dietEditorToServeQty(food: DietFood, shown: number, unit: string): number {
  if (!(shown > 0)) return 0
  const size = dietPieceSize(unit)
  if (size != null) return shown * size
  if (unit === '份') return shown
  const serve = dietServeMeasure(food.serve)
  if (unit === '克') {
    if (!serve.unit.includes('克')) return 0
    return shown / serve.amount
  }
  if (unit === serve.unit && serve.amount > 0) return shown / serve.amount
  return shown
}

/** 已保存的份数换成滚轮上的数。 */
export function dietServeQtyToShown(food: DietFood, serveQty: number, unit: string): number {
  const safe = Number.isFinite(serveQty) && serveQty > 0 ? serveQty : 0
  const size = dietPieceSize(unit)
  if (size != null) return size > 0 ? safe / size : safe
  if (unit === '份') return safe
  const serve = dietServeMeasure(food.serve)
  if (unit === '克') {
    if (!serve.unit.includes('克')) return safe
    return safe * serve.amount
  }
  if (unit === serve.unit && serve.amount > 0) return safe * serve.amount
  return safe
}

export function dietEditorHint(food: DietFood, unit: string): string {
  const serve = dietServeMeasure(food.serve)
  const piece = serve.unit || '份'
  if (unit === '小') return `小 = 半${piece}`
  if (unit === '中') return `中 = 1${piece}`
  if (unit === '大') return `大 = 1.5${piece}`
  if (unit === '份') return `1 份 = ${food.serve}`
  return `参考 ${food.serve}`
}

export function dietFoodPortion(food: DietFood, qty: number): string {
  const serve = dietServeMeasure(food.serve)
  if (!serve.unit) return `${formatMeasure(qty)} 份`
  if (serve.unit.includes('克')) return `${Math.round(serve.amount * qty)} 克`
  return `${formatMeasure(serve.amount * qty)} ${serve.unit}`
}

/** 这一份能折成克才返回克数。碗、个、杯、根没有可靠克数，返回 null。 */
export function dietFoodGrams(food: DietFood, qty: number): number | null {
  const serve = dietServeMeasure(food.serve)
  if (!serve.unit.includes('克') || !(qty > 0)) return null
  const grams = Math.round(serve.amount * qty)
  return grams > 0 ? grams : null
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
    grams: dietFoodGrams(food, item.qty),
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

/** 参考食谱三日轮换里会出现的食材，供打开详情前提前取出小图。 */
export function customDietFoodIds(): string[] {
  const ids = new Set<string>()
  for (const day of CUSTOM_CYCLE) {
    for (const slot of ['breakfast', 'lunch', 'dinner', 'snack'] as const) {
      for (const item of day[slot] ?? []) ids.add(item.food)
    }
  }
  return [...ids]
}

function cloneDietDay(day: DietDay): DietDay {
  return {
    breakfast: day.breakfast.map((item) => ({ ...item })),
    lunch: day.lunch.map((item) => ({ ...item })),
    dinner: day.dinner.map((item) => ({ ...item })),
    snack: day.snack?.map((item) => ({ ...item })),
  }
}

function eachDietUse(day: DietDay, visit: (item: DietFoodUse) => void) {
  for (const slot of ['breakfast', 'lunch', 'dinner', 'snack'] as const) {
    for (const item of day[slot] ?? []) visit(item)
  }
}

/**
 * 食材种类不动，只把份量调到贴近这一天的热量预算。
 * 先按整天比例缩放，再把差额补到热量最高的一项上，避免四舍五入后偏离预算。
 */
export function scaleDietDayToBudget(day: DietDay, budget: number): DietDay {
  const next = cloneDietDay(day)
  const raw = dietDayTotals(next).kcal
  if (!(raw > 0) || !(budget > 0)) return next
  const factor = budget / raw
  eachDietUse(next, (item) => {
    item.qty = Math.max(0.05, Math.round(item.qty * factor * 100) / 100)
  })
  for (let pass = 0; pass < 4; pass += 1) {
    const gap = budget - dietDayTotals(next).kcal
    if (Math.abs(gap) <= 2) break
    let best: DietFoodUse | null = null
    let bestKcal = -1
    for (const slot of ['breakfast', 'lunch', 'dinner', 'snack'] as const) {
      for (const item of next[slot] ?? []) {
        const line = dietLine(item)
        if (line && line.kcal > bestKcal) {
          best = item
          bestKcal = line.kcal
        }
      }
    }
    if (!best) break
    const food = dietFoodById(best.food)
    if (!food || !(food.kcal > 0)) break
    best.qty = Math.max(0.05, Math.round((best.qty + gap / food.kcal) * 100) / 100)
  }
  return next
}

/** 目标和食材日均差得开时才提示。差在 30 千卡以内视为已经贴住预算。 */
export function dietPlanCalorieGapNote(statedDaily: number, foodDaily: number): string | null {
  if (!Number.isFinite(statedDaily) || !Number.isFinite(foodDaily)) return null
  if (Math.abs(statedDaily - foodDaily) <= 30) return null
  return `目标每日 ${statedDaily} 千卡，食材逐项相加的日均是 ${foodDaily} 千卡。记入时按食材合计。`
}

/** 食谱上的每日热量和体重方案预算差得开时才提示。差在 30 千卡以内视为同一档。 */
export function dietPlanProfileBudgetNote(planDaily: number, profileBudget: number | null | undefined): string | null {
  if (profileBudget == null || !Number.isFinite(profileBudget) || profileBudget <= 0) return null
  if (!Number.isFinite(planDaily)) return null
  const plan = Math.round(planDaily)
  const budget = Math.round(profileBudget)
  if (Math.abs(plan - budget) <= 30) return null
  return `体重方案现在是每日 ${budget} 千卡，这份食谱仍按 ${plan} 千卡。记入不会改体重方案里的预算。`
}

/** 按新的热量预算重排每一天的份量。已经记入的饮食不在这份食谱里，不会被改写。 */
export function rescaleDietPlanToBudget(plan: DietPlan, budget: number): DietPlan {
  const rounded = Math.round(budget)
  const next = cloneDietPlan(plan)
  if (!(rounded > 0)) return next
  next.daily = rounded
  next.meals = next.meals.map((day) => scaleDietDayToBudget(day, rounded))
  return next
}

export function buildCustomDietPlan(input: { days: number; goalLabel: string; dailyBudget: number | null }): DietPlan | null {
  if (input.dailyBudget == null || !Number.isFinite(input.dailyBudget) || input.dailyBudget <= 0) return null
  const days = Math.min(90, Math.max(7, Math.round(input.days)))
  const budget = Math.round(input.dailyBudget)
  const label = input.goalLabel.trim() || '当前目标'
  return {
    id: 'custom',
    title: `${label} · ${days}天参考食谱`,
    desc: '三天食材轮换。每一天的份量按你的热量预算调整，记入后写入当天饮食。',
    days,
    daily: budget,
    expected: '',
    tag: '参考 · 自定义',
    cat: '专属',
    evidence: '食材种类是固定的三日轮换，份量按档案里的每日热量预算放大或缩小，使食材合计贴近预算。不按天数推算公斤数。计划天数走完后自动结束，已经记入的饮食保留。',
    image: CUSTOM_DIET_COVER,
    marks: [],
    meals: Array.from({ length: days }, (_, index) => scaleDietDayToBudget(
      JSON.parse(JSON.stringify(CUSTOM_CYCLE[index % CUSTOM_CYCLE.length])) as DietDay,
      budget,
    )),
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

export type DietPlanRunStatus = 'active' | 'paused' | 'ended'

export interface DietPlanRun {
  id: number
  startedOn: string
  status: DietPlanRunStatus
  pausedDayIndex?: number | null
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

/**
 * 暂停时记下的天序号：当天处于计划第几天（0-based）。
 * 已到期（第 days 天之后）返回 null，调用方应直接结束而非暂停。
 */
export function dietPlanPauseDayIndex(startedOn: string, date: string, days: number): number | null {
  const placed = dietPlanDayIndex(startedOn, date, days)
  if (!placed || placed.state !== 'active') return null
  return placed.index
}

/**
 * 恢复时平移开始日，使恢复当天仍是暂停时的第 N 天：startedOn' = today - pausedDayIndex。
 * 非法输入返回 null。
 */
export function dietPlanResumeStartOn(today: string, pausedDayIndex: number): string | null {
  if (!Number.isInteger(pausedDayIndex) || pausedDayIndex < 0) return null
  return shiftDateKey(today, -pausedDayIndex)
}

/** 同时最多保留的未结束计划数（active + paused）。启动第 3 份前须先结束一份。 */
export const DIET_PLAN_OPEN_LIMIT = 2

/**
 * 判断能否开始一份新计划。
 * - mode='pause'：旧 active 被挤成 paused（名额 +1），故 openCount 必须 < LIMIT；
 * - mode='end'：旧 active 被结束（名额 -1 再 +1，持平），故 openCount 必须 ≤ LIMIT。
 */
export function dietPlanCanStart(openCount: number, mode: 'pause' | 'end'): boolean {
  if (mode === 'pause') return openCount < DIET_PLAN_OPEN_LIMIT
  return openCount <= DIET_PLAN_OPEN_LIMIT
}

/**
 * 是否为「同一份计划」——用于「不允许同时存在两份相同计划」的判定。
 *
 * 模板计划：id 即唯一身份（同一模板只应有一份在执行/暂停）。
 * 自定义计划：id 恒为 'custom'（见 buildCustomDietPlan），故用标题区分——
 *   标题含「目标 + 天数」（如「减脂 · 7天参考食谱」），不同天数/目标是不同的计划，
 *   不能一律按 id 判重，否则用户无法重新生成一份不同周期的自定义食谱。
 */
export function dietPlanIsSame(
  a: Pick<DietPlan, 'id' | 'title'>,
  b: Pick<DietPlan, 'id' | 'title'>,
): boolean {
  return a.id === b.id && a.title === b.title
}

export function serializeDietPlanRun(run: DietPlanRun): string {
  return JSON.stringify(run)
}
