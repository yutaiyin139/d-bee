import { useEffect, useMemo, useRef, useState } from 'react'
import { Sheet } from './Sheet'
import { Scanner } from './Scanner'
import {
  MY_FOOD_TITLE, MY_FOOD_ACTION_LOG, MY_FOOD_ACTION_DELETE, MY_FOOD_ACTION_DELETE_CONFIRM,
  MY_FOOD_ACTION_LOGGING, MY_FOOD_LOGGED, MY_FOOD_LOG_ERROR, MY_FOOD_DELETE_ERROR, HEALTH_RECORD_LOADING,
  MY_FOOD_HUB, MY_FOOD_ACTION_EDIT, MY_FOOD_ACTION_DONE, MY_FOOD_ACTION_BACK, MY_FOOD_ACTION_SAVE, MY_FOOD_ACTION_SAVING,
  MY_FOOD_ACTION_REMOVE, MY_FOOD_ACTION_ADD_ITEM, MY_FOOD_ACTION_FAVORITE, MY_FOOD_ACTION_UNFAVORITE, MY_FOOD_ACTION_ADD,
  MY_FOOD_ACTION_NEW_COMBO, MY_FOOD_ACTION_NEW_CUSTOM, MY_FOOD_ACTION_NEW_PACKAGED, MY_FOOD_ACTION_NEW_DISH,
  MY_FOOD_ACTION_PICK_PHOTO, MY_FOOD_ACTION_CLOSE_SCAN, MY_FOOD_ACTION_RETRY, MY_FOOD_ACTION_SCAN,
  MY_FOOD_ADDED_ITEM, MY_FOOD_PICKER_SELECTED,
  MY_FOOD_COMBO_FORM_TITLE, MY_FOOD_CUSTOM_FORM_TITLE, MY_FOOD_PACKAGED_FORM_TITLE, MY_FOOD_DISH_FORM_TITLE, MY_FOOD_PICKER_TITLE,
  MY_FOOD_HUB_FAVORITE_TITLE, MY_FOOD_HUB_COMBO_TITLE, MY_FOOD_HUB_CUSTOM_TITLE, MY_FOOD_HUB_PACKAGED_TITLE, MY_FOOD_HUB_DISH_TITLE,
  MY_FOOD_EMPTY_GENERIC, MY_FOOD_COMBO_EMPTY_HINT, MY_FOOD_CUSTOM_EMPTY_HINT, MY_FOOD_PACKAGED_EMPTY_HINT, MY_FOOD_DISH_EMPTY,
  MY_FOOD_FAVORITE_EMPTY, MY_FOOD_FAVORITE_EMPTY_HINT, MY_FOOD_PICKER_EMPTY, MY_FOOD_PICKER_HINT, MY_FOOD_NO_ITEMS_YET,
  MY_FOOD_LABEL_COVER, MY_FOOD_LABEL_COVER_CHANGE, MY_FOOD_LABEL_NAME, MY_FOOD_PH_NAME,
  MY_FOOD_LABEL_COMBO_ITEMS, MY_FOOD_LABEL_COMBO_NOTE, MY_FOOD_PH_COMBO_NOTE, MY_FOOD_SECTION_BASIC, MY_FOOD_SECTION_OPTIONAL,
  MY_FOOD_LABEL_FOOD_NAME, MY_FOOD_PH_FOOD_NAME, MY_FOOD_LABEL_AMOUNT, MY_FOOD_LABEL_UNIT, MY_FOOD_PH_UNIT, MY_FOOD_DEFAULT_UNIT,
  MY_FOOD_LABEL_KCAL, MY_FOOD_UNIT_KCAL_TEXT, MY_FOOD_UNIT_KJ_TEXT, MY_FOOD_LABEL_PROTEIN, MY_FOOD_LABEL_FAT, MY_FOOD_LABEL_CARB,
  MY_FOOD_LABEL_FIBER, MY_FOOD_LABEL_SODIUM, MY_FOOD_LABEL_CUSTOM_PHOTO, MY_FOOD_PH_NUMBER, MY_FOOD_UNIT_G, MY_FOOD_UNIT_MG,
  MY_FOOD_CUSTOM_IMMUTABLE_HINT, MY_FOOD_LABEL_BARCODE, MY_FOOD_PH_BARCODE, MY_FOOD_LABEL_PACK_FRONT, MY_FOOD_LABEL_PACK_INGREDIENTS,
  MY_FOOD_LABEL_PACK_NUTRITION, MY_FOOD_LABEL_PACK_BARCODE, MY_FOOD_PACKAGED_BANNER, MY_FOOD_PACKAGED_PHOTO_HINT,
  MY_FOOD_PACKAGED_EXAMPLE_LINK, MY_FOOD_PACKAGED_EXAMPLE_HIDE, MY_FOOD_PACKAGED_EXAMPLES, MY_FOOD_LABEL_DISH_NAME, MY_FOOD_PH_DISH_NAME,
  MY_FOOD_LABEL_DISH_PHOTO, MY_FOOD_LABEL_DISH_STEPS, MY_FOOD_PH_DISH_STEPS, MY_FOOD_LABEL_DISH_ITEMS, MY_FOOD_PH_SEARCH_PICKER,
  MY_FOOD_PH_SEARCH_FAVORITE, MY_FOOD_LABEL_GRAMS, MY_FOOD_SAVED_COMBO, MY_FOOD_SAVED_CUSTOM, MY_FOOD_SAVED_PACKAGED,
  MY_FOOD_SAVED_DISH, MY_FOOD_FAVORITED, MY_FOOD_UNFAVORITED, MY_FOOD_DELETED, MY_FOOD_ERR_LOAD, MY_FOOD_ERR_SAVE, MY_FOOD_ERR_DELETE,
  MY_FOOD_ERR_FAVORITE, MY_FOOD_ERR_PHOTO, MY_FOOD_ERR_NAME, MY_FOOD_ERR_CUSTOM_AMOUNT, MY_FOOD_ERR_CUSTOM_KCAL,
  energyShare, energyToKcal, convertEnergyValue, sumMacros, comboItemFromFood, favoriteFromFood, validateCombo, validateCustomFood,
  validateDish, validatePackaged, asFavoritePayload, asCustomFoodPayload, asDishPayload, asPackagedPayload, customFoodToMeal,
  dishToMeals, favoriteToMeal, comboLine, customLine, dishLine, favoriteLine, packagedLine, resizeComboItem, roundTo,
  type MacroTotals, type EnergyShare, type MyFoodRecord, type CustomFoodPayload, type DishIngredient, type MyMealDraft,
} from '@dbee/shared'
import {
  listRecipes, saveRecipe, deleteRecipe, listMyFoods, saveMyFood, deleteMyFood,
} from '../lib/api'
import { saveMealsOrKeep } from '../lib/outboxQueue'
import { searchFoods, type FoodItem } from '../lib/foods'
import { todayKey, guessMealType } from '../lib/nutrition'
import { checkStatBadges } from '../lib/badgeCheck'
import { takePhoto } from '../lib/capture'
import { compressImage } from '../lib/ai'
import type { Recipe, RecipeItem } from '../types'

