/**
 * 阶段 1 · 每天更好记。
 * 纯函数：和昨天一样、改正写入我的食物、搜索时优先用这份。
 * 不保存照片，也不做图片指纹。
 */
import { foodMatchTier } from './foodSearch'
import { MEAL_GRAMS_MAX } from './mealEdit'
import { roundTo } from './numfmt'

export const SAME_AS_YESTERDAY = '和昨天一样'
export const TRASH_KEEP_DAYS = 7
export const TRASH_HINT = '已放入回收站，7 天内可恢复。'
export const PERSONAL_FOOD_CATEGORY = '我的食物'

export interface YesterdayRow {
  log_date: string
  meal_type: string
  food_name: string
  quantity_text?: string | null
  grams?: number | null
  calories: number
  protein_g?: number | null
  carb_g?: number | null
  fat_g?: number | null
  sodium_mg?: number | null
  fiber_g?: number | null
  added_sugar_g?: number | null
}

/** 日历日的前一天。按日期数字计算，不经过本地时区。 */
export function previousDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1))
  dt.setUTCDate(dt.getUTCDate() - 1)
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(dt.getUTCDate()).padStart(2, '0')
  return `${dt.getUTCFullYear()}-${mm}-${dd}`
}

/** 被查看那天的前一天、同一餐次的全部食物。没有就返回空数组，按钮不出现。 */
export function sameAsYesterdayRows<T extends YesterdayRow>(rows: T[], mealType: string, logDate: string): T[] {
  const day = previousDate(logDate)
  return rows.filter((row) => row.log_date === day && row.meal_type === mealType)
}

/** 复记成一条手动记录。不带照片、不带 AI 备注，调用方也不占用拍照次数。 */
export function manualCopyFrom<T extends string>(row: YesterdayRow, logDate: string, mealType: T) {
  return {
    log_date: logDate,
    meal_type: mealType,
    food_name: row.food_name,
    quantity_text: row.quantity_text ?? null,
    grams: row.grams ?? null,
    calories: Number(row.calories) || 0,
    protein_g: Number(row.protein_g) || 0,
    carb_g: Number(row.carb_g) || 0,
    fat_g: Number(row.fat_g) || 0,
    sodium_mg: row.sodium_mg ?? null,
    fiber_g: row.fiber_g ?? null,
    added_sugar_g: row.added_sugar_g ?? null,
    source: 'manual' as const,
    image_url: null,
    ai_note: null,
    health_score: null,
  }
}

export interface PersonalFoodItem {
  food_name: string
  quantity_text: string
  grams: number
  calories: number
  protein_g: number
  carb_g: number
  fat_g: number
  sodium_mg?: number | null
  fiber_g?: number | null
  added_sugar_g?: number | null
}

export interface NamedFoodRecipe {
  id?: number
  name: string
  items: PersonalFoodItem[]
  updated_at?: string
}

/** 只有改了名称或热量才写入我的食物。只改克数或三大营养素不写。 */
export function correctionShouldRemember(
  before: { food_name: string; calories: number },
  after: { food_name: string; calories: number },
): boolean {
  const nameChanged = before.food_name.trim() !== after.food_name.trim()
  const caloriesChanged = Math.round(Number(before.calories) || 0) !== Math.round(Number(after.calories) || 0)
  return nameChanged || caloriesChanged
}

/** 我的食物只存这一份的名称和营养，不存照片。 */
export function personalItemFromMeal(patch: {
  food_name: string
  quantity_text?: string | null
  grams?: number | null
  calories: number
  protein_g?: number | null
  carb_g?: number | null
  fat_g?: number | null
  sodium_mg?: number | null
  fiber_g?: number | null
  added_sugar_g?: number | null
}): PersonalFoodItem {
  const grams = Math.max(1, Math.round(Number(patch.grams) || 1))
  const name = patch.food_name.trim()
  return {
    food_name: name,
    quantity_text: (patch.quantity_text || `${grams} 克`).trim(),
    grams,
    calories: roundTo(Number(patch.calories) || 0, 0),
    protein_g: roundTo(Number(patch.protein_g) || 0, 2),
    carb_g: roundTo(Number(patch.carb_g) || 0, 2),
    fat_g: roundTo(Number(patch.fat_g) || 0, 2),
    sodium_mg: patch.sodium_mg == null ? null : roundTo(Number(patch.sodium_mg) || 0, 0),
    fiber_g: patch.fiber_g == null ? null : roundTo(Number(patch.fiber_g) || 0, 2),
    added_sugar_g: patch.added_sugar_g == null ? null : roundTo(Number(patch.added_sugar_g) || 0, 2),
  }
}

