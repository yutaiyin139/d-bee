import { Input, Text, View, Button } from '@tarojs/components'
import { MEAL_EDIT_TYPES, type MealEditDraft, type MealEditSource, mealEditChangeGrams } from '@dbee/shared'

const LABELS = { breakfast: '早餐', lunch: '午餐', dinner: '晚餐', snack: '加餐' }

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
  return (
    <View className='meal-edit'>
      <Input value={draft.foodName} maxlength={60} onInput={(ev) => onChange({ ...draft, foodName: ev.detail.value })} />
      <View className='meal-edit-meals'>
        {MEAL_EDIT_TYPES.map((m) => (
          <Button key={m} className={draft.mealType === m ? 'active' : ''} onClick={() => onChange({ ...draft, mealType: m })}>
            {LABELS[m]}
          </Button>
        ))}
      </View>
      <View className='meal-edit-nums'>
        <Text>克</Text>
        <Input type='number' value={draft.grams} onInput={(ev) => onChange(mealEditChangeGrams(draft, ev.detail.value.replace(/[^\d]/g, ''), source))} />
        <Text>热量</Text>
        <Input type='digit' value={draft.calories} onInput={(ev) => onChange({ ...draft, nutritionTouched: true, calories: ev.detail.value.replace(/[^\d.]/g, '') })} />
        <Text>蛋白</Text>
        <Input type='digit' value={draft.protein} onInput={(ev) => onChange({ ...draft, nutritionTouched: true, protein: ev.detail.value.replace(/[^\d.]/g, '') })} />
        <Text>碳水</Text>
        <Input type='digit' value={draft.carb} onInput={(ev) => onChange({ ...draft, nutritionTouched: true, carb: ev.detail.value.replace(/[^\d.]/g, '') })} />
        <Text>脂肪</Text>
        <Input type='digit' value={draft.fat} onInput={(ev) => onChange({ ...draft, nutritionTouched: true, fat: ev.detail.value.replace(/[^\d.]/g, '') })} />
      </View>
      <Text className='helper'>改克数时热量按比例变。直接改热量后，就按你填的数字保存。</Text>
      <View className='meal-edit-actions'>
        <Button className='btn-text' disabled={saving} onClick={onSave}>{saving ? '保存中…' : '保存'}</Button>
        <Button className='btn-text' onClick={onCancel}>取消</Button>
      </View>
    </View>
  )
}
