import { describe, expect, it } from 'vitest'
import {
  DINNER_EMPTY,
  DINNER_LIGHT,
  DINNER_UNMATCHED,
  MINERAL_BOTH,
  MINERAL_FIBER_LOW,
  MINERAL_SODIUM_HIGH,
  WEEK_KCAL_NEED_MORE,
  dayMineralLine,
  memberExpiryNote,
  rankDinnerFoods,
  scaleMacroTargets,
  suggestDinner,
  suggestWeekCalories,
} from '../packages/shared/src/retention'

function days(start: string, count: number, calories: number) {
  const [y, m, d] = start.split('-').map(Number)
  return Array.from({ length: count }, (_, i) => {
    const dt = new Date(Date.UTC(y, m - 1, d + i))
    const mm = String(dt.getUTCMonth() + 1).padStart(2, '0')
    const dd = String(dt.getUTCDate()).padStart(2, '0')
    return { date: `${dt.getUTCFullYear()}-${mm}-${dd}`, calories }
  })
}

describe('下周热量', () => {
  it('体重下降时给出不超过 150 千卡的建议', () => {
    const result = suggestWeekCalories({
      today: '2026-12-17',
      gender: 'female',
      goal: 'lose',
      weeklyRateKg: 0.5,
      currentTarget: 1800,
      meals: days('2026-12-04', 7, 1800),
      weights: [
        { date: '2026-12-04', kg: 70 },
        { date: '2026-12-17', kg: 69.4 },
      ],
    })
    expect(result.status).toBe('ready')
    if (result.status === 'ready') {
      expect(result.calories).toBe(1650)
      expect(result.sentence).toBe('近两周体重平均每周下降 0.3 公斤，按这个速度，下周每天 1650 千卡。')
    }
  })

  it('记录天数不够时不给数字', () => {
    const result = suggestWeekCalories({
      today: '2026-12-17',
      gender: 'male',
      goal: 'keep',
      weeklyRateKg: 0,
      currentTarget: 2000,
      meals: days('2026-12-12', 6, 2000),
      weights: [
        { date: '2026-12-04', kg: 80 },
        { date: '2026-12-17', kg: 80 },
      ],
    })
    expect(result).toEqual({ status: 'insufficient', sentence: WEEK_KCAL_NEED_MORE })
  })

  it('确认后按比例缩放三大营养素，且不低于安全热量', () => {
    expect(scaleMacroTargets(1800, 90, 200, 50, 1650)).toEqual({
      calories: 1650,
      protein_g: 83,
      carb_g: 183,
      fat_g: 46,
    })
  })
})

describe('晚饭草稿', () => {
  const foods = [
    { name: '米饭', grams: 200, calories: 230, protein_g: 5, carb_g: 48, fat_g: 1 },
    { name: '鸡腿', grams: 150, calories: 280, protein_g: 26, carb_g: 0, fat_g: 18 },
    { name: '青菜', grams: 200, calories: 40, protein_g: 2, carb_g: 4, fat_g: 0 },
  ]

  it('午餐未记或晚餐已记时不出现', () => {
    expect(suggestDinner(600, false, false, foods).status).toBe('hidden')
    expect(suggestDinner(600, true, true, foods).status).toBe('hidden')
  })

  it('剩下不到 200 千卡时只提醒少吃', () => {
    expect(suggestDinner(180, true, false, foods)).toEqual({ status: 'note', message: DINNER_LIGHT })
  })

  it('没有可配的食物时说明原因', () => {
    expect(suggestDinner(600, true, false, [])).toEqual({ status: 'note', message: DINNER_EMPTY })
    expect(suggestDinner(100, true, false, [{ name: '火锅', grams: 500, calories: 900, protein_g: 30, carb_g: 40, fat_g: 50 }]).message).toBe(DINNER_LIGHT)
  })

  it('配出落在剩余热量附近的两三样', () => {
    const hit = suggestDinner(600, true, false, foods)
    expect(hit.status).toBe('plate')
    if (hit.status === 'plate') {
      const sum = hit.items.reduce((acc, food) => acc + food.calories, 0)
      expect(sum).toBeGreaterThanOrEqual(480)
      expect(sum).toBeLessThanOrEqual(660)
    }
  })

  it('份量都对不上时不硬配', () => {
    const hit = suggestDinner(600, true, false, [
      { name: '火锅', grams: 800, calories: 900, protein_g: 30, carb_g: 40, fat_g: 50 },
    ])
    expect(hit).toEqual({ status: 'note', message: DINNER_UNMATCHED })
  })

  it('我的食物排在常吃前面', () => {
    const ranked = rankDinnerFoods(
      [{ name: '我的豆腐', grams: 100, calories: 80, protein_g: 8, carb_g: 2, fat_g: 4 }],
      [
        { name: '米饭', grams: 200, calories: 230, protein_g: 5, carb_g: 48, fat_g: 1 },
        { name: '米饭', grams: 200, calories: 230, protein_g: 5, carb_g: 48, fat_g: 1 },
        { name: '鸡蛋', grams: 50, calories: 70, protein_g: 6, carb_g: 1, fat_g: 5 },
      ],
    )
    expect(ranked.map((food) => food.name)).toEqual(['我的豆腐', '米饭', '鸡蛋'])
  })
})

describe('钠和纤维', () => {
  it('一半以上热量有数字时才下结论', () => {
    expect(dayMineralLine([
      { calories: 400, sodium_mg: 1500, fiber_g: 4 },
      { calories: 400, sodium_mg: 800, fiber_g: 4 },
      { calories: 100, sodium_mg: null, fiber_g: null },
    ])).toBe(MINERAL_BOTH)
  })

  it('缺数字的记录不当成 0，数据不够就不说', () => {
    expect(dayMineralLine([
      { calories: 200, sodium_mg: 3000, fiber_g: 2 },
      { calories: 800, sodium_mg: null, fiber_g: null },
    ])).toBeNull()
  })

  it('只有一项越界时说那一项', () => {
    expect(dayMineralLine([{ calories: 500, sodium_mg: 800, fiber_g: 4 }])).toBe(MINERAL_FIBER_LOW)
    expect(dayMineralLine([{ calories: 500, sodium_mg: 2200, fiber_g: 20 }])).toBe(MINERAL_SODIUM_HIGH)
    expect(dayMineralLine([{ calories: 500, sodium_mg: 800, fiber_g: 20 }])).toBeNull()
  })
})

describe('到期说明', () => {
  it('写清免费额度和周热量会停', () => {
    expect(memberExpiryNote()).toBe('到期后拍照回到每天 3 次，报告回到 7 天，导出和周热量建议停止。')
  })
})