export function singleFoodRecipes<T extends NamedFoodRecipe>(recipes: T[]): T[] {
  return recipes.filter((recipe) => Array.isArray(recipe.items) && recipe.items.length === 1 && recipe.items[0]?.food_name?.trim())
}

export function personalFoodsFromRecipes<T extends NamedFoodRecipe>(recipes: T[]): PersonalFoodItem[] {
  const ranked = singleFoodRecipes(recipes)
    .slice()
    .sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')))
  const seen = new Set<string>()
  const out: PersonalFoodItem[] = []
  for (const recipe of ranked) {
    const key = recipe.items[0].food_name.trim().toLowerCase()
    if (!key || seen.has(key)) continue
    seen.add(key)
    out.push(recipe.items[0])
  }
  return out
}

/** 同名的单食物食谱就地更新；多食物食谱不动，避免覆盖用户自己存的一餐。 */
export function planPersonalWrite(
  recipes: NamedFoodRecipe[],
  item: PersonalFoodItem,
): { action: 'update'; id: number } | { action: 'insert' } {
  const name = item.food_name.trim().toLowerCase()
  const matches = singleFoodRecipes(recipes).filter((recipe) => recipe.id != null && recipe.items[0].food_name.trim().toLowerCase() === name)
  if (matches.length === 0) return { action: 'insert' }
  matches.sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')))
  return { action: 'update', id: matches[0].id as number }
}

export interface SearchableFood {
  name: string
  category: string
  kcal: number
  protein: number
  carb: number
  fat: number
  portionG: number
  portionLabel: string
  sodium?: number
  fiber?: number
  addedSugar?: number
}

/** 食谱里存的是这一份的总量，搜索库用的是每 100 克。 */
export const PERSONAL_CALORIE_NOTE = '热量按你的改正'
export const REMEMBERED_PORTION_NOTE = '沿用你上次改的份量'

export interface PortionHistoryRow {
  food_name: string
  grams?: number | null
}

/** 近 30 天里同名食物最近一次的克数。与这次默认克数相同，或没有记录时，不改。 */
export function rememberedGrams(
  name: string,
  history: readonly PortionHistoryRow[],
  fallback: number,
): { grams: number; applied: boolean } {
  const key = name.trim().toLowerCase()
  const current = Math.min(MEAL_GRAMS_MAX, Math.max(1, Math.round(Number(fallback) || 1)))
  if (!key) return { grams: current, applied: false }
  const hit = history.find((row) => row.food_name.trim().toLowerCase() === key)
  const raw = Math.round(Number(hit?.grams) || 0)
  if (!hit || raw <= 0) return { grams: current, applied: false }
  const grams = Math.min(MEAL_GRAMS_MAX, Math.max(1, raw))
  if (grams === current) return { grams: current, applied: false }
  return { grams, applied: true }
}

export interface PersonalDefaultResult<T> {
  item: T
  applied: boolean
}

interface ScalableFood {
  food_name: string
  grams: number
  calories: number
  protein_g: number
  carb_g: number
  fat_g: number
  sodium_mg?: number | null
  fiber_g?: number | null
  added_sugar_g?: number | null
  quantity_text?: string
  note?: string
}

/**
 * 同名食物有更近的一次克数时，把这次的营养按那个克数缩放，并写明沿用上次份量。
 * 历史应按时间从新到旧。克数与这次默认值相同则不动。
 */
export function applyRememberedPortion<T extends ScalableFood>(
  item: T,
  history: readonly PortionHistoryRow[],
): PersonalDefaultResult<T> {
  const next = rememberedGrams(item.food_name, history, item.grams)
  if (!next.applied) return { item, applied: false }
  const current = Math.max(1, Math.round(Number(item.grams) || 1))
  const scale = next.grams / current
  const scaled = (value: number | null | undefined, digits: number) =>
    value == null ? value : roundTo((Number(value) || 0) * scale, digits)
  const note = item.note?.includes(REMEMBERED_PORTION_NOTE)
    ? item.note
    : item.note
      ? `${item.note} · ${REMEMBERED_PORTION_NOTE}`
      : REMEMBERED_PORTION_NOTE
  return {
    applied: true,
    item: {
      ...item,
      grams: next.grams,
      calories: scaled(item.calories, 0) as number,
      protein_g: scaled(item.protein_g, 2) as number,
      carb_g: scaled(item.carb_g, 2) as number,
      fat_g: scaled(item.fat_g, 2) as number,
      sodium_mg: scaled(item.sodium_mg, 0),
      fiber_g: scaled(item.fiber_g, 2),
      added_sugar_g: scaled(item.added_sugar_g, 2),
      quantity_text: `${next.grams} 克`,
      note,
    },
  }
}

