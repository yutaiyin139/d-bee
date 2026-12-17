/**
 * 已保存饮食记录的改正。
 *
 * 只产出允许写回的字段。不包含 owner_id、source、图片、AI 备注和日期，
 * 避免改一顿饭时把记录改到别人名下，或把打卡日期挪走。
 */
import { roundTo } from './numfmt'

export const MEAL_EDIT_TYPES = ['breakfast', 'lunch', 'dinner', 'snack'] as const
export type MealEditType = (typeof MEAL_EDIT_TYPES)[number]

export const MEAL_NAME_MAX = 60
export const MEAL_GRAMS_MAX = 2000
export const MEAL_KCAL_MAX = 10000
export const MEAL_MACRO_MAX = 1000

export interface MealEditSource {
  food_name: string
  meal_type: string
  grams: number | null
  calories: number
  protein_g: number
  carb_g: number
  fat_g: number
  sodium_mg?: number | null
  fiber_g?: number | null
  added_sugar_g?: number | null
}

export interface MealEditDraft {
  foodName: string
  mealType: MealEditType
  grams: string
  calories: string
  protein: string
  carb: string
  fat: string
  /** 用户改过热量或营养素之后，克数不再覆盖这些数字。 */
  nutritionTouched: boolean
}

export interface MealEditPatch {
  food_name: string
  meal_type: MealEditType
  grams: number
  quantity_text: string
  calories: number
  protein_g: number
  carb_g: number
  fat_g: number
  sodium_mg: number | null
  fiber_g: number | null
  added_sugar_g: number | null
}

function asMealType(value: string): MealEditType {
  return (MEAL_EDIT_TYPES as readonly string[]).includes(value) ? value as MealEditType : 'snack'
}

function scaleOpt(value: number | null | undefined, scale: number, decimals: number): number | null {
  if (value == null) return null
  return roundTo(Number(value) * scale, decimals)
}

/** 原来没有克数时不缩放。记入食谱时碗、个、杯没有克，不能把热量当成「每 1 克」。 */
function gramScale(sourceGrams: number | null | undefined, grams: number): number {
  const base = Number(sourceGrams)
  if (!(base > 0) || !(grams > 0)) return 1
  return grams / base
}

function scaled(source: MealEditSource, grams: number) {
  const scale = gramScale(source.grams, grams)
  return {
    calories: roundTo((Number(source.calories) || 0) * scale, 0),
    protein_g: roundTo((Number(source.protein_g) || 0) * scale, 2),
    carb_g: roundTo((Number(source.carb_g) || 0) * scale, 2),
    fat_g: roundTo((Number(source.fat_g) || 0) * scale, 2),
    sodium_mg: scaleOpt(source.sodium_mg, scale, 0),
    fiber_g: scaleOpt(source.fiber_g, scale, 2),
    added_sugar_g: scaleOpt(source.added_sugar_g, scale, 2),
  }
}

export function mealEditDraftFrom(entry: MealEditSource): MealEditDraft {
  return {
    foodName: entry.food_name,
    mealType: asMealType(entry.meal_type),
    grams: String(Math.round(Number(entry.grams) || 0)),
    calories: String(roundTo(Number(entry.calories) || 0, 0)),
    protein: String(roundTo(Number(entry.protein_g) || 0, 2)),
    carb: String(roundTo(Number(entry.carb_g) || 0, 2)),
    fat: String(roundTo(Number(entry.fat_g) || 0, 2)),
    nutritionTouched: false,
  }
}

export const MEAL_PORTION_STEPS = [
  { factor: 0.5, label: '半份' },
  { factor: 1, label: '一份' },
  { factor: 1.5, label: '一份半' },
  { factor: 2, label: '两份' },
] as const

/** 1 份的克数乘档位。没有基准克数时返回 0，调用方不显示按钮。 */
export function mealPortionGrams(baseGrams: number, factor: number): number {
  const base = Number(baseGrams)
  if (!(base > 0) || !(factor > 0)) return 0
  return Math.min(MEAL_GRAMS_MAX, Math.max(1, Math.round(base * factor)))
}

/** 按份改克数，并按原记录比例重算热量。已经手改过的热量会回到按克数计算。 */
export function mealEditApplyPortion(draft: MealEditDraft, source: MealEditSource, factor: number, baseGrams: number): MealEditDraft {
  const grams = mealPortionGrams(baseGrams, factor)
  if (!grams) return draft
  return mealEditChangeGrams({ ...draft, nutritionTouched: false }, String(grams), source)
}

export function mealEditChangeGrams(draft: MealEditDraft, grams: string, source: MealEditSource): MealEditDraft {
  if (draft.nutritionTouched) return { ...draft, grams }
  const g = Number(grams)
  if (!Number.isFinite(g) || g <= 0) return { ...draft, grams }
  const next = scaled(source, g)
  return {
    ...draft,
    grams,
    calories: String(next.calories),
    protein: String(next.protein_g),
    carb: String(next.carb_g),
    fat: String(next.fat_g),
  }
}

function readNumber(raw: string, label: string, min: number, max: number, decimals: number): { ok: true, value: number } | { ok: false, error: string } {
  const n = Number(raw)
  if (!Number.isFinite(n)) return { ok: false, error: `请填写${label}` }
  const value = roundTo(n, decimals)
  if (value < min || value > max) return { ok: false, error: `${label}需在 ${min}–${max} 之间` }
  return { ok: true, value }
}

export function mealEditPatch(draft: MealEditDraft, source: MealEditSource): { ok: true, patch: MealEditPatch } | { ok: false, error: string } {
  const foodName = draft.foodName.trim()
  if (!foodName || foodName.length > MEAL_NAME_MAX) {
    return { ok: false, error: `食物名称需在 1–${MEAL_NAME_MAX} 字之间` }
  }
  if (!(MEAL_EDIT_TYPES as readonly string[]).includes(draft.mealType)) {
    return { ok: false, error: '请选择餐次' }
  }
  const grams = readNumber(draft.grams, '份量', 1, MEAL_GRAMS_MAX, 0)
  if (!grams.ok) return grams
  const calories = readNumber(draft.calories, '热量', 0, MEAL_KCAL_MAX, 0)
  if (!calories.ok) return calories
  const protein = readNumber(draft.protein, '蛋白质', 0, MEAL_MACRO_MAX, 2)
  if (!protein.ok) return protein
  const carb = readNumber(draft.carb, '碳水', 0, MEAL_MACRO_MAX, 2)
  if (!carb.ok) return carb
  const fat = readNumber(draft.fat, '脂肪', 0, MEAL_MACRO_MAX, 2)
  if (!fat.ok) return fat

  const micro = scaled(source, grams.value)
  const microScale = gramScale(source.grams, grams.value)
  const useScaled = !draft.nutritionTouched
  return {
    ok: true,
    patch: {
      food_name: foodName,
      meal_type: draft.mealType,
      grams: grams.value,
      quantity_text: `${grams.value} 克`,
      calories: useScaled ? micro.calories : calories.value,
      protein_g: useScaled ? micro.protein_g : protein.value,
      carb_g: useScaled ? micro.carb_g : carb.value,
      fat_g: useScaled ? micro.fat_g : fat.value,
      sodium_mg: source.sodium_mg == null ? null : roundTo(Number(source.sodium_mg) * microScale, 0),
      fiber_g: source.fiber_g == null ? null : roundTo(Number(source.fiber_g) * microScale, 2),
      added_sugar_g: source.added_sugar_g == null ? null : roundTo(Number(source.added_sugar_g) * microScale, 2),
    },
  }
}
