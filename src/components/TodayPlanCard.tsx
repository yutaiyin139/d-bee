import { useState } from 'react'
import {
  DIET_MEAL_SLOTS, DIET_PLAN_FROM_NOTE, dietDayTotals, dietLine, dietPlanDayIndex, dietPlanProfileBudgetNote, dietSlotItems, roundTo,
  type DietFood, type DietMealSlot, type DietPlanRun,
} from '@dbee/shared'
import { saveMealsOrKeep } from '../lib/outboxQueue'
import type { MealEntry, MealType } from '../types'

interface TodayPlanCardProps {
  run: DietPlanRun
  foods: DietFood[]
  logDate: string
  entries: MealEntry[]
  onLogged: () => void
  onOpenPlan: (dayIndex: number) => void
  budgetKcal?: number | null
}

export function TodayPlanCard({ run, foods, logDate, entries, onLogged, onOpenPlan, budgetKcal }: TodayPlanCardProps) {
  const [busy, setBusy] = useState<DietMealSlot | null>(null)
  const [error, setError] = useState('')
  const [collapsed, setCollapsed] = useState(true)
  const placed = dietPlanDayIndex(run.startedOn, logDate, run.plan.days)
  if (!placed || placed.state === 'before') return null
  if (placed.state === 'after') {
    return (
      <div className="card plan-today">
        <div className="plan-kicker">超出计划天数</div>
        <strong>{run.plan.title}</strong>
        <p className="hint">这一天已经超出计划天数，不会从食谱记入。到期当天之后，打开首页会自动结束这份计划，已经记入的饮食还在。</p>
      </div>
    )
  }
  const day = run.plan.meals[placed.index]
  if (!day) return null
  const totals = dietDayTotals(day, foods)
  const note = `第 ${placed.index + 1} / ${run.plan.days} 天`
  const budgetNote = dietPlanProfileBudgetNote(run.plan.daily, budgetKcal)
  const loggedKcal = entries.reduce((sum, entry) => sum + (entry.calories || 0), 0)

  async function logSlot(slot: DietMealSlot) {
    const items = dietSlotItems(day, slot).map((item) => dietLine(item, foods)).filter((line) => line != null)
    if (items.length === 0 || busy) return
    setBusy(slot)
    setError('')
    try {
      await saveMealsOrKeep(items.map((line) => ({
        log_date: logDate,
        meal_type: slot as MealType,
        food_name: line.name,
        quantity_text: line.amount,
        grams: line.grams,
        calories: line.kcal,
        protein_g: roundTo(line.protein, 1),
        carb_g: roundTo(line.carbs, 1),
        fat_g: roundTo(line.fat, 1),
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
          <div className="plan-kicker">今日参考食谱</div>
          <strong>{run.plan.title}</strong>
          <div className="hint">{note} · 计划参考 {totals.kcal} 千卡</div>
          <div className="hint">今日已记 {loggedKcal} 千卡 · 参考即可，不必照吃</div>
          {budgetNote && <div className="hint">{budgetNote}</div>}
          {budgetNote && run.plan.id === 'custom' && <div className="hint">打开计划后可以按新预算重排，已经记入的饮食不变。</div>}
        </div>
        <button
          type="button"
          className="checkup-toggle"
          onClick={() => setCollapsed((v) => !v)}
          aria-expanded={!collapsed}
          aria-label={collapsed ? '展开今日食谱' : '收起今日食谱'}
        >
          <span className={`toggle-chevron ${collapsed ? 'is-folded' : ''}`}>▾</span>
          <span className="toggle-label">{collapsed ? '展开' : '收起'}</span>
        </button>
      </div>
      <div className={`checkup-detail ${collapsed ? 'is-folded' : ''}`}>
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
      <button type="button" className="btn-text" onClick={() => onOpenPlan(placed.index)}>查看计划</button>
      {error && <div className="notice err">{error}</div>}
      </div>
    </div>
  )
}
