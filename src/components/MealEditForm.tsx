import { MEAL_EDIT_TYPES, MEAL_PORTION_STEPS, type MealEditDraft, type MealEditSource, mealEditApplyPortion, mealEditChangeGrams } from '@dbee/shared'
import { lookupFood } from '../lib/foods'
import { MEAL_LABELS } from '../types'

export function MealEditForm({
  draft,
  source,
  saving,
  onChange,
  onSave,
  onCancel,
}: {
  draft: MealEditDraft
  source: MealEditSource
  saving: boolean
  onChange: (next: MealEditDraft) => void
  onSave: () => void
  onCancel: () => void
}) {
  const catalog = lookupFood(source.food_name)
  const baseGrams = catalog && catalog.portionG > 0 ? catalog.portionG : Number(source.grams) || 0
  const portionHint = catalog && catalog.portionG > 0
    ? `1 份 ≈ ${catalog.portionG} 克（${catalog.portionLabel}）`
    : baseGrams > 0
      ? `按这次记录的 ${Math.round(baseGrams)} 克作为 1 份`
      : ''
  return (
    <div className="meal-edit">
      <input
        value={draft.foodName}
        maxLength={60}
        aria-label="食物名称"
        onChange={(ev) => onChange({ ...draft, foodName: ev.target.value })}
      />
      <div className="meal-edit-meals">
        {MEAL_EDIT_TYPES.map((m) => (
          <button
            key={m}
            type="button"
            className={draft.mealType === m ? 'active' : ''}
            onClick={() => onChange({ ...draft, mealType: m })}
          >
            {MEAL_LABELS[m]}
          </button>
        ))}
      </div>
      <div className="meal-edit-nums">
        <label>克<input inputMode="numeric" aria-label="份量克数" value={draft.grams} onChange={(ev) => onChange(mealEditChangeGrams(draft, ev.target.value.replace(/[^\d]/g, ''), source))} /></label>
        <label>热量<input inputMode="decimal" aria-label="热量" value={draft.calories} onChange={(ev) => onChange({ ...draft, nutritionTouched: true, calories: ev.target.value.replace(/[^\d.]/g, '') })} /></label>
        <label>蛋白<input inputMode="decimal" aria-label="蛋白质" value={draft.protein} onChange={(ev) => onChange({ ...draft, nutritionTouched: true, protein: ev.target.value.replace(/[^\d.]/g, '') })} /></label>
        <label>碳水<input inputMode="decimal" aria-label="碳水" value={draft.carb} onChange={(ev) => onChange({ ...draft, nutritionTouched: true, carb: ev.target.value.replace(/[^\d.]/g, '') })} /></label>
        <label>脂肪<input inputMode="decimal" aria-label="脂肪" value={draft.fat} onChange={(ev) => onChange({ ...draft, nutritionTouched: true, fat: ev.target.value.replace(/[^\d.]/g, '') })} /></label>
      </div>
      {baseGrams > 0 && (
        <div className="meal-portion">
          {MEAL_PORTION_STEPS.map((step) => (
            <button
              key={step.label}
              type="button"
              onClick={() => onChange(mealEditApplyPortion(draft, source, step.factor, baseGrams))}
            >
              {step.label}
            </button>
          ))}
        </div>
      )}
      {portionHint ? <div className="helper">{portionHint}</div> : null}
      <div className="helper">改克数时热量按比例变。直接改热量后，就按你填的数字保存。</div>
      <div className="meal-edit-actions">
        <button type="button" className="btn-text" disabled={saving} onClick={onSave}>{saving ? '保存中…' : '保存'}</button>
        <button type="button" className="btn-text" onClick={onCancel}>取消</button>
      </div>
    </div>
  )
}
