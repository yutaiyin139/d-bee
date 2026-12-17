import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  applyRememberedPortion,
  correctionShouldRemember,
  foodItemFromPersonal,
  manualCopyFrom,
  matchPersonalText,
  personalFoodsFromRecipes,
  personalItemFromMeal,
  planPersonalWrite,
  preferPersonalSearch,
  previousDate,
  rememberedGrams,
  REMEMBERED_PORTION_NOTE,
  sameAsYesterdayRows,
} from '../packages/shared/src/dailyLog'
import { lookupOwnedBarcode } from '../packages/shared/src/myFoods'

describe('和昨天一样', () => {
  const rows = [
    { log_date: '2026-12-06', meal_type: 'breakfast', food_name: '米饭', calories: 200, grams: 150 },
    { log_date: '2026-12-06', meal_type: 'breakfast', food_name: '鸡蛋', calories: 70, grams: 50 },
    { log_date: '2026-12-05', meal_type: 'breakfast', food_name: '粥', calories: 100, grams: 200 },
    { log_date: '2026-12-06', meal_type: 'lunch', food_name: '面条', calories: 300, grams: 250 },
  ]

  it('只取被查看日期的前一天、同一餐次', () => {
    expect(previousDate('2026-12-07')).toBe('2026-12-06')
    const hit = sameAsYesterdayRows(rows, 'breakfast', '2026-12-07')
    expect(hit.map((row) => row.food_name)).toEqual(['米饭', '鸡蛋'])
    expect(sameAsYesterdayRows(rows, 'dinner', '2026-12-07')).toEqual([])
  })

  it('复记是手动记录，不带照片', () => {
    const copy = manualCopyFrom(rows[0], '2026-12-07', 'breakfast')
    expect(copy.source).toBe('manual')
    expect(copy.image_url).toBeNull()
    expect(copy.ai_note).toBeNull()
    expect(copy.log_date).toBe('2026-12-07')
    expect(JSON.stringify(copy)).not.toMatch(/fingerprint|phash/)
  })
})

describe('改正写入我的食物', () => {
  const before = { food_name: '米饭', calories: 116 }

  it('只改克数不写入', () => {
    expect(correctionShouldRemember(before, { food_name: '米饭', calories: 116 })).toBe(false)
  })

  it('改了名称或热量才写入，而且不带照片', () => {
    expect(correctionShouldRemember(before, { food_name: '杂粮饭', calories: 116 })).toBe(true)
    expect(correctionShouldRemember(before, { food_name: '米饭', calories: 80 })).toBe(true)
    const item = personalItemFromMeal({
      food_name: '杂粮饭',
      grams: 200,
      calories: 180,
      protein_g: 4,
      carb_g: 40,
      fat_g: 1,
    })
    expect(item.food_name).toBe('杂粮饭')
    expect(JSON.stringify(item)).not.toMatch(/image|fingerprint|phash/)
  })

  it('同名以最近一次改正为准，多食物食谱保留', () => {
    const recipes = [
      { id: 1, name: '早餐', items: [{ food_name: '米饭', quantity_text: '100 克', grams: 100, calories: 116, protein_g: 2, carb_g: 25, fat_g: 0 }, { food_name: '鸡蛋', quantity_text: '1 个', grams: 50, calories: 70, protein_g: 6, carb_g: 1, fat_g: 5 }] },
      { id: 2, name: '米饭', updated_at: '2026-12-01', items: [{ food_name: '米饭', quantity_text: '100 克', grams: 100, calories: 116, protein_g: 2, carb_g: 25, fat_g: 0 }] },
    ]
    const item = personalItemFromMeal({ food_name: '米饭', grams: 200, calories: 180, protein_g: 4, carb_g: 40, fat_g: 1 })
    expect(planPersonalWrite(recipes, item)).toEqual({ action: 'update', id: 2 })
    expect(planPersonalWrite([], item)).toEqual({ action: 'insert' })
    const olderFirst = [
      { id: 3, name: '米饭', updated_at: '2026-12-01', items: [{ food_name: '米饭', quantity_text: '100 克', grams: 100, calories: 116, protein_g: 2, carb_g: 25, fat_g: 0 }] },
      { id: 4, name: '米饭', updated_at: '2026-12-06', items: [{ food_name: '米饭', quantity_text: '200 克', grams: 200, calories: 180, protein_g: 4, carb_g: 40, fat_g: 1 }] },
    ]
    expect(personalFoodsFromRecipes(olderFirst)[0].calories).toBe(180)
    expect(planPersonalWrite(olderFirst, item)).toEqual({ action: 'update', id: 4 })
  })

  it('搜索同一档时我的食物排在食物库前面；整句同名不再估算', () => {
    const personal = [foodItemFromPersonal(personalItemFromMeal({ food_name: '米饭', grams: 200, calories: 180, protein_g: 4, carb_g: 40, fat_g: 1 }))]
    const catalog = [
      { name: '米饭', category: '主食', kcal: 116, protein: 2.6, carb: 25, fat: 0.3, portionG: 100, portionLabel: '100 克' },
      { name: '炒饭', category: '主食', kcal: 180, protein: 4, carb: 30, fat: 5, portionG: 200, portionLabel: '一盘' },
    ]
    const ranked = preferPersonalSearch('米饭', personal, catalog, 10)
    expect(ranked[0].category).toBe('我的食物')
    expect(ranked[0].kcal).toBe(90)
    const remembered = personalItemFromMeal({ food_name: '米饭', grams: 200, calories: 180, protein_g: 4, carb_g: 40, fat_g: 1 })
    expect(matchPersonalText('米饭', [remembered])?.calories).toBe(180)
    expect(matchPersonalText('一碗米饭和鸡蛋', [remembered])).toBeNull()
  })
})

