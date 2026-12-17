import { describe, expect, it } from 'vitest'
import { searchFoods } from '../src/lib/foods'
import { foodMatchTier, foodNameInitials } from '../packages/shared/src/foodSearch'
import { preferPersonalSearch } from '../packages/shared/src/dailyLog'
import { mealEditApplyPortion, mealEditDraftFrom, type MealEditSource } from '../packages/shared/src/mealEdit'
import { mealSourceLabel, mealSourceNote } from '../packages/shared/src/mealSource'
import { calendarWeekKind, calendarWeekRange, calendarWeekSentence, summarizeCalendarWeek } from '../packages/shared/src/weekCard'

const rice: MealEditSource = {
  food_name: '米饭',
  meal_type: 'lunch',
  grams: 100,
  calories: 116,
  protein_g: 2.6,
  carb_g: 25,
  fat_g: 0.3,
}

describe('记录更好找', () => {
  it('番茄别名的首字母是 fqxhs', () => {
    expect(foodNameInitials('番茄（西红柿）')).toBe('fqxhs')
  })

  it('蛋炒饭的首字母是 dcf', () => {
    expect(foodNameInitials('蛋炒饭')).toBe('dcf')
  })

  it('输入 xhs 能找到番茄', () => {
    expect(searchFoods('xhs', 8).some((item) => item.name.includes('西红柿'))).toBe(true)
  })

  it('输入 dcf 能找到蛋炒饭', () => {
    expect(searchFoods('dcf', 20).some((item) => item.name === '蛋炒饭')).toBe(true)
  })

  it('精确名称即使不是常吃也排在最前', () => {
    expect(foodMatchTier('米饭', '米饭', false)).toBe(0)
  })

  it('近 30 天吃过的包含匹配排在普通前缀之前', () => {
    const ranked = preferPersonalSearch('饭', [], [{ name: '饭团' }, { name: '蛋炒饭' }], 10, ['蛋炒饭'])
    expect(ranked.map((item) => item.name)).toEqual(['蛋炒饭', '饭团'])
  })

  it('同一档我的食物仍排在食物库前面', () => {
    const ranked = preferPersonalSearch(
      '米饭',
      [{ name: '米饭', category: '我的食物' }],
      [{ name: '米饭', category: '主食' }],
      10,
    )
    expect(ranked[0].category).toBe('我的食物')
  })

  it('一份半按基准克数换算并重算热量', () => {
    const next = mealEditApplyPortion(mealEditDraftFrom(rice), rice, 1.5, 200)
    expect(next.grams).toBe('300')
    expect(next.calories).toBe('348')
  })

  it('拍照和文字记为 AI 估算', () => {
    expect(mealSourceLabel('photo')).toBe('AI 估算')
    expect(mealSourceLabel('text')).toBe('AI 估算')
  })

  it('扫码不写成实测', () => {
    expect(mealSourceLabel('barcode')).toBe('扫码')
    expect(mealSourceNote('barcode')).toBe('来自包装上的信息。')
  })

  it('没有来源时不显示标签', () => {
    expect(mealSourceLabel(null)).toBeNull()
  })

  it('周日看本周，周一看上周，周四不显示', () => {
    expect(calendarWeekKind('2026-12-20')).toBe('this')
    expect(calendarWeekKind('2026-12-21')).toBe('last')
    expect(calendarWeekKind('2026-12-17')).toBeNull()
  })

  it('周一的上周是上一个周一到周日', () => {
    expect(calendarWeekRange('2026-12-21', 'last')).toEqual({ start: '2026-12-14', end: '2026-12-20', title: '上周' })
  })

  it('没有记录时周小结为空', () => {
    expect(summarizeCalendarWeek([], '2026-12-14', '2026-12-20')).toBeNull()
  })

  it('周小结只报记录天数、平均热量和早餐天数', () => {
    const summary = summarizeCalendarWeek(
      [
        { log_date: '2026-12-14', meal_type: 'breakfast', calories: 400 },
        { log_date: '2026-12-14', meal_type: 'lunch', calories: 600 },
        { log_date: '2026-12-15', meal_type: 'dinner', calories: 500 },
      ],
      '2026-12-14',
      '2026-12-20',
    )
    expect(calendarWeekSentence('上周', summary!)).toBe('上周记录 2 天，平均 750 千卡，早餐完成 1 天。')
  })
})
