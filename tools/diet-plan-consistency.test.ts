import { describe, expect, it } from 'vitest'
import {
  DIET_PLAN_FEATURED_IDS, DIET_PLAN_FILTERS, buildCustomDietPlan, dietDayTotals, dietFoodById,
  dietLine, dietPlanById, dietPlanDayIndex, dietPlanFoodDaily, dietPlanMatches, dietPlanTemplates,
} from '@dbee/shared'

describe('饮食计划目录', () => {
  it('模板正好 84 份，且每份都有依据', () => {
    const plans = dietPlanTemplates()
    expect(plans.length).toBe(84)
    expect(plans.every((plan) => plan.evidence.trim().length > 0 && plan.meals.length === plan.days)).toBe(true)
  })

  it('每项食材都能在食物库里找到', () => {
    const missing = dietPlanTemplates().flatMap((plan) => plan.meals.flatMap((day) =>
      ['breakfast', 'lunch', 'dinner', 'snack'].flatMap((slot) => {
        const items = day[slot as 'breakfast'] ?? []
        return items.filter((item) => !dietFoodById(item.food)).map((item) => `${plan.id}:${item.food}`)
      }),
    ))
    expect(missing).toEqual([])
  })

  it('推荐位都在目录里', () => {
    expect(DIET_PLAN_FEATURED_IDS.every((id) => dietPlanById(id))).toBe(true)
  })

  it('「经典」能匹配经典饮食法', () => {
    expect(dietPlanTemplates().filter((plan) => dietPlanMatches(plan, '经典')).every((plan) => plan.cat.includes('经典'))).toBe(true)
  })

  it('分类词和原型一致', () => {
    expect([...DIET_PLAN_FILTERS]).toEqual(['全部', '减脂', '增肌', '丰胸', '明星同款', '轻断食', '经典', '场景跟吃', '短期急救', '调理养护'])
  })

  it('食材日均等于各天合计的平均，不改写模板标注', () => {
    const plan = dietPlanById('fat-light')
    expect(plan).toBeTruthy()
    const mean = Math.round(plan!.meals.reduce((sum, day) => sum + dietDayTotals(day).kcal, 0) / plan!.meals.length)
    expect(dietPlanFoodDaily(plan!)).toBe(mean)
    expect(plan!.daily).toBe(1180)
  })

  it('参考食谱用传入的预算，不写公斤数', () => {
    const plan = buildCustomDietPlan({ days: 8, goalLabel: '减脂', dailyBudget: 1600 })
    expect(plan?.daily).toBe(1600)
    expect(plan?.expected).toBe('')
    expect(plan?.days).toBe(8)
    expect(dietLine(plan!.meals[0].breakfast[0])?.name).toBe('豆浆')
  })

  it('没有预算时不生成参考食谱', () => {
    expect(buildCustomDietPlan({ days: 7, goalLabel: '减脂', dailyBudget: null })).toBeNull()
    expect(buildCustomDietPlan({ days: 7, goalLabel: '减脂', dailyBudget: 0 })).toBeNull()
  })

  it('参考食谱按三日轮换排满，食材都能在食物库里对上', () => {
    const plan = buildCustomDietPlan({ days: 6, goalLabel: '减脂', dailyBudget: 1800 })
    expect(plan?.days).toBe(7)
    expect(plan?.expected).toBe('')
    expect(plan?.meals.length).toBe(7)
    expect(plan?.meals[3].breakfast.map((item) => item.food)).toEqual(plan?.meals[0].breakfast.map((item) => item.food))
    expect(plan?.meals[4].lunch.map((item) => item.food)).toEqual(plan?.meals[1].lunch.map((item) => item.food))
    const ids = plan!.meals.flatMap((day) => ['breakfast', 'lunch', 'dinner'].flatMap((slot) => (day[slot as 'breakfast'] ?? []).map((item) => item.food)))
    expect(ids.every((id) => dietFoodById(id))).toBe(true)
    expect(dietLine(plan!.meals[0].lunch[1])?.amount).toBe('100 克')
    const long = buildCustomDietPlan({ days: 200, goalLabel: '保持', dailyBudget: 2000 })
    expect(long?.days).toBe(90)
  })

  it('执行日按开始日计算，超出后停在最后一天', () => {
    expect(dietPlanDayIndex('2026-11-01', '2026-11-03', 7)).toEqual({ index: 2, state: 'active' })
    expect(dietPlanDayIndex('2026-11-01', '2026-11-20', 7)?.state).toBe('after')
    expect(dietPlanDayIndex('2026-11-01', '2026-10-30', 7)?.state).toBe('before')
  })
})