type View =
  | 'hub' | 'favorites' | 'combos' | 'comboForm' | 'customs' | 'customForm'
  | 'packaged' | 'packagedForm' | 'dishes' | 'dishForm' | 'picker'

const TITLES: Record<View, string> = {
  hub: MY_FOOD_TITLE,
  favorites: MY_FOOD_HUB_FAVORITE_TITLE,
  combos: MY_FOOD_HUB_COMBO_TITLE,
  comboForm: MY_FOOD_COMBO_FORM_TITLE,
  customs: MY_FOOD_HUB_CUSTOM_TITLE,
  customForm: MY_FOOD_CUSTOM_FORM_TITLE,
  packaged: MY_FOOD_HUB_PACKAGED_TITLE,
  packagedForm: MY_FOOD_PACKAGED_FORM_TITLE,
  dishes: MY_FOOD_HUB_DISH_TITLE,
  dishForm: MY_FOOD_DISH_FORM_TITLE,
  picker: MY_FOOD_PICKER_TITLE,
}

const EMPTY_COMBO = { name: '', note: '', cover: '', items: [] as RecipeItem[] }
const EMPTY_CUSTOM = {
  name: '', amount: '1', unit: '', energy: '', energyUnit: 'kcal' as 'kcal' | 'kj',
  photo: '', protein: '', fat: '', carb: '', fiber: '', sodium: '',
}
const EMPTY_DISH = { name: '', photo: '', steps: '', ingredients: [] as DishIngredient[] }
const EMPTY_PACKAGED = { barcode: '', name: '', front: '', ingredients: '', nutrition: '', barcodePhoto: '' }

function MacroRing({ kcal, share }: { kcal: number; share: EnergyShare }) {
  const R = 40
  const C = 2 * Math.PI * R
  const segs = [
    { pct: share.proteinPct, color: 'var(--green)' },
    { pct: share.fatPct, color: 'var(--honey)' },
    { pct: share.carbPct, color: 'var(--blue)' },
  ]
  let offset = 0
  return (
    <div className="mf-ring">
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r={R} fill="none" stroke="var(--bg-2)" strokeWidth="9" />
        {segs.map((s, i) => {
          if (s.pct <= 0) return null
          const len = (s.pct / 100) * C
          const el = (
            <circle
              key={i} cx="50" cy="50" r={R} fill="none" stroke={s.color} strokeWidth="9"
              strokeDasharray={`${len} ${C - len}`} strokeDashoffset={-offset}
            />
          )
          offset += len
          return el
        })}
      </svg>
      <div className="mf-ring-center">
        <span className="mf-ring-kcal">{roundTo(kcal, 0)}</span>
        <span className="mf-ring-unit">{MY_FOOD_UNIT_KCAL_TEXT}</span>
      </div>
    </div>
  )
}