describe('沿用上次份量', () => {
  const history = [
    { food_name: '番茄炒蛋', grams: 180 },
    { food_name: '番茄炒蛋', grams: 300 },
  ]

  it('用最近一次不同的克数，并写明沿用', () => {
    const next = applyRememberedPortion({
      food_name: '番茄炒蛋',
      grams: 100,
      calories: 150,
      protein_g: 10,
      carb_g: 8,
      fat_g: 9,
      quantity_text: '100 克',
    }, history)
    expect(next.applied).toBe(true)
    expect(next.item.grams).toBe(180)
    expect(next.item.calories).toBe(270)
    expect(next.item.note).toBe(REMEMBERED_PORTION_NOTE)
  })

  it('克数相同就不改', () => {
    expect(rememberedGrams('番茄炒蛋', [{ food_name: '番茄炒蛋', grams: 100 }], 100).applied).toBe(false)
  })
})

describe('扫自己的条码', () => {
  const catalog = [{ name: '牛奶', kcal: 54, protein: 3, carb: 5, fat: 3, portionG: 200 }]

  it('包装食品对上食物库同名才出数字', () => {
    const hit = lookupOwnedBarcode('6901234567890', [
      { kind: 'packaged', name: '牛奶', payload: { barcode: '6901234567890' } },
    ], catalog)
    expect(hit.status).toBe('found')
    if (hit.status === 'found') {
      expect(hit.via).toBe('library')
      expect(hit.draft.grams).toBe(200)
      expect(hit.draft.calories).toBe(108)
    }
  })

  it('只有包装照片时不记 0 千卡', () => {
    const hit = lookupOwnedBarcode('6901234567890', [
      { kind: 'packaged', name: '某饼干', payload: { barcode: '6901234567890' } },
    ], catalog)
    expect(hit.status).toBe('name_only')
    expect(hit.message).toContain('不会按 0 千卡')
  })

  it('没有这条码时说明未收录', () => {
    const hit = lookupOwnedBarcode('6900000000000', [], catalog)
    expect(hit.status).toBe('not_found')
    expect(hit.message).toContain('还没有收录')
  })
})

describe('回收站迁移', () => {
  const sql = readFileSync('db/migrations/0069-meal-trash.sql', 'utf8')
  const mainApi = readFileSync('src/lib/api.ts', 'utf8')
  const miniApi = readFileSync('mini/src/lib/api.ts', 'utf8')

  it('软删移出当天记录，7 天后清理，注销带上回收站，不建图片指纹', () => {
    expect(sql).toMatch(/DELETE FROM public\.meal_entries WHERE id = p_id AND owner_id = v_uid/)
    expect(sql).toMatch(/interval '7 days'/)
    expect(sql).toMatch(/auth\.uid\(\)/)
    expect(sql).toMatch(/'meal_trash'/)
    expect(sql).not.toMatch(/export_user_bundle/)
    expect(sql).not.toMatch(/fingerprint|phash|image_hash/)
    expect(mainApi).toMatch(/'meal_trash'/)
    expect(miniApi).toMatch(/'meal_trash'/)
  })
})
