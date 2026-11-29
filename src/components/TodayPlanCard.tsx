import { useState } from 'react'
import {
  DIET_MEAL_SLOTS, DIET_PLAN_FROM_NOTE, dietDayTotals, dietLine, dietPlanDayIndex, dietSlotItems,
  type DietFood, type DietMealSlot, type DietPlanRun,
} from '@dbee/shared'
import { insertMeals } from '../lib/api'
import type { MealEntry, MealType } from '../types'

interface TodayPlanCardProps {
  run: DietPlanRun
  foods: DietFood[]
  logDate: string
  entries: MealEntry[]
  onLogged: () => void
  onOpenPlan: () => void
}

export function TodayPlanCard({ run, foods, logDate, entries, onLogged, onOpenPlan }: TodayPlanCardProps) {
  const [busy, setBusy] = useState<DietMealSlot | null>(null)
  const [error, setError] = useState('')
  const placed = dietPlanDayIndex(run.startedOn, logDate, run.plan.days)
  if (!placed || placed.state === 'before') return null
  const day = run.plan.meals[placed.index]
  if (!day) return null
  const totals = dietDayTotals(day, foods)
  const note = placed.state === 'after'
    ? '这一天已经超出计划天数，下面是最后一天的食谱'
    : `第 ${placed.index + 1} / ${run.plan.days} 天`

  async function logSlot(slot: DietMealSlot) {
    const items = dietSlotItems(day, slot).map((item) => dietLine(item, foods)).filter((line) => line != null)
    if (items.length === 0 || busy) return
    setBusy(slot)
    setError('')
    try {
      await insertMeals(items.map((line) => ({
        log_date: logDate,
        meal_type: slot as MealType,
        food_name: line.name,
        quantity_text: line.amount,
        grams: null,
        calories: line.kcal,
        protein_g: Math.round(line.protein * 10) / 10,
        carb_g: Math.round(line.carbs * 10) / 10,
        fat_g: Math.round(line.fat * 10) / 10,
        source: 'manual',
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
    <div className="card plan-today">
      <div className="plan-today-head">
        <div>
          <div className="plan-kicker">正在执行</div>
          <strong>{run.plan.title}</strong>
          <div className="hint">{note} · 食材合计 {totals.kcal} 千卡</div>
        </div>
        <button type="button" className="btn-text" onClick={onOpenPlan}>查看计划</button>
      </div>
      {DIET_MEAL_SLOTS.map((slot) => {
        const lines = dietSlotItems(day, slot.id).map((item) => dietLine(item, foods)).filter((line) => line != null)
        if (lines.length === 0) return null
        const logged = entries.some((entry) => entry.meal_type === slot.id && entry.ai_note === DIET_PLAN_FROM_NOTE)
        return (
          <div className="plan-today-meal" key={slot.id}>
            <div className="plan-today-meal-head">
              <span>{slot.name}</span>
              <button type="button" className="btn-text" disabled={logged || busy === slot.id} onClick={() => void logSlot(slot.id)}>
                {logged ? '已记入' : busy === slot.id ? '记入中…' : '记入这一餐'}
              </button>
            </div>
            {lines.map((line) => (
              <div className="plan-today-line" key={`${slot.id}-${line.name}-${line.amount}`}>
                <span>{line.name}</span>
                <span>{line.kcal} 千卡 · {line.amount}</span>
              </div>
            ))}
          </div>
        )
      })}
      <p className="hint">记入后才算今天吃过。食材热量来自计划食物库，不会改你的每日预算。</p>
      {error && <div className="notice err">{error}</div>}
    </div>
  )
}
