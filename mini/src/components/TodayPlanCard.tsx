import { useState } from 'react'
import { Text, View } from '@tarojs/components'
import Taro from '@tarojs/taro'
import {
  DIET_MEAL_SLOTS, DIET_PLAN_FROM_NOTE, dietDayTotals, dietLine, dietPlanDayIndex, dietPlanProfileBudgetNote, dietSlotItems, roundTo,
  type DietFood, type DietMealSlot, type DietPlanRun,
} from '@dbee/shared'
import { type MealEntry } from '../lib/api'
import { saveMealsOrKeep } from '../lib/outboxQueue'
import { stageOpenPlanDay } from '../lib/openPlanDay'
import './TodayPlanCard.scss'

interface TodayPlanCardProps {
  run: DietPlanRun
  foods?: DietFood[]
  logDate: string
  entries: MealEntry[]
  onLogged: () => void
  budgetKcal?: number | null
}

export function TodayPlanCard({ run, foods, logDate, entries, onLogged, budgetKcal }: TodayPlanCardProps) {
  const [busy, setBusy] = useState<DietMealSlot | null>(null)
  const [error, setError] = useState('')
  const [collapsed, setCollapsed] = useState(true)
  const placed = dietPlanDayIndex(run.startedOn, logDate, run.plan.days)
  if (!placed || placed.state === 'before') return null
  if (placed.state === 'after') {
    return (
      <View className='plan-today'>
        <Text className='plan-kicker'>超出计划天数</Text>
        <Text className='plan-today-title'>{run.plan.title}</Text>
        <Text className='plan-today-meta'>这一天已经超出计划天数，不会从食谱记入。到期当天之后，打开首页会自动结束这份计划，已经记入的饮食还在。</Text>
      </View>
    )
  }
  const day = run.plan.meals[placed.index]
  if (!day) return null
  const totals = dietDayTotals(day, foods)
  const openIndex = placed.index
  const note = `第 ${openIndex + 1} / ${run.plan.days} 天`
  const budgetNote = dietPlanProfileBudgetNote(run.plan.daily, budgetKcal)
  const loggedKcal = entries.reduce((sum, entry) => sum + (entry.calories || 0), 0)

  function openPlan() {
    stageOpenPlanDay(openIndex)
    void Taro.reLaunch({ url: '/pages/plan/plan' })
  }

  async function logSlot(slot: DietMealSlot) {
    const items = dietSlotItems(day, slot).map((item) => dietLine(item, foods)).filter((line) => line != null)
    if (items.length === 0 || busy) return
    setBusy(slot)
    setError('')
    try {
      await saveMealsOrKeep(items.map((line) => ({
        log_date: logDate,
        meal_type: slot,
        food_name: line.name,
        quantity_text: line.amount,
        grams: line.grams,
        calories: line.kcal,
        protein_g: roundTo(line.protein, 1),
        carb_g: roundTo(line.carbs, 1),
        fat_g: roundTo(line.fat, 1),
        source: 'manual' as const,
        ai_note: DIET_PLAN_FROM_NOTE,
      })))
      onLogged()
    } catch {
      setError('记入失败，请稍后重试')
    } finally {
      setBusy(null)
    }
  }

  return (
    <View className='plan-today'>
      <View className='plan-today-head'>
        <View className='plan-today-copy'>
          <Text className='plan-kicker'>今日参考食谱</Text>
          <Text className='plan-today-title'>{run.plan.title}</Text>
          <Text className='plan-today-meta'>{note} · 计划参考 {totals.kcal} 千卡</Text>
          <Text className='plan-today-meta'>今日已记 {loggedKcal} 千卡 · 参考即可，不必照吃</Text>
          {budgetNote ? <Text className='plan-today-meta'>{budgetNote}</Text> : null}
          {budgetNote && run.plan.id === 'custom' ? <Text className='plan-today-meta'>打开计划后可以按新预算重排，已经记入的饮食不变。</Text> : null}
        </View>
        <View className='checkup-toggle' onClick={() => setCollapsed((v) => !v)}>
          <Text className={`toggle-chevron ${collapsed ? 'is-folded' : ''}`}>▾</Text>
          <Text className='toggle-label'>{collapsed ? '展开' : '收起'}</Text>
        </View>
      </View>
      {!collapsed ? (
        <View className='checkup-detail'>
          {DIET_MEAL_SLOTS.map((slot) => {
            const lines = dietSlotItems(day, slot.id).map((item) => dietLine(item, foods)).filter((line) => line != null)
            if (lines.length === 0) return null
            const logged = entries.some((entry) => entry.meal_type === slot.id && entry.ai_note === DIET_PLAN_FROM_NOTE)
            const label = logged ? '已记入' : busy === slot.id ? '记入中…' : '记入这一餐'
            return (
              <View key={slot.id} className='plan-today-meal'>
                <View className='plan-today-meal-head'>
                  <Text className='plan-today-meal-name'>{slot.name}</Text>
                  <Text
                    className={`plan-today-action ${logged || busy === slot.id ? 'is-muted' : ''}`}
                    onClick={() => { if (!logged && busy !== slot.id) void logSlot(slot.id) }}
                  >
                    {label}
                  </Text>
                </View>
                {lines.map((line) => (
                  <View key={`${slot.id}-${line.name}-${line.amount}`} className='plan-today-line'>
                    <Text className='plan-today-food'>{line.name}</Text>
                    <Text className='plan-today-kcal'>{line.kcal} 千卡 · {line.amount}</Text>
                  </View>
                ))}
              </View>
            )
          })}
          <Text className='plan-today-foot'>记入后才算今天吃过。食材热量来自计划食物库，不会改你的每日预算。</Text>
          <Text className='plan-today-action' onClick={openPlan}>查看计划</Text>
          {error ? <Text className='plan-today-error'>{error}</Text> : null}
        </View>
      ) : null}
    </View>
  )
}