function MacroSummary({ macros }: { macros: MacroTotals }) {
  const share = energyShare(macros)
  const rows = [
    { name: MY_FOOD_LABEL_PROTEIN, color: 'var(--green)', pct: share.proteinPct, g: macros.protein },
    { name: MY_FOOD_LABEL_FAT, color: 'var(--honey)', pct: share.fatPct, g: macros.fat },
    { name: MY_FOOD_LABEL_CARB, color: 'var(--blue)', pct: share.carbPct, g: macros.carb },
  ]
  return (
    <div className="mf-summary">
      <MacroRing kcal={macros.kcal} share={share} />
      <div className="mf-macros">
        {rows.map((r) => (
          <div className="mf-macro" key={r.name}>
            <span className="mf-dot" style={{ background: r.color }} />
            <span className="mf-macro-name">{r.name}</span>
            <span className="mf-macro-pct">{r.pct}%</span>
            <span className="mf-macro-g">{roundTo(r.g, 1)} {MY_FOOD_UNIT_G}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

function PhotoField({ label, value, onPick, onClear }: { label: string; value: string; onPick: () => void; onClear: () => void }) {
  return (
    <div className="mf-field">
      <span className="mf-field-label">{label}</span>
      <div className="mf-photo-side">
        {value ? (
          <>
            <img className="mf-thumb" src={value} alt="" />
            <button className="btn-text" onClick={onClear}>{MY_FOOD_ACTION_REMOVE}</button>
          </>
        ) : (
          <button className="mf-pill" onClick={onPick}>{MY_FOOD_ACTION_PICK_PHOTO}</button>
        )}
      </div>
    </div>
  )
}

function NumField({ label, unit, value, onChange }: { label: string; unit: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="mf-field">
      <span className="mf-field-label">{label}</span>
      <input
        className="mf-input" type="number" inputMode="decimal" placeholder={MY_FOOD_PH_NUMBER}
        value={value} onChange={(e) => onChange(e.target.value)}
      />
      <span className="mf-unit-text">{unit}</span>
    </div>
  )
}

function EmptyBox({ title, hint }: { title: string; hint: string }) {
  return (
    <div className="empty-state">
      <div className="mf-empty-title">{title}</div>
      <div className="helper">{hint}</div>
    </div>
  )
}

/**
 * 「我的食物」：hub + 收藏 / 套餐 / 自定义食物 / 包装食品 / 菜肴（2026-12-16 按参考九屏重做）。
 * 套餐 = recipes（note/cover/is_public）；其余四类 = my_foods（kind + payload），迁移 0075。
 * 文案与校验全走 @dbee/shared myFoods.ts，两端同源。
 */
export function MyFoodSheet({ onClose }: { onClose: () => void }) {
  const [state, setState] = useState<'loading' | 'ok' | 'error'>('loading')
  const [myFoodsFailed, setMyFoodsFailed] = useState(false)
  const [combos, setCombos] = useState<Recipe[]>([])
  const [foods, setFoods] = useState<MyFoodRecord[]>([])
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)
  const [view, setView] = useState<View>('hub')
  const [editMode, setEditMode] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<number | null>(null)
  const [busyId, setBusyId] = useState<number | null>(null)
  const [saving, setSaving] = useState(false)

  const [comboDraft, setComboDraft] = useState(EMPTY_COMBO)
  const [customDraft, setCustomDraft] = useState(EMPTY_CUSTOM)
  const [dishDraft, setDishDraft] = useState(EMPTY_DISH)
  const [packagedDraft, setPackagedDraft] = useState(EMPTY_PACKAGED)
  const [pickerFor, setPickerFor] = useState<'combo' | 'dish'>('combo')
  const [pickerKeyword, setPickerKeyword] = useState('')
  const [favKeyword, setFavKeyword] = useState('')
  const [showExamples, setShowExamples] = useState(false)
  const [scanning, setScanning] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let alive = true
    setState('loading')
    setMyFoodsFailed(false)
    void (async () => {
      const [rr, rm] = await Promise.allSettled([listRecipes(), listMyFoods()])
      if (!alive) return
      if (rr.status === 'fulfilled') setCombos(rr.value)
      if (rm.status === 'fulfilled') setFoods(rm.value)
      else setMyFoodsFailed(true)
      setState(rr.status === 'fulfilled' ? 'ok' : 'error')
    })()
    return () => { alive = false }
  }, [reloadKey])

  // 切换视图或出现提示时滚回顶部，避免保存返回后停在列表底部看不到提示
  useEffect(() => {
    const el = rootRef.current?.closest('.sheet-body')
    if (el) el.scrollTop = 0
  }, [view, msg, reloadKey])

  // 删除确认态 3 秒自动复位
  useEffect(() => {
    if (pendingDelete == null) return
    const t = setTimeout(() => setPendingDelete(null), 3000)
    return () => clearTimeout(t)
  }, [pendingDelete])

  function go(v: View) {
    setView(v)
    setMsg(null)
    setEditMode(false)
    setPendingDelete(null)
    setScanning(false)
  }

  function parentOf(v: View): View {
    if (v === 'favorites' || v === 'combos' || v === 'customs' || v === 'packaged' || v === 'dishes') return 'hub'
    if (v === 'comboForm') return 'combos'
    if (v === 'customForm') return 'customs'
    if (v === 'packagedForm') return 'packaged'
    if (v === 'dishForm') return 'dishes'
    return 'hub'
  }

  function back() {
    if (view === 'picker') go(pickerFor === 'combo' ? 'comboForm' : 'dishForm')
    else go(parentOf(view))
  }

  function openHub(key: string) {
    if (key === 'favorite') go('favorites')
    else if (key === 'combo') go('combos')
    else if (key === 'custom') go('customs')
    else if (key === 'packaged') go('packaged')
    else go('dishes')
  }

  function openNew(key: string) {
    if (key === 'custom') openCustomForm()
    else if (key === 'packaged') openPackagedForm()
    else if (key === 'dish') openDishForm()
  }

  function openComboForm() {
    setComboDraft({ ...EMPTY_COMBO, items: [] })
    go('comboForm')
  }

  function openCustomForm() {
    setCustomDraft({ ...EMPTY_CUSTOM })
    go('customForm')
  }

  function openDishForm() {
    setDishDraft({ ...EMPTY_DISH, ingredients: [] })
    go('dishForm')
  }

  function openPackagedForm() {
    setPackagedDraft({ ...EMPTY_PACKAGED })
    setShowExamples(false)
    go('packagedForm')
  }

  function openPicker(forWho: 'combo' | 'dish') {
    setPickerFor(forWho)
    setPickerKeyword('')
    go('picker')
  }

  /* ── 落库：记一餐 ─────────────────────────────────────────── */

  /** 从食谱（套餐）记一餐：食材按实际摄入量直接落库为当天饮食记录 */
  async function logMeal(r: Recipe) {
    if (r.id == null) return
    setMsg(null)
    setBusyId(r.id)
    try {
      await saveMealsOrKeep(r.items.map((it) => ({
        log_date: todayKey(),
        meal_type: guessMealType(),
        food_name: it.food_name,
        quantity_text: it.quantity_text || `${it.grams} ${MY_FOOD_LABEL_GRAMS}`,
        grams: it.grams,
        calories: it.calories,
        protein_g: it.protein_g,
        carb_g: it.carb_g,
        fat_g: it.fat_g,
        sodium_mg: it.sodium_mg ?? null,
        fiber_g: it.fiber_g ?? null,
        added_sugar_g: it.added_sugar_g ?? null,
        source: 'manual',
      })))
      setMsg({ kind: 'ok', text: MY_FOOD_LOGGED(r.name, r.items.length) })
      void checkStatBadges()
    } catch (e) {
      setMsg({ kind: 'err', text: e instanceof Error ? e.message : MY_FOOD_LOG_ERROR })
    } finally {
      setBusyId(null)
    }
  }

  /** 收藏 / 自定义食物 / 菜肴 → 记一餐（食材逐条落库） */
  async function logMyFood(row: MyFoodRecord) {
    const id = row.id ?? -1
    let drafts: MyMealDraft[] = []
    if (row.kind === 'custom') drafts = [customFoodToMeal(row.name, asCustomFoodPayload(row.payload))]
    else if (row.kind === 'dish') drafts = dishToMeals(asDishPayload(row.payload))
    else if (row.kind === 'favorite') drafts = [favoriteToMeal(row.name, asFavoritePayload(row.payload))]
    if (drafts.length === 0) return
    setMsg(null)
    setBusyId(id)
    try {
      await saveMealsOrKeep(drafts.map((d) => ({
        log_date: todayKey(),
        meal_type: guessMealType(),
        food_name: d.food_name,
        quantity_text: d.quantity_text,
        grams: d.grams,
        calories: d.calories,
        protein_g: d.protein_g,
        carb_g: d.carb_g,
        fat_g: d.fat_g,
        sodium_mg: d.sodium_mg,
        fiber_g: d.fiber_g,
        added_sugar_g: null,
        source: 'manual',
      })))
      setMsg({ kind: 'ok', text: MY_FOOD_LOGGED(row.name, drafts.length) })
      void checkStatBadges()
    } catch (e) {
      setMsg({ kind: 'err', text: e instanceof Error ? e.message : MY_FOOD_LOG_ERROR })
    } finally {
      setBusyId(null)
    }
  }

  /** 删除套餐（二次确认防误触） */
  async function handleDelete(r: Recipe) {
    const id = r.id
    if (id == null) return
    if (pendingDelete !== id) {
      setPendingDelete(id)
      return
    }
    setPendingDelete(null)
    setMsg(null)
    try {
      await deleteRecipe(id)
      setCombos((prev) => prev.filter((x) => x.id !== id))
      setMsg({ kind: 'ok', text: MY_FOOD_DELETED })
      void checkStatBadges()
    } catch (e) {
      setMsg({ kind: 'err', text: e instanceof Error ? e.message : MY_FOOD_DELETE_ERROR })
    }
  }

  /** 删除 my_foods 记录（二次确认） */
  async function handleDeleteMyFood(id: number) {
    if (pendingDelete !== id) {
      setPendingDelete(id)
      return
    }
    setPendingDelete(null)
    setMsg(null)
    try {
      await deleteMyFood(id)
      setFoods((prev) => prev.filter((x) => x.id !== id))
      setMsg({ kind: 'ok', text: MY_FOOD_DELETED })
    } catch {
      setMsg({ kind: 'err', text: MY_FOOD_ERR_DELETE })
    }
  }

  async function removeFavoriteRow(row: MyFoodRecord) {
    if (row.id == null) return
    setMsg(null)
    try {
      await deleteMyFood(row.id)
      setFoods((prev) => prev.filter((x) => x.id !== row.id))
      setMsg({ kind: 'ok', text: MY_FOOD_UNFAVORITED })
    } catch {
      setMsg({ kind: 'err', text: MY_FOOD_ERR_FAVORITE })
    }
  }

  async function toggleFavorite(f: FoodItem) {
    setMsg(null)
    const existing = favFoods.find((x) => x.name === f.name)
    try {
      if (existing?.id != null) {
        await deleteMyFood(existing.id)
        setFoods((prev) => prev.filter((x) => x.id !== existing.id))
        setMsg({ kind: 'ok', text: MY_FOOD_UNFAVORITED })
      } else {
        const saved = await saveMyFood('favorite', f.name, favoriteFromFood(f) as unknown as Record<string, unknown>)
        setFoods((prev) => [saved, ...prev])
        setMsg({ kind: 'ok', text: MY_FOOD_FAVORITED })
      }
    } catch {
      setMsg({ kind: 'err', text: MY_FOOD_ERR_FAVORITE })
    }
  }

  /* ── 图片 ─────────────────────────────────────────────────── */

  async function pickPhoto(): Promise<string> {
    try {
      const file = await takePhoto()
      if (!file) return ''
      return await compressImage(file, 600, 0.7)
    } catch {
      setMsg({ kind: 'err', text: MY_FOOD_ERR_PHOTO })
      return ''
    }
  }

  async function pickComboCover() {
    const url = await pickPhoto()
    if (url) setComboDraft((d) => ({ ...d, cover: url }))
  }

  async function pickCustomPhoto() {
    const url = await pickPhoto()
    if (url) setCustomDraft((d) => ({ ...d, photo: url }))
  }

  async function pickDishPhoto() {
    const url = await pickPhoto()
    if (url) setDishDraft((d) => ({ ...d, photo: url }))
  }

  async function pickPackagedPhoto(key: 'front' | 'ingredients' | 'nutrition' | 'barcodePhoto') {
    const url = await pickPhoto()
    if (url) setPackagedDraft((d) => ({ ...d, [key]: url }))
  }

  /* ── 保存 ─────────────────────────────────────────────────── */

  async function submitCombo() {
    const err = validateCombo(comboDraft.name, comboDraft.items.length)
    if (err) { setMsg({ kind: 'err', text: err }); return }
    setSaving(true)
    setMsg(null)
    try {
      const saved = await saveRecipe(comboDraft.name.trim(), comboDraft.items, {
        note: comboDraft.note.trim(), cover: comboDraft.cover,
      })
      setCombos((prev) => [saved, ...prev])
      go('combos')
      setMsg({ kind: 'ok', text: MY_FOOD_SAVED_COMBO })
    } catch (e) {
      setMsg({ kind: 'err', text: e instanceof Error ? e.message : MY_FOOD_ERR_SAVE })
    } finally {
      setSaving(false)
    }
  }

  async function submitCustom() {
    if (!customDraft.name.trim()) { setMsg({ kind: 'err', text: MY_FOOD_ERR_NAME }); return }
    if (!(Number(customDraft.amount) > 0)) { setMsg({ kind: 'err', text: MY_FOOD_ERR_CUSTOM_AMOUNT }); return }
    const kcal = energyToKcal(customDraft.energy, customDraft.energyUnit)
    const err = validateCustomFood({ name: customDraft.name, amount: customDraft.amount, kcal })
    if (err) { setMsg({ kind: 'err', text: err }); return }
    const num = (s: string): number => (Number.isFinite(Number(s)) && Number(s) > 0 ? roundTo(Number(s), 2) : 0)
    const payload: CustomFoodPayload = {
      amount: Number(customDraft.amount),
      unit: customDraft.unit.trim() || MY_FOOD_DEFAULT_UNIT,
      kcal,
      protein_g: num(customDraft.protein),
      fat_g: num(customDraft.fat),
      carb_g: num(customDraft.carb),
      fiber_g: customDraft.fiber.trim() ? num(customDraft.fiber) : null,
      sodium_mg: customDraft.sodium.trim() ? roundTo(Number(customDraft.sodium), 0) : null,
      photo: customDraft.photo,
    }
    setSaving(true)
    setMsg(null)
    try {
      const saved = await saveMyFood('custom', customDraft.name.trim(), payload as unknown as Record<string, unknown>)
      setFoods((prev) => [saved, ...prev])
      go('customs')
      setMsg({ kind: 'ok', text: MY_FOOD_SAVED_CUSTOM })
    } catch (e) {
      setMsg({ kind: 'err', text: e instanceof Error ? e.message : MY_FOOD_ERR_SAVE })
    } finally {
      setSaving(false)
    }
  }

  async function submitDish() {
    const err = validateDish(dishDraft.name, dishDraft.ingredients.length)
    if (err) { setMsg({ kind: 'err', text: err }); return }
    setSaving(true)
    setMsg(null)
    try {
      const saved = await saveMyFood('dish', dishDraft.name.trim(), {
        photo: dishDraft.photo, steps: dishDraft.steps.trim(), ingredients: dishDraft.ingredients,
      })
      setFoods((prev) => [saved, ...prev])
      go('dishes')
      setMsg({ kind: 'ok', text: MY_FOOD_SAVED_DISH })
    } catch (e) {
      setMsg({ kind: 'err', text: e instanceof Error ? e.message : MY_FOOD_ERR_SAVE })
    } finally {
      setSaving(false)
    }
  }

  async function submitPackaged() {
    const err = validatePackaged({
      barcode: packagedDraft.barcode,
      name: packagedDraft.name,
      photos: [packagedDraft.front, packagedDraft.ingredients, packagedDraft.nutrition, packagedDraft.barcodePhoto],
    })
    if (err) { setMsg({ kind: 'err', text: err }); return }
    setSaving(true)
    setMsg(null)
    try {
      const saved = await saveMyFood('packaged', packagedDraft.name.trim(), {
        barcode: packagedDraft.barcode.trim(),
        front: packagedDraft.front,
        ingredients: packagedDraft.ingredients,
        nutrition: packagedDraft.nutrition,
        barcodePhoto: packagedDraft.barcodePhoto,
      })
      setFoods((prev) => [saved, ...prev])
      go('packaged')
      setMsg({ kind: 'ok', text: MY_FOOD_SAVED_PACKAGED })
    } catch (e) {
      setMsg({ kind: 'err', text: e instanceof Error ? e.message : MY_FOOD_ERR_SAVE })
    } finally {
      setSaving(false)
    }
  }

  /* ── 派生数据 ─────────────────────────────────────────────── */

  const favoriteFoods = useMemo(() => foods.filter((x) => x.kind === 'favorite'), [foods])
  const favFoods = favoriteFoods
  const customFoods = useMemo(() => foods.filter((x) => x.kind === 'custom'), [foods])
  const packagedFoods = useMemo(() => foods.filter((x) => x.kind === 'packaged'), [foods])
  const dishFoods = useMemo(() => foods.filter((x) => x.kind === 'dish'), [foods])
  const pickerResults = useMemo(() => (pickerKeyword.trim() ? searchFoods(pickerKeyword, 30) : []), [pickerKeyword])
  const favResults = useMemo(() => (favKeyword.trim() ? searchFoods(favKeyword, 12) : []), [favKeyword])
  const comboTotals = useMemo(() => sumMacros(comboDraft.items), [comboDraft.items])

  function addPickerFood(f: FoodItem) {
    const grams = f.portionG > 0 ? f.portionG : 100
    const it = comboItemFromFood(f, grams)
    if (pickerFor === 'combo') {
      setComboDraft((d) => ({ ...d, items: [...d.items, it] }))
    } else {
      setDishDraft((d) => ({
        ...d,
        ingredients: [...d.ingredients, {
          food_name: it.food_name, grams: it.grams, calories: it.calories,
          protein_g: it.protein_g, carb_g: it.carb_g, fat_g: it.fat_g,
        }],
      }))
    }
    setMsg({ kind: 'ok', text: MY_FOOD_ADDED_ITEM(f.name) })
  }

  function commitComboGrams(idx: number, grams: number) {
    setComboDraft((d) => ({ ...d, items: d.items.map((x, i) => (i === idx ? resizeComboItem(x, grams) : x)) }))
  }

  function commitDishGrams(idx: number, grams: number) {
    setDishDraft((d) => ({
      ...d,
      ingredients: d.ingredients.map((it, i) => {
        if (i !== idx) return it
        const oldG = it.grams > 0 ? it.grams : 1
        const g = Math.max(1, Math.round(Number(grams) || 1))
        const r = g / oldG
        return {
          ...it, grams: g,
          calories: roundTo(it.calories * r, 0),
          protein_g: roundTo(it.protein_g * r, 2),
          carb_g: roundTo(it.carb_g * r, 2),
          fat_g: roundTo(it.fat_g * r, 2),
        }
      }),
    }))
  }

  function switchEnergyUnit(to: 'kcal' | 'kj') {
    setCustomDraft((d) => ({ ...d, energy: convertEnergyValue(d.energy, d.energyUnit, to), energyUnit: to }))
  }

  const isRoot = view === 'hub'

  return (
    <Sheet title={TITLES[view]} onClose={onClose}>
      <div ref={rootRef}>
      {!isRoot && (
        <div className="mf-back" onClick={back} role="button" tabIndex={0}>
          <span>‹ {MY_FOOD_ACTION_BACK}</span>
        </div>
      )}

      {state === 'loading' && <div className="helper">{HEALTH_RECORD_LOADING}</div>}
      {state === 'error' && (
        <>
          <div className="notice err">{MY_FOOD_ERR_LOAD}</div>
          <button className="btn" onClick={() => setReloadKey((k) => k + 1)}>{MY_FOOD_ACTION_RETRY}</button>
        </>
      )}
      {msg && <div className={`notice ${msg.kind}`}>{msg.text}</div>}

      {state === 'ok' && view === 'hub' && (
        <>
          {myFoodsFailed && <div className="notice err">{MY_FOOD_ERR_LOAD}</div>}
          <div className="card" style={{ padding: '4px 18px' }}>
            {MY_FOOD_HUB.map((h) => (
              <div
                key={h.key} className="mf-hub-row" role="button" tabIndex={0}
                onClick={() => openHub(h.key)}
              >
                <div className="mf-hub-main">
                  <span className="mf-hub-title">{h.title}</span>
                  <span className="mf-hub-sub">{h.sub}</span>
                </div>
                {h.action && (
                  <button className="mf-pill" onClick={(e) => { e.stopPropagation(); openNew(h.key) }}>{h.action}</button>
                )}
              </div>
            ))}
          </div>
        </>
      )}

      {state === 'ok' && view === 'favorites' && (
        <>
          {myFoodsFailed && <div className="notice err">{MY_FOOD_ERR_LOAD}</div>}
          <div className="field" style={{ marginBottom: 10 }}>
            <input
              placeholder={MY_FOOD_PH_SEARCH_FAVORITE}
              value={favKeyword}
              onChange={(e) => setFavKeyword(e.target.value)}
            />
          </div>
          {favResults.length > 0 && (
            <div className="card card-tight" style={{ padding: '4px 16px', marginBottom: 14 }}>
              {favResults.map((f) => {
                const on = favoriteFoods.some((x) => x.name === f.name)
                return (
                  <div key={f.name} className="food-row">
                    <div style={{ minWidth: 0 }}>
                      <div className="nm">{f.name}</div>
                      <div className="sub">{favoriteLine(favoriteFromFood(f))}</div>
                    </div>
                    <button className="btn-text" onClick={() => void toggleFavorite(f)}>
                      {on ? MY_FOOD_ACTION_UNFAVORITE : MY_FOOD_ACTION_FAVORITE}
                    </button>
                  </div>
                )
              })}
            </div>
          )}
          {favoriteFoods.length === 0 ? (
            <EmptyBox title={MY_FOOD_FAVORITE_EMPTY} hint={MY_FOOD_FAVORITE_EMPTY_HINT} />
          ) : (
            <div className="card" style={{ padding: '4px 18px' }}>
              {favoriteFoods.map((row) => (
                <div className="mf-item" key={row.id ?? row.name}>
                  <div className="mf-item-main">
                    <span className="mf-item-name">{row.name}</span>
                    <span className="mf-item-sub">{favoriteLine(asFavoritePayload(row.payload))}</span>
                  </div>
                  <button
                    className="btn-text" disabled={busyId === row.id}
                    onClick={() => void logMyFood(row)}
                  >{busyId === row.id ? MY_FOOD_ACTION_LOGGING : MY_FOOD_ACTION_LOG}</button>
                  <button className="btn-text" onClick={() => void removeFavoriteRow(row)}>{MY_FOOD_ACTION_UNFAVORITE}</button>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {state === 'ok' && view === 'combos' && (
        <>
          {combos.length > 0 && (
            <div className="mf-top-actions">
              <button
                className="btn-text"
                onClick={() => { setEditMode((v) => !v); setPendingDelete(null) }}
              >{editMode ? MY_FOOD_ACTION_DONE : MY_FOOD_ACTION_EDIT}</button>
            </div>
          )}
          {combos.length === 0 ? (
            <EmptyBox title={MY_FOOD_EMPTY_GENERIC} hint={MY_FOOD_COMBO_EMPTY_HINT} />
          ) : (
            <div className="card" style={{ padding: '4px 18px' }}>
              {combos.map((r) => (
                <div className="mf-item" key={r.id ?? r.name}>
                  {r.cover ? <img className="mf-thumb" src={r.cover} alt="" /> : null}
                  <div className="mf-item-main">
                    <span className="mf-item-name">{r.name}</span>
                    <span className="mf-item-sub">
                      {comboLine(r.items.length, r.items.reduce((s, it) => s + (Number(it.calories) || 0), 0))}
                    </span>
                  </div>
                  {editMode ? (
                    <button
                      className={`btn-text ${pendingDelete === r.id ? 'danger' : ''}`}
                      onClick={() => void handleDelete(r)}
                    >{pendingDelete === r.id ? MY_FOOD_ACTION_DELETE_CONFIRM : MY_FOOD_ACTION_DELETE}</button>
                  ) : (
                    <button
                      className="btn-text" disabled={busyId === r.id}
                      onClick={() => void logMeal(r)}
                    >{busyId === r.id ? MY_FOOD_ACTION_LOGGING : MY_FOOD_ACTION_LOG}</button>
                  )}
                </div>
              ))}
            </div>
          )}
          <button className="btn" style={{ marginTop: 8 }} onClick={openComboForm}>{MY_FOOD_ACTION_NEW_COMBO}</button>
        </>
      )}

      {state === 'ok' && view === 'comboForm' && (
        <>
          <button className={`mf-cover ${comboDraft.cover ? 'has-img' : ''}`} onClick={() => void pickComboCover()}>
            {comboDraft.cover
              ? <img className="mf-cover-img" src={comboDraft.cover} alt="" />
              : <span>{MY_FOOD_LABEL_COVER}</span>}
          </button>
          {comboDraft.cover && (
            <div className="mf-cover-actions">
              <button className="btn-text" onClick={() => void pickComboCover()}>{MY_FOOD_LABEL_COVER_CHANGE}</button>
              <button className="btn-text danger" onClick={() => setComboDraft((d) => ({ ...d, cover: '' }))}>{MY_FOOD_ACTION_REMOVE}</button>
            </div>
          )}
          <div className="card" style={{ marginTop: 12, padding: '4px 18px' }}>
            <div className="mf-field">
              <span className="mf-field-label">{MY_FOOD_LABEL_NAME}<span className="mf-req">*</span></span>
              <input
                className="mf-input" maxLength={40} placeholder={MY_FOOD_PH_NAME}
                value={comboDraft.name}
                onChange={(e) => setComboDraft((d) => ({ ...d, name: e.target.value }))}
              />
            </div>
          </div>

          <div className="card" style={{ marginTop: 12 }}>
            <MacroSummary macros={comboTotals} />
          </div>

          <div className="mf-section-head">
            <span>{MY_FOOD_LABEL_COMBO_ITEMS}<span className="mf-req">*</span></span>
            <button className="mf-pill" onClick={() => openPicker('combo')}>{MY_FOOD_ACTION_ADD_ITEM}</button>
          </div>
          {comboDraft.items.length === 0 ? (
            <div className="helper">{MY_FOOD_NO_ITEMS_YET}</div>
          ) : (
            <div className="card card-tight" style={{ padding: '4px 16px' }}>
              {comboDraft.items.map((it, idx) => (
                <div className="mf-item" key={`${it.food_name}-${it.grams}-${idx}`}>
                  <div className="mf-item-main">
                    <span className="mf-item-name">{it.food_name}</span>
                    <span className="mf-item-sub">{it.calories} {MY_FOOD_UNIT_KCAL_TEXT}</span>
                  </div>
                  <input
                    className="mf-grams" type="number" inputMode="decimal"
                    defaultValue={it.grams} aria-label={MY_FOOD_LABEL_GRAMS}
                    onBlur={(e) => commitComboGrams(idx, Number(e.target.value))}
                  />
                  <span className="mf-unit-text">{MY_FOOD_LABEL_GRAMS}</span>
                  <button
                    className="btn-text"
                    onClick={() => setComboDraft((d) => ({ ...d, items: d.items.filter((_, i) => i !== idx) }))}
                  >{MY_FOOD_ACTION_REMOVE}</button>
                </div>
              ))}
            </div>
          )}

          <div className="card" style={{ marginTop: 12 }}>
            <div className="mf-field-label" style={{ marginBottom: 4 }}>{MY_FOOD_LABEL_COMBO_NOTE}</div>
            <textarea
              className="mf-textarea" maxLength={200} placeholder={MY_FOOD_PH_COMBO_NOTE}
              value={comboDraft.note}
              onChange={(e) => setComboDraft((d) => ({ ...d, note: e.target.value }))}
            />
          </div>
          <button
            className="btn" style={{ marginTop: 8 }}
            disabled={saving || !comboDraft.name.trim() || comboDraft.items.length === 0}
            onClick={() => void submitCombo()}
          >{saving ? MY_FOOD_ACTION_SAVING : MY_FOOD_ACTION_SAVE}</button>
        </>
      )}

      {state === 'ok' && view === 'customs' && (
        <>
          {myFoodsFailed && <div className="notice err">{MY_FOOD_ERR_LOAD}</div>}
          {customFoods.length > 0 && (
            <div className="mf-top-actions">
              <button
                className="btn-text"
                onClick={() => { setEditMode((v) => !v); setPendingDelete(null) }}
              >{editMode ? MY_FOOD_ACTION_DONE : MY_FOOD_ACTION_EDIT}</button>
            </div>
          )}
          {customFoods.length === 0 ? (
            <EmptyBox title={MY_FOOD_EMPTY_GENERIC} hint={MY_FOOD_CUSTOM_EMPTY_HINT} />
          ) : (
            <div className="card" style={{ padding: '4px 18px' }}>
              {customFoods.map((row) => (
                <div className="mf-item" key={row.id ?? row.name}>
                  {'photo' in row.payload && row.payload.photo ? <img className="mf-thumb" src={asCustomFoodPayload(row.payload).photo} alt="" /> : null}
                  <div className="mf-item-main">
                    <span className="mf-item-name">{row.name}</span>
                    <span className="mf-item-sub">{customLine(asCustomFoodPayload(row.payload))}</span>
                  </div>
                  {editMode ? (
                    <button
                      className={`btn-text ${pendingDelete === row.id ? 'danger' : ''}`}
                      onClick={() => { if (row.id != null) void handleDeleteMyFood(row.id) }}
                    >{pendingDelete === row.id ? MY_FOOD_ACTION_DELETE_CONFIRM : MY_FOOD_ACTION_DELETE}</button>
                  ) : (
                    <button
                      className="btn-text" disabled={busyId === row.id}
                      onClick={() => void logMyFood(row)}
                    >{busyId === row.id ? MY_FOOD_ACTION_LOGGING : MY_FOOD_ACTION_LOG}</button>
                  )}
                </div>
              ))}
            </div>
          )}
          <button className="btn" style={{ marginTop: 8 }} onClick={openCustomForm}>{MY_FOOD_ACTION_NEW_CUSTOM}</button>
        </>
      )}

      {state === 'ok' && view === 'customForm' && (
        <>
          <div className="mf-section-label">{MY_FOOD_SECTION_BASIC}</div>
          <div className="card" style={{ padding: '4px 18px' }}>
            <div className="mf-field">
              <span className="mf-field-label">{MY_FOOD_LABEL_FOOD_NAME}<span className="mf-req">*</span></span>
              <input
                className="mf-input" maxLength={30} placeholder={MY_FOOD_PH_FOOD_NAME}
                value={customDraft.name}
                onChange={(e) => setCustomDraft((d) => ({ ...d, name: e.target.value }))}
              />
            </div>
            <div className="mf-field">
              <span className="mf-field-label">{MY_FOOD_LABEL_AMOUNT}</span>
              <input
                className="mf-input" type="number" inputMode="decimal"
                value={customDraft.amount}
                onChange={(e) => setCustomDraft((d) => ({ ...d, amount: e.target.value }))}
              />
            </div>
            <div className="mf-field">
              <span className="mf-field-label">{MY_FOOD_LABEL_UNIT}</span>
              <input
                className="mf-input" maxLength={10} placeholder={MY_FOOD_PH_UNIT}
                value={customDraft.unit}
                onChange={(e) => setCustomDraft((d) => ({ ...d, unit: e.target.value }))}
              />
            </div>
            <div className="mf-field">
              <span className="mf-field-label">{MY_FOOD_LABEL_KCAL}<span className="mf-req">*</span></span>
              <input
                className="mf-input" type="number" inputMode="decimal" placeholder={MY_FOOD_PH_NUMBER}
                value={customDraft.energy}
                onChange={(e) => setCustomDraft((d) => ({ ...d, energy: e.target.value }))}
              />
              <div className="mf-seg">
                <button className={customDraft.energyUnit === 'kcal' ? 'on' : ''} onClick={() => switchEnergyUnit('kcal')}>{MY_FOOD_UNIT_KCAL_TEXT}</button>
                <button className={customDraft.energyUnit === 'kj' ? 'on' : ''} onClick={() => switchEnergyUnit('kj')}>{MY_FOOD_UNIT_KJ_TEXT}</button>
              </div>
            </div>
          </div>
          <div className="mf-section-label">{MY_FOOD_SECTION_OPTIONAL}</div>
          <div className="card" style={{ padding: '4px 18px' }}>
            <PhotoField
              label={MY_FOOD_LABEL_CUSTOM_PHOTO} value={customDraft.photo}
              onPick={() => void pickCustomPhoto()}
              onClear={() => setCustomDraft((d) => ({ ...d, photo: '' }))}
            />
            <NumField label={MY_FOOD_LABEL_PROTEIN} unit={MY_FOOD_UNIT_G} value={customDraft.protein} onChange={(v) => setCustomDraft((d) => ({ ...d, protein: v }))} />
            <NumField label={MY_FOOD_LABEL_FAT} unit={MY_FOOD_UNIT_G} value={customDraft.fat} onChange={(v) => setCustomDraft((d) => ({ ...d, fat: v }))} />
            <NumField label={MY_FOOD_LABEL_CARB} unit={MY_FOOD_UNIT_G} value={customDraft.carb} onChange={(v) => setCustomDraft((d) => ({ ...d, carb: v }))} />
            <NumField label={MY_FOOD_LABEL_FIBER} unit={MY_FOOD_UNIT_G} value={customDraft.fiber} onChange={(v) => setCustomDraft((d) => ({ ...d, fiber: v }))} />
            <NumField label={MY_FOOD_LABEL_SODIUM} unit={MY_FOOD_UNIT_MG} value={customDraft.sodium} onChange={(v) => setCustomDraft((d) => ({ ...d, sodium: v }))} />
          </div>
          <div className="helper">{MY_FOOD_CUSTOM_IMMUTABLE_HINT}</div>
          <button
            className="btn" style={{ marginTop: 8 }} disabled={saving}
            onClick={() => void submitCustom()}
          >{saving ? MY_FOOD_ACTION_SAVING : MY_FOOD_ACTION_SAVE}</button>
        </>
      )}

      {state === 'ok' && view === 'packaged' && (
        <>
          {myFoodsFailed && <div className="notice err">{MY_FOOD_ERR_LOAD}</div>}
          {packagedFoods.length > 0 && (
            <div className="mf-top-actions">
              <button
                className="btn-text"
                onClick={() => { setEditMode((v) => !v); setPendingDelete(null) }}
              >{editMode ? MY_FOOD_ACTION_DONE : MY_FOOD_ACTION_EDIT}</button>
            </div>
          )}
          {packagedFoods.length === 0 ? (
            <EmptyBox title={MY_FOOD_EMPTY_GENERIC} hint={MY_FOOD_PACKAGED_EMPTY_HINT} />
          ) : (
            <div className="card" style={{ padding: '4px 18px' }}>
              {packagedFoods.map((row) => {
                const p = asPackagedPayload(row.payload)
                return (
                  <div className="mf-item" key={row.id ?? row.name}>
                    {p.front ? <img className="mf-thumb" src={p.front} alt="" /> : null}
                    <div className="mf-item-main">
                      <span className="mf-item-name">{row.name}</span>
                      <span className="mf-item-sub">{packagedLine(p.barcode)}</span>
                    </div>
                    {editMode && (
                      <button
                        className={`btn-text ${pendingDelete === row.id ? 'danger' : ''}`}
                        onClick={() => { if (row.id != null) void handleDeleteMyFood(row.id) }}
                      >{pendingDelete === row.id ? MY_FOOD_ACTION_DELETE_CONFIRM : MY_FOOD_ACTION_DELETE}</button>
                    )}
                  </div>
                )
              })}
            </div>
          )}
          <button className="btn" style={{ marginTop: 8 }} onClick={openPackagedForm}>{MY_FOOD_ACTION_NEW_PACKAGED}</button>
        </>
      )}

      {state === 'ok' && view === 'packagedForm' && (
        <>
          {scanning ? (
            <div className="card">
              <Scanner
                onDetected={(code) => {
                  setPackagedDraft((d) => ({ ...d, barcode: code.replace(/\D/g, '') }))
                  setScanning(false)
                }}
              />
              <button className="btn-text" style={{ marginTop: 8 }} onClick={() => setScanning(false)}>{MY_FOOD_ACTION_CLOSE_SCAN}</button>
            </div>
          ) : (
            <>
              <div className="notice info">{MY_FOOD_PACKAGED_BANNER}</div>
              <div className="card" style={{ padding: '4px 18px' }}>
                <div className="mf-field">
                  <span className="mf-field-label">{MY_FOOD_LABEL_BARCODE}<span className="mf-req">*</span></span>
                  <input
                    className="mf-input" inputMode="numeric" maxLength={14} placeholder={MY_FOOD_PH_BARCODE}
                    value={packagedDraft.barcode}
                    onChange={(e) => setPackagedDraft((d) => ({ ...d, barcode: e.target.value.replace(/\D/g, '').slice(0, 14) }))}
                  />
                  <button className="mf-pill" onClick={() => setScanning(true)}>{MY_FOOD_ACTION_SCAN}</button>
                </div>
                <div className="mf-field">
                  <span className="mf-field-label">{MY_FOOD_LABEL_FOOD_NAME}<span className="mf-req">*</span></span>
                  <input
                    className="mf-input" maxLength={40} placeholder=""
                    value={packagedDraft.name}
                    onChange={(e) => setPackagedDraft((d) => ({ ...d, name: e.target.value }))}
                  />
                </div>
                <PhotoField label={MY_FOOD_LABEL_PACK_FRONT} value={packagedDraft.front} onPick={() => void pickPackagedPhoto('front')} onClear={() => setPackagedDraft((d) => ({ ...d, front: '' }))} />
                <PhotoField label={MY_FOOD_LABEL_PACK_INGREDIENTS} value={packagedDraft.ingredients} onPick={() => void pickPackagedPhoto('ingredients')} onClear={() => setPackagedDraft((d) => ({ ...d, ingredients: '' }))} />
                <PhotoField label={MY_FOOD_LABEL_PACK_NUTRITION} value={packagedDraft.nutrition} onPick={() => void pickPackagedPhoto('nutrition')} onClear={() => setPackagedDraft((d) => ({ ...d, nutrition: '' }))} />
                <PhotoField label={MY_FOOD_LABEL_PACK_BARCODE} value={packagedDraft.barcodePhoto} onPick={() => void pickPackagedPhoto('barcodePhoto')} onClear={() => setPackagedDraft((d) => ({ ...d, barcodePhoto: '' }))} />
              </div>
              <div className="helper" style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                <span>{MY_FOOD_PACKAGED_PHOTO_HINT}</span>
                <button className="btn-text" onClick={() => setShowExamples((v) => !v)}>
                  {showExamples ? MY_FOOD_PACKAGED_EXAMPLE_HIDE : MY_FOOD_PACKAGED_EXAMPLE_LINK}
                </button>
              </div>
              {showExamples && (
                <div className="notice info" style={{ marginTop: 8 }}>
                  {MY_FOOD_PACKAGED_EXAMPLES.map((line) => <div key={line}>{line}</div>)}
                </div>
              )}
              <button
                className="btn" style={{ marginTop: 12 }}
                disabled={saving || !packagedDraft.name.trim() || !packagedDraft.barcode || !packagedDraft.front || !packagedDraft.ingredients || !packagedDraft.nutrition || !packagedDraft.barcodePhoto}
                onClick={() => void submitPackaged()}
              >{saving ? MY_FOOD_ACTION_SAVING : MY_FOOD_ACTION_DONE}</button>
            </>
          )}
        </>
      )}

      {state === 'ok' && view === 'dishes' && (
        <>
          {myFoodsFailed && <div className="notice err">{MY_FOOD_ERR_LOAD}</div>}
          {dishFoods.length > 0 && (
            <div className="mf-top-actions">
              <button
                className="btn-text"
                onClick={() => { setEditMode((v) => !v); setPendingDelete(null) }}
              >{editMode ? MY_FOOD_ACTION_DONE : MY_FOOD_ACTION_EDIT}</button>
            </div>
          )}
          {dishFoods.length === 0 ? (
            <div className="empty-state">
              <div className="mf-empty-title">{MY_FOOD_DISH_EMPTY}</div>
            </div>
          ) : (
            <div className="card" style={{ padding: '4px 18px' }}>
              {dishFoods.map((row) => {
                const p = asDishPayload(row.payload)
                const t = sumMacros(p.ingredients)
                return (
                  <div className="mf-item" key={row.id ?? row.name}>
                    {p.photo ? <img className="mf-thumb" src={p.photo} alt="" /> : null}
                    <div className="mf-item-main">
                      <span className="mf-item-name">{row.name}</span>
                      <span className="mf-item-sub">{dishLine(p.ingredients.length, t.kcal)}</span>
                    </div>
                    {editMode ? (
                      <button
                        className={`btn-text ${pendingDelete === row.id ? 'danger' : ''}`}
                        onClick={() => { if (row.id != null) void handleDeleteMyFood(row.id) }}
                      >{pendingDelete === row.id ? MY_FOOD_ACTION_DELETE_CONFIRM : MY_FOOD_ACTION_DELETE}</button>
                    ) : (
                      <button
                        className="btn-text" disabled={busyId === row.id}
                        onClick={() => void logMyFood(row)}
                      >{busyId === row.id ? MY_FOOD_ACTION_LOGGING : MY_FOOD_ACTION_LOG}</button>
                    )}
                  </div>
                )
              })}
            </div>
          )}
          <button className="btn" style={{ marginTop: 8 }} onClick={openDishForm}>{MY_FOOD_ACTION_NEW_DISH}</button>
        </>
      )}

      {state === 'ok' && view === 'dishForm' && (
        <>
          <div className="card" style={{ padding: '4px 18px' }}>
            <div className="mf-field">
              <span className="mf-field-label">{MY_FOOD_LABEL_DISH_NAME}<span className="mf-req">*</span></span>
              <input
                className="mf-input" maxLength={40} placeholder={MY_FOOD_PH_DISH_NAME}
                value={dishDraft.name}
                onChange={(e) => setDishDraft((d) => ({ ...d, name: e.target.value }))}
              />
            </div>
            <PhotoField
              label={MY_FOOD_LABEL_DISH_PHOTO} value={dishDraft.photo}
              onPick={() => void pickDishPhoto()}
              onClear={() => setDishDraft((d) => ({ ...d, photo: '' }))}
            />
            <div style={{ padding: '10px 0' }}>
              <div className="mf-field-label" style={{ marginBottom: 4 }}>{MY_FOOD_LABEL_DISH_STEPS}</div>
              <textarea
                className="mf-textarea" maxLength={500} placeholder={MY_FOOD_PH_DISH_STEPS}
                value={dishDraft.steps}
                onChange={(e) => setDishDraft((d) => ({ ...d, steps: e.target.value }))}
              />
            </div>
          </div>
          <div className="mf-section-head">
            <span>{MY_FOOD_LABEL_DISH_ITEMS}<span className="mf-req">*</span></span>
            <button className="mf-pill" onClick={() => openPicker('dish')}>{MY_FOOD_ACTION_ADD_ITEM}</button>
          </div>
          {dishDraft.ingredients.length === 0 ? (
            <div className="helper">{MY_FOOD_NO_ITEMS_YET}</div>
          ) : (
            <div className="card card-tight" style={{ padding: '4px 16px' }}>
              {dishDraft.ingredients.map((it, idx) => (
                <div className="mf-item" key={`${it.food_name}-${it.grams}-${idx}`}>
                  <div className="mf-item-main">
                    <span className="mf-item-name">{it.food_name}</span>
                    <span className="mf-item-sub">{it.calories} {MY_FOOD_UNIT_KCAL_TEXT}</span>
                  </div>
                  <input
                    className="mf-grams" type="number" inputMode="decimal"
                    defaultValue={it.grams} aria-label={MY_FOOD_LABEL_GRAMS}
                    onBlur={(e) => commitDishGrams(idx, Number(e.target.value))}
                  />
                  <span className="mf-unit-text">{MY_FOOD_LABEL_GRAMS}</span>
                  <button
                    className="btn-text"
                    onClick={() => setDishDraft((d) => ({ ...d, ingredients: d.ingredients.filter((_, i) => i !== idx) }))}
                  >{MY_FOOD_ACTION_REMOVE}</button>
                </div>
              ))}
            </div>
          )}
          <button
            className="btn" style={{ marginTop: 12 }}
            disabled={saving || !dishDraft.name.trim() || dishDraft.ingredients.length === 0}
            onClick={() => void submitDish()}
          >{saving ? MY_FOOD_ACTION_SAVING : MY_FOOD_ACTION_SAVE}</button>
        </>
      )}

      {state === 'ok' && view === 'picker' && (
        <>
          <div className="field" style={{ marginBottom: 10 }}>
            <input
              placeholder={MY_FOOD_PH_SEARCH_PICKER}
              value={pickerKeyword}
              onChange={(e) => setPickerKeyword(e.target.value)}
            />
          </div>
          <div className="helper" style={{ marginBottom: 10 }}>{MY_FOOD_PICKER_HINT}</div>
          <div className="card card-tight" style={{ padding: '4px 16px' }}>
            {pickerResults.length === 0 && <div className="empty-state">{MY_FOOD_PICKER_EMPTY}</div>}
            {pickerResults.map((f) => (
              <div key={f.name} className="food-row">
                <div style={{ minWidth: 0 }}>
                  <div className="nm">{f.name}</div>
                  <div className="sub">{f.kcal} {MY_FOOD_UNIT_KCAL_TEXT} / 100g · {MY_FOOD_LABEL_PROTEIN} {f.protein}g · {f.portionLabel}</div>
                </div>
                <button className="btn-text" onClick={() => addPickerFood(f)}>{MY_FOOD_ACTION_ADD}</button>
              </div>
            ))}
          </div>
          <div className="helper" style={{ margin: '10px 2px 8px' }}>
            {MY_FOOD_PICKER_SELECTED(pickerFor === 'combo' ? comboDraft.items.length : dishDraft.ingredients.length)}
          </div>
          <button className="btn" onClick={back}>{MY_FOOD_ACTION_DONE}</button>
        </>
      )}
      </div>
    </Sheet>
  )
}