/**
 * 菜名与「我的食物」完全一致时，按你改过的每克营养，换算到这次的克数。
 * 保留这次识别出的名字和克数。不读取、不保存图片。
 */
export function applyPersonalDefault<T extends ScalableFood>(
  item: T,
  personal: PersonalFoodItem[],
): PersonalDefaultResult<T> {
  const name = item.food_name.trim().toLowerCase()
  const hit = name ? personal.find((row) => row.food_name.trim().toLowerCase() === name) : undefined
  const base = Number(hit?.grams) || 0
  if (!hit || base <= 0) return { item, applied: false }
  const grams = Math.max(1, Math.round(Number(item.grams) || base))
  const scale = grams / base
  const scaled = (value: number | null | undefined, digits: number) => roundTo((Number(value) || 0) * scale, digits)
  const note = item.note?.includes(PERSONAL_CALORIE_NOTE)
    ? item.note
    : item.note
      ? `${item.note} · ${PERSONAL_CALORIE_NOTE}`
      : PERSONAL_CALORIE_NOTE
  return {
    applied: true,
    item: {
      ...item,
      grams,
      calories: scaled(hit.calories, 0),
      protein_g: scaled(hit.protein_g, 2),
      carb_g: scaled(hit.carb_g, 2),
      fat_g: scaled(hit.fat_g, 2),
      sodium_mg: hit.sodium_mg == null ? item.sodium_mg : scaled(hit.sodium_mg, 0),
      fiber_g: hit.fiber_g == null ? item.fiber_g : scaled(hit.fiber_g, 2),
      added_sugar_g: hit.added_sugar_g == null ? item.added_sugar_g : scaled(hit.added_sugar_g, 2),
      note,
    },
  }
}

export function foodItemFromPersonal(item: PersonalFoodItem): SearchableFood {
  const grams = Math.max(1, Number(item.grams) || 1)
  const per100 = (value: number | null | undefined, digits: number) => roundTo(((Number(value) || 0) / grams) * 100, digits)
  return {
    name: item.food_name.trim(),
    category: PERSONAL_FOOD_CATEGORY,
    kcal: per100(item.calories, 0),
    protein: per100(item.protein_g, 2),
    carb: per100(item.carb_g, 2),
    fat: per100(item.fat_g, 2),
    portionG: grams,
    portionLabel: item.quantity_text || `${grams} 克`,
    sodium: item.sodium_mg == null ? undefined : per100(item.sodium_mg, 0),
    fiber: item.fiber_g == null ? undefined : per100(item.fiber_g, 2),
    addedSugar: item.added_sugar_g == null ? undefined : per100(item.added_sugar_g, 2),
  }
}

/**
 * 搜索时，我的食物和食物库按同一套匹配档排序。
 * 精确名称第一，近 30 天吃过的其次，同一档里我的食物在前。
 * 没有搜索词时不插入，避免打乱分类浏览。
 */
export function preferPersonalSearch<T extends { name: string }>(
  keyword: string,
  personal: T[],
  catalog: T[],
  limit: number,
  recentNames: readonly string[] = [],
): T[] {
  const q = keyword.trim().toLowerCase()
  if (!q) return catalog.slice(0, limit)
  const recent = new Set(recentNames.map((name) => name.trim().toLowerCase()).filter(Boolean))
  const ranked = [
    ...personal.map((item) => ({ item, rank: foodMatchTier(item.name, q, recent.has(item.name.trim().toLowerCase())), personal: true })),
    ...catalog.map((item) => ({ item, rank: foodMatchTier(item.name, q, recent.has(item.name.trim().toLowerCase())), personal: false })),
  ]
    .filter((row) => row.rank < 9)
    .sort((a, b) => a.rank - b.rank || Number(b.personal) - Number(a.personal))
  const seen = new Set<string>()
  const out: T[] = []
  for (const row of ranked) {
    if (seen.has(row.item.name)) continue
    seen.add(row.item.name)
    out.push(row.item)
    if (out.length >= limit) break
  }
  return out
}

/** 整句正好是我改过的食物名时，直接用这份，不再请模型估。 */
export function matchPersonalText(text: string, personal: PersonalFoodItem[]): PersonalFoodItem | null {
  const q = text.trim().toLowerCase()
  if (!q) return null
  return personal.find((item) => item.food_name.trim().toLowerCase() === q) ?? null
}
