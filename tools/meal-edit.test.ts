import { describe, expect, it } from 'vitest'
import { mealEditChangeGrams, mealEditDraftFrom, mealEditPatch } from '../packages/shared/src/mealEdit'

const rice = {
  food_name: '米饭',
  meal_type: 'lunch',
  grams: 100,
  calories: 116,
  protein_g: 2.6,
  carb_g: 25.9,
  fat_g: 0.3,
  sodium_mg: 2,
  fiber_g: 0.3,
  added_sugar_g: null,
}

describe('改正一餐', () => {
  it('只改克数时热量按比例变', () => {
    const draft = mealEditChangeGrams(mealEditDraftFrom(rice), '200', rice)
    const built = mealEditPatch(draft, rice)
    expect(built.ok && built.patch.calories).toBe(232)
  })

  it('手改热量后不再被克数覆盖', () => {
    const touched = { ...mealEditDraftFrom(rice), nutritionTouched: true, calories: '80' }
    const built = mealEditPatch(mealEditChangeGrams(touched, '200', rice), rice)
    expect(built.ok && built.patch.calories).toBe(80)
  })

  it('改正结果不含归属和来源字段', () => {
    const built = mealEditPatch(mealEditDraftFrom(rice), rice)
    expect(built.ok && 'owner_id' in built.patch).toBe(false)
  })

  it('原来没有克数时填写克数不放大热量', () => {
    const logged = { ...rice, grams: null, calories: 165, protein_g: 31, carb_g: 0, fat_g: 3.6 }
    const draft = mealEditChangeGrams(mealEditDraftFrom(logged), '100', logged)
    const built = mealEditPatch(draft, logged)
    expect(built.ok && built.patch.calories).toBe(165)
    expect(built.ok && built.patch.grams).toBe(100)
  })

  it('空名称不能保存', () => {
    const draft = { ...mealEditDraftFrom(rice), foodName: '   ' }
    const built = mealEditPatch(draft, rice)
    expect(built.ok).toBe(false)
  })
})
