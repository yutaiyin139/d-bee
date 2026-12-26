import { useEffect, useMemo, useState } from 'react'
import { View, Text, Input, Textarea, Image, ScrollView } from '@tarojs/components'
import Taro from '@tarojs/taro'
import {
  MY_FOOD_TITLE, MY_FOOD_ACTION_LOG, MY_FOOD_ACTION_DELETE, MY_FOOD_ACTION_DELETE_CONFIRM,
  MY_FOOD_ACTION_LOGGING, MY_FOOD_LOGGED, MY_FOOD_LOG_ERROR, MY_FOOD_DELETE_ERROR, HEALTH_RECORD_LOADING,
  MY_FOOD_HUB, MY_FOOD_ACTION_EDIT, MY_FOOD_ACTION_DONE, MY_FOOD_ACTION_BACK, MY_FOOD_ACTION_SAVE, MY_FOOD_ACTION_SAVING,
  MY_FOOD_ACTION_REMOVE, MY_FOOD_ACTION_ADD_ITEM, MY_FOOD_ACTION_FAVORITE, MY_FOOD_ACTION_UNFAVORITE, MY_FOOD_ACTION_ADD,
  MY_FOOD_ACTION_NEW_COMBO, MY_FOOD_ACTION_NEW_CUSTOM, MY_FOOD_ACTION_NEW_PACKAGED, MY_FOOD_ACTION_NEW_DISH,
  MY_FOOD_ACTION_PICK_PHOTO, MY_FOOD_ACTION_RETRY, MY_FOOD_ACTION_SCAN, MY_FOOD_ADDED_ITEM, MY_FOOD_PICKER_SELECTED,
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
  MY_FOOD_ERR_FAVORITE, MY_FOOD_ERR_PHOTO, MY_FOOD_PHOTO_PRIVACY_TEXT, MY_FOOD_ERR_NAME, MY_FOOD_ERR_CUSTOM_AMOUNT,
  energyShare, energyToKcal, convertEnergyValue, sumMacros, comboItemFromFood, favoriteFromFood, validateCombo,
  validateCustomFood, validateDish, validatePackaged, asFavoritePayload, asCustomFoodPayload, asDishPayload, asPackagedPayload,
  customFoodToMeal, dishToMeals, favoriteToMeal, comboLine, customLine, dishLine, favoriteLine, packagedLine, resizeComboItem, roundTo,
  type MacroTotals, type EnergyShare, type MyFoodRecord, type CustomFoodPayload, type DishIngredient, type MyMealDraft,
} from '@dbee/shared'
import {
  listRecipes, saveRecipe, deleteRecipe, listMyFoods, saveMyFood, deleteMyFood, type Recipe, type RecipeItem,
} from '../lib/api'
import { saveMealsOrKeep } from '../lib/outboxQueue'
import { searchFoods, type FoodItem } from '../lib/foods'
import { todayKey, guessMealType } from '../lib/nutrition'
import { checkStatBadges } from '../lib/badgeCheck'
import { ensurePrivacyAuthorized, isPrivacyError } from '../lib/privacy'
import './MyPageSheets.scss'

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

/** 输入框占位符颜色对齐主端 --ink-3（#757067） */
const PH_STYLE = 'color:#757067'

/** base64 头探测 MIME（与 LogSheet 同一做法） */
function detectMime(b64: string): string {
  if (b64.startsWith('/9j/')) return 'image/jpeg'
  if (b64.startsWith('iVBOR')) return 'image/png'
  if (b64.startsWith('UklG')) return 'image/webp'
  if (b64.startsWith('R0lGOD')) return 'image/gif'
  return 'image/jpeg'
}

/** 临时路径 → 压缩后的 base64 dataUrl（压缩到 600px 内，控制 dataURL 入库体积） */
async function toDataUrl(filePath: string): Promise<string> {
  let src = filePath
  try {
    const r = await Taro.compressImage({ src: filePath, quality: 75, compressedWidth: 600 })
    if (r?.tempFilePath) src = r.tempFilePath
  } catch { /* 压缩不可用则用原图 */ }
  const b64 = await new Promise<string>((resolve, reject) => {
    Taro.getFileSystemManager().readFile({
      filePath: src,
      encoding: 'base64',
      success: (res) => resolve(String(res.data ?? '')),
      fail: (err) => reject(new Error(err.errMsg || 'image read failed')),
    })
  })
  return `data:${detectMime(b64)};base64,${b64}`
}

/**
 * 能量环：小程序无内联 SVG，这里把主端 MacroRing 的三段 circle（同 r=40 /
 * stroke-width=9 / 旋转 -90° / 底色 #f4efe4）序列化为 SVG data URI 交给 Image，
 * 视觉与主端一致（规避安卓微信内核 conic-gradient 兼容风险）。
 */
function macroRingUri(share: EnergyShare): string {
  const R = 40
  const C = 2 * Math.PI * R
  const segs = [
    { pct: share.proteinPct, color: '#3f9463' },
    { pct: share.fatPct, color: '#f2a93b' },
    { pct: share.carbPct, color: '#3d7bb8' },
  ]
  let offset = 0
  let arcs = ''
  for (const s of segs) {
    if (s.pct <= 0) continue
    const len = (s.pct / 100) * C
    arcs += `<circle cx="50" cy="50" r="${R}" fill="none" stroke="${s.color}" stroke-width="9"`
      + ` stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-offset}"/>`
    offset += len
  }
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">'
    + `<g transform="rotate(-90 50 50)"><circle cx="50" cy="50" r="${R}" fill="none" stroke="#f4efe4" stroke-width="9"/>${arcs}</g>`
    + '</svg>'
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

/** 与主端 PhotoField 同构：标签 + 右侧「上传照片 / 缩略图 + 删除」 */
function PhotoField({ label, value, onPick, onClear }: { label: string; value: string; onPick: () => void; onClear: () => void }) {
  return (
    <View className='mf-field'>
      <Text className='mf-field-label'>{label}</Text>
      <View className='mf-photo-side'>
        {value ? (
          <>
            <Image className='mf-thumb' src={value} mode='aspectFill' />
            <View className='mf-link' onClick={onClear}>
              <Text className='mf-link-text'>{MY_FOOD_ACTION_REMOVE}</Text>
            </View>
          </>
        ) : (
          <View className='mf-pill' onClick={onPick}>
            <Text className='mf-pill-text'>{MY_FOOD_ACTION_PICK_PHOTO}</Text>
          </View>
        )}
      </View>
    </View>
  )
}

/** 与主端 NumField 同构：标签 + 右对齐数字输入 + 单位 */
function NumField({ label, unit, value, onChange }: { label: string; unit: string; value: string; onChange: (v: string) => void }) {
  return (
    <View className='mf-field'>
      <Text className='mf-field-label'>{label}</Text>
      <Input
        className='mf-input' type='digit' value={value} placeholder={MY_FOOD_PH_NUMBER}
        placeholderStyle={PH_STYLE}
        onInput={(e) => onChange(e.detail.value)}
      />
      <Text className='mf-unit-text'>{unit}</Text>
    </View>
  )
}

/** 与主端 EmptyBox 同构：居中标题 + 一行说明 */
function EmptyBox({ title, hint }: { title: string; hint: string }) {
  return (
    <View className='mf-empty-state'>
      <Text className='mf-empty-title'>{title}</Text>
      <Text className='mf-helper'>{hint}</Text>
    </View>
  )
}

/**
 * 「我的食物」：hub + 收藏 / 套餐 / 自定义食物 / 包装食品 / 菜肴（2026-12-16 按参考九屏重做）。
 * 与主端 src/components/MyFoodSheet.tsx 同构：文案、校验、折算全走 @dbee/shared myFoods.ts；
 * 界面结构、间距、字号逐项对齐主端（mini px = 主端 2 倍，见 MyPageSheets.scss `.mf-*`）。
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
  const [reloadKey, setReloadKey] = useState(0)
  const [anchor, setAnchor] = useState('')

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

  // 切换视图 / 出现提示 / 重试后滚回顶部（与主端 sheet-body.scrollTop=0 同构；两个顶部锚点交替触发）
  useEffect(() => {
    setAnchor((a) => (a === 'mf-top-a' ? 'mf-top-b' : 'mf-top-a'))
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
    const existing = favoriteFoods.find((x) => x.name === f.name)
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

  /* ── 图片（小程序：chooseImage + compressImage + base64） ──── */

  async function pickPhoto(): Promise<string> {
    const privacy = await ensurePrivacyAuthorized()
    if (!privacy.ok) {
      setMsg({ kind: 'err', text: MY_FOOD_PHOTO_PRIVACY_TEXT })
      return ''
    }
    try {
      const res = await Taro.chooseImage({ count: 1, sizeType: ['compressed'], sourceType: ['camera', 'album'] })
      const path = res.tempFilePaths[0]
      if (!path) return ''
      return await toDataUrl(path)
    } catch (e) {
      const text = String((e as { errMsg?: string } | null)?.errMsg || '')
      if (isPrivacyError(e)) setMsg({ kind: 'err', text: MY_FOOD_PHOTO_PRIVACY_TEXT })
      else if (!/cancel/i.test(text)) setMsg({ kind: 'err', text: MY_FOOD_ERR_PHOTO })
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

  async function scanBarcode() {
    try {
      const res = await Taro.scanCode({ scanType: ['barCode'] })
      const digits = String(res.result || '').replace(/\D/g, '').slice(0, 14)
      if (digits) setPackagedDraft((d) => ({ ...d, barcode: digits }))
    } catch { /* 用户取消扫码 */ }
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
  const customFoods = useMemo(() => foods.filter((x) => x.kind === 'custom'), [foods])
  const packagedFoods = useMemo(() => foods.filter((x) => x.kind === 'packaged'), [foods])
  const dishFoods = useMemo(() => foods.filter((x) => x.kind === 'dish'), [foods])
  const pickerResults = useMemo(() => (pickerKeyword.trim() ? searchFoods(pickerKeyword, 30) : []), [pickerKeyword])
  const favResults = useMemo(() => (favKeyword.trim() ? searchFoods(favKeyword, 12) : []), [favKeyword])
  const comboTotals = useMemo(() => sumMacros(comboDraft.items), [comboDraft.items])
  const share = useMemo(() => energyShare(comboTotals), [comboTotals])
  const ringUri = useMemo(() => macroRingUri(share), [share])
  const macroRows = [
    { name: MY_FOOD_LABEL_PROTEIN, color: '#3f9463', pct: share.proteinPct, g: comboTotals.protein },
    { name: MY_FOOD_LABEL_FAT, color: '#f2a93b', pct: share.fatPct, g: comboTotals.fat },
    { name: MY_FOOD_LABEL_CARB, color: '#3d7bb8', pct: share.carbPct, g: comboTotals.carb },
  ]
  const canSubmitCombo = !saving && !!comboDraft.name.trim() && comboDraft.items.length > 0
  const canSubmitDish = !saving && !!dishDraft.name.trim() && dishDraft.ingredients.length > 0
  const canSubmitPackaged = !saving && !!packagedDraft.name.trim() && !!packagedDraft.barcode
    && !!packagedDraft.front && !!packagedDraft.ingredients && !!packagedDraft.nutrition && !!packagedDraft.barcodePhoto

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

  return (
    <View className='mp-mask' catchMove onClick={onClose}>
      <View className='mp-sheet mf-sheet' catchMove onClick={(e) => e.stopPropagation()}>
        <View className='mp-head mf-head'>
          <Text className='mp-title'>{TITLES[view]}</Text>
          <View className='mp-close' onClick={onClose}><Text>×</Text></View>
        </View>
        <ScrollView scrollY scrollIntoView={anchor} className='mp-body mf-body'>
          <View id='mf-top-a' className='mf-top-anchor' />
          <View id='mf-top-b' className='mf-top-anchor' />

          {view !== 'hub' ? (
            <View className='mf-back' onClick={back}><Text className='mf-back-text'>‹ {MY_FOOD_ACTION_BACK}</Text></View>
          ) : null}

          {state === 'loading' ? <Text className='mf-helper'>{HEALTH_RECORD_LOADING}</Text> : null}
          {state === 'error' ? (
            <>
              <View className='mf-notice err'><Text>{MY_FOOD_ERR_LOAD}</Text></View>
              <View className='mf-cta' onClick={() => setReloadKey((k) => k + 1)}>
                <Text className='mf-cta-text'>{MY_FOOD_ACTION_RETRY}</Text>
              </View>
            </>
          ) : null}
          {msg ? (
            <View className={`mf-notice ${msg.kind === 'err' ? 'err' : 'ok'}`}><Text>{msg.text}</Text></View>
          ) : null}

          {state === 'ok' && view === 'hub' ? (
            <>
              {myFoodsFailed ? <View className='mf-notice err'><Text>{MY_FOOD_ERR_LOAD}</Text></View> : null}
              <View className='mf-card list'>
                {MY_FOOD_HUB.map((h) => (
                  <View key={h.key} className='mf-hub-row' onClick={() => openHub(h.key)}>
                    <View className='mf-hub-main'>
                      <Text className='mf-hub-title'>{h.title}</Text>
                      <Text className='mf-hub-sub'>{h.sub}</Text>
                    </View>
                    {h.action ? (
                      <View className='mf-pill' onClick={(e) => { e.stopPropagation(); openNew(h.key) }}>
                        <Text className='mf-pill-text'>{h.action}</Text>
                      </View>
                    ) : null}
                  </View>
                ))}
              </View>
            </>
          ) : null}

          {state === 'ok' && view === 'favorites' ? (
            <>
              {myFoodsFailed ? <View className='mf-notice err'><Text>{MY_FOOD_ERR_LOAD}</Text></View> : null}
              <Input
                className='mf-search' value={favKeyword} placeholder={MY_FOOD_PH_SEARCH_FAVORITE}
                placeholderStyle={PH_STYLE}
                onInput={(e) => setFavKeyword(e.detail.value)}
              />
              {favResults.length > 0 ? (
                <View className='mf-card tight'>
                  {favResults.map((f) => {
                    const on = favoriteFoods.some((x) => x.name === f.name)
                    return (
                      <View key={f.name} className='mf-food-row'>
                        <View className='mf-food-main'>
                          <Text className='mf-food-name'>{f.name}</Text>
                          <Text className='mf-food-sub'>{favoriteLine(favoriteFromFood(f))}</Text>
                        </View>
                        <View className='mf-link' onClick={() => void toggleFavorite(f)}>
                          <Text className='mf-link-text'>{on ? MY_FOOD_ACTION_UNFAVORITE : MY_FOOD_ACTION_FAVORITE}</Text>
                        </View>
                      </View>
                    )
                  })}
                </View>
              ) : null}
              {favoriteFoods.length === 0 ? (
                <EmptyBox title={MY_FOOD_FAVORITE_EMPTY} hint={MY_FOOD_FAVORITE_EMPTY_HINT} />
              ) : (
                <View className='mf-card list'>
                  {favoriteFoods.map((row) => (
                    <View className='mf-item' key={row.id ?? row.name}>
                      <View className='mf-item-main'>
                        <Text className='mf-item-name'>{row.name}</Text>
                        <Text className='mf-item-sub'>{favoriteLine(asFavoritePayload(row.payload))}</Text>
                      </View>
                      <View className='mf-link' onClick={() => { if (busyId !== row.id) void logMyFood(row) }}>
                        <Text className='mf-link-text'>{busyId === row.id ? MY_FOOD_ACTION_LOGGING : MY_FOOD_ACTION_LOG}</Text>
                      </View>
                      <View className='mf-link' onClick={() => void removeFavoriteRow(row)}>
                        <Text className='mf-link-text'>{MY_FOOD_ACTION_UNFAVORITE}</Text>
                      </View>
                    </View>
                  ))}
                </View>
              )}
            </>
          ) : null}

          {state === 'ok' && view === 'combos' ? (
            <>
              {combos.length > 0 ? (
                <View className='mf-top-actions'>
                  <View className='mf-link' onClick={() => { setEditMode(!editMode); setPendingDelete(null) }}>
                    <Text className='mf-link-text'>{editMode ? MY_FOOD_ACTION_DONE : MY_FOOD_ACTION_EDIT}</Text>
                  </View>
                </View>
              ) : null}
              {combos.length === 0 ? (
                <EmptyBox title={MY_FOOD_EMPTY_GENERIC} hint={MY_FOOD_COMBO_EMPTY_HINT} />
              ) : (
                <View className='mf-card list'>
                  {combos.map((r) => (
                    <View className='mf-item' key={r.id ?? r.name}>
                      {r.cover ? <Image className='mf-thumb' src={r.cover} mode='aspectFill' /> : null}
                      <View className='mf-item-main'>
                        <Text className='mf-item-name'>{r.name}</Text>
                        <Text className='mf-item-sub'>
                          {comboLine(r.items.length, r.items.reduce((s, it) => s + (Number(it.calories) || 0), 0))}
                        </Text>
                      </View>
                      {editMode ? (
                        <View className='mf-link' onClick={() => void handleDelete(r)}>
                          <Text className={pendingDelete === r.id ? 'mf-link-text danger' : 'mf-link-text'}>
                            {pendingDelete === r.id ? MY_FOOD_ACTION_DELETE_CONFIRM : MY_FOOD_ACTION_DELETE}
                          </Text>
                        </View>
                      ) : (
                        <View className='mf-link' onClick={() => { if (busyId !== r.id) void logMeal(r) }}>
                          <Text className='mf-link-text'>{busyId === r.id ? MY_FOOD_ACTION_LOGGING : MY_FOOD_ACTION_LOG}</Text>
                        </View>
                      )}
                    </View>
                  ))}
                </View>
              )}
              <View className='mf-cta mt8' onClick={openComboForm}>
                <Text className='mf-cta-text'>{MY_FOOD_ACTION_NEW_COMBO}</Text>
              </View>
            </>
          ) : null}

          {state === 'ok' && view === 'comboForm' ? (
            <>
              <View className={`mf-cover ${comboDraft.cover ? 'has-img' : ''}`} onClick={() => void pickComboCover()}>
                {comboDraft.cover
                  ? <Image className='mf-cover-img' src={comboDraft.cover} mode='aspectFill' />
                  : <Text className='mf-cover-text'>{MY_FOOD_LABEL_COVER}</Text>}
              </View>
              {comboDraft.cover ? (
                <View className='mf-cover-actions'>
                  <Text className='mf-link-text' onClick={() => void pickComboCover()}>{MY_FOOD_LABEL_COVER_CHANGE}</Text>
                  <Text className='mf-link-text danger' onClick={() => setComboDraft((d) => ({ ...d, cover: '' }))}>{MY_FOOD_ACTION_REMOVE}</Text>
                </View>
              ) : null}
              <View className='mf-card list mt24'>
                <View className='mf-field'>
                  <Text className='mf-field-label'>{MY_FOOD_LABEL_NAME}<Text className='mf-req'>*</Text></Text>
                  <Input
                    className='mf-input' value={comboDraft.name} maxlength={40} placeholder={MY_FOOD_PH_NAME}
                    placeholderStyle={PH_STYLE}
                    onInput={(e) => setComboDraft((d) => ({ ...d, name: e.detail.value }))}
                  />
                </View>
              </View>
              <View className='mf-card mt24'>
                <View className='mf-summary'>
                  <View className='mf-ring'>
                    <Image className='mf-ring-img' src={ringUri} mode='aspectFit' />
                    <View className='mf-ring-center'>
                      <Text className='mf-ring-kcal'>{roundTo(comboTotals.kcal, 0)}</Text>
                      <Text className='mf-ring-unit'>{MY_FOOD_UNIT_KCAL_TEXT}</Text>
                    </View>
                  </View>
                  <View className='mf-macros'>
                    {macroRows.map((r) => (
                      <View className='mf-macro' key={r.name}>
                        <View className='mf-dot' style={{ background: r.color }} />
                        <Text className='mf-macro-name'>{r.name}</Text>
                        <Text className='mf-macro-pct'>{r.pct}%</Text>
                        <Text className='mf-macro-g'>{roundTo(r.g, 1)} {MY_FOOD_UNIT_G}</Text>
                      </View>
                    ))}
                  </View>
                </View>
              </View>

              <View className='mf-section-head'>
                <Text className='mf-section-head-label'>{MY_FOOD_LABEL_COMBO_ITEMS}<Text className='mf-req'>*</Text></Text>
                <View className='mf-pill' onClick={() => openPicker('combo')}>
                  <Text className='mf-pill-text'>{MY_FOOD_ACTION_ADD_ITEM}</Text>
                </View>
              </View>
              {comboDraft.items.length === 0 ? (
                <Text className='mf-helper'>{MY_FOOD_NO_ITEMS_YET}</Text>
              ) : (
                <View className='mf-card tight'>
                  {comboDraft.items.map((it, idx) => (
                    <View className='mf-item' key={`${it.food_name}-${it.grams}-${idx}`}>
                      <View className='mf-item-main'>
                        <Text className='mf-item-name'>{it.food_name}</Text>
                        <Text className='mf-item-sub'>{it.calories} {MY_FOOD_UNIT_KCAL_TEXT}</Text>
                      </View>
                      <Input
                        className='mf-grams' type='digit' defaultValue={String(it.grams)}
                        onBlur={(e) => commitComboGrams(idx, Number(e.detail.value))}
                      />
                      <Text className='mf-unit-text'>{MY_FOOD_LABEL_GRAMS}</Text>
                      <View className='mf-link' onClick={() => setComboDraft((d) => ({ ...d, items: d.items.filter((_, i) => i !== idx) }))}>
                        <Text className='mf-link-text'>{MY_FOOD_ACTION_REMOVE}</Text>
                      </View>
                    </View>
                  ))}
                </View>
              )}

              <View className='mf-card mt24'>
                <Text className='mf-field-block-label'>{MY_FOOD_LABEL_COMBO_NOTE}</Text>
                <Textarea
                  className='mf-textarea' value={comboDraft.note} maxlength={200} placeholder={MY_FOOD_PH_COMBO_NOTE}
                  placeholderStyle={PH_STYLE}
                  onInput={(e) => setComboDraft((d) => ({ ...d, note: e.detail.value }))}
                />
              </View>
              <View
                className={canSubmitCombo ? 'mf-cta mt8' : 'mf-cta mt8 disabled'}
                onClick={() => { if (canSubmitCombo) void submitCombo() }}
              >
                <Text className='mf-cta-text'>{saving ? MY_FOOD_ACTION_SAVING : MY_FOOD_ACTION_SAVE}</Text>
              </View>
            </>
          ) : null}

          {state === 'ok' && view === 'customs' ? (
            <>
              {myFoodsFailed ? <View className='mf-notice err'><Text>{MY_FOOD_ERR_LOAD}</Text></View> : null}
              {customFoods.length > 0 ? (
                <View className='mf-top-actions'>
                  <View className='mf-link' onClick={() => { setEditMode(!editMode); setPendingDelete(null) }}>
                    <Text className='mf-link-text'>{editMode ? MY_FOOD_ACTION_DONE : MY_FOOD_ACTION_EDIT}</Text>
                  </View>
                </View>
              ) : null}
              {customFoods.length === 0 ? (
                <EmptyBox title={MY_FOOD_EMPTY_GENERIC} hint={MY_FOOD_CUSTOM_EMPTY_HINT} />
              ) : (
                <View className='mf-card list'>
                  {customFoods.map((row) => {
                    const p = asCustomFoodPayload(row.payload)
                    return (
                      <View className='mf-item' key={row.id ?? row.name}>
                        {p.photo ? <Image className='mf-thumb' src={p.photo} mode='aspectFill' /> : null}
                        <View className='mf-item-main'>
                          <Text className='mf-item-name'>{row.name}</Text>
                          <Text className='mf-item-sub'>{customLine(p)}</Text>
                        </View>
                        {editMode ? (
                          <View className='mf-link' onClick={() => { if (row.id != null) void handleDeleteMyFood(row.id) }}>
                            <Text className={pendingDelete === row.id ? 'mf-link-text danger' : 'mf-link-text'}>
                              {pendingDelete === row.id ? MY_FOOD_ACTION_DELETE_CONFIRM : MY_FOOD_ACTION_DELETE}
                            </Text>
                          </View>
                        ) : (
                          <View className='mf-link' onClick={() => { if (busyId !== row.id) void logMyFood(row) }}>
                            <Text className='mf-link-text'>{busyId === row.id ? MY_FOOD_ACTION_LOGGING : MY_FOOD_ACTION_LOG}</Text>
                          </View>
                        )}
                      </View>
                    )
                  })}
                </View>
              )}
              <View className='mf-cta mt8' onClick={openCustomForm}>
                <Text className='mf-cta-text'>{MY_FOOD_ACTION_NEW_CUSTOM}</Text>
              </View>
            </>
          ) : null}

          {state === 'ok' && view === 'customForm' ? (
            <>
              <Text className='mf-section-label'>{MY_FOOD_SECTION_BASIC}</Text>
              <View className='mf-card list'>
                <View className='mf-field'>
                  <Text className='mf-field-label'>{MY_FOOD_LABEL_FOOD_NAME}<Text className='mf-req'>*</Text></Text>
                  <Input
                    className='mf-input' value={customDraft.name} maxlength={30} placeholder={MY_FOOD_PH_FOOD_NAME}
                    placeholderStyle={PH_STYLE}
                    onInput={(e) => setCustomDraft((d) => ({ ...d, name: e.detail.value }))}
                  />
                </View>
                <View className='mf-field'>
                  <Text className='mf-field-label'>{MY_FOOD_LABEL_AMOUNT}</Text>
                  <Input
                    className='mf-input' type='digit' value={customDraft.amount}
                    onInput={(e) => setCustomDraft((d) => ({ ...d, amount: e.detail.value }))}
                  />
                </View>
                <View className='mf-field'>
                  <Text className='mf-field-label'>{MY_FOOD_LABEL_UNIT}</Text>
                  <Input
                    className='mf-input' value={customDraft.unit} maxlength={10} placeholder={MY_FOOD_PH_UNIT}
                    placeholderStyle={PH_STYLE}
                    onInput={(e) => setCustomDraft((d) => ({ ...d, unit: e.detail.value }))}
                  />
                </View>
                <View className='mf-field'>
                  <Text className='mf-field-label'>{MY_FOOD_LABEL_KCAL}<Text className='mf-req'>*</Text></Text>
                  <Input
                    className='mf-input' type='digit' value={customDraft.energy} placeholder={MY_FOOD_PH_NUMBER}
                    placeholderStyle={PH_STYLE}
                    onInput={(e) => setCustomDraft((d) => ({ ...d, energy: e.detail.value }))}
                  />
                  <View className='mf-seg'>
                    <View className={customDraft.energyUnit === 'kcal' ? 'mf-seg-btn on' : 'mf-seg-btn'} onClick={() => switchEnergyUnit('kcal')}>
                      <Text className='mf-seg-text'>{MY_FOOD_UNIT_KCAL_TEXT}</Text>
                    </View>
                    <View className={customDraft.energyUnit === 'kj' ? 'mf-seg-btn on' : 'mf-seg-btn'} onClick={() => switchEnergyUnit('kj')}>
                      <Text className='mf-seg-text'>{MY_FOOD_UNIT_KJ_TEXT}</Text>
                    </View>
                  </View>
                </View>
              </View>
              <Text className='mf-section-label'>{MY_FOOD_SECTION_OPTIONAL}</Text>
              <View className='mf-card list'>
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
              </View>
              <Text className='mf-helper'>{MY_FOOD_CUSTOM_IMMUTABLE_HINT}</Text>
              <View
                className={saving ? 'mf-cta mt8 disabled' : 'mf-cta mt8'}
                onClick={() => { if (!saving) void submitCustom() }}
              >
                <Text className='mf-cta-text'>{saving ? MY_FOOD_ACTION_SAVING : MY_FOOD_ACTION_SAVE}</Text>
              </View>
            </>
          ) : null}

          {state === 'ok' && view === 'packaged' ? (
            <>
              {myFoodsFailed ? <View className='mf-notice err'><Text>{MY_FOOD_ERR_LOAD}</Text></View> : null}
              {packagedFoods.length > 0 ? (
                <View className='mf-top-actions'>
                  <View className='mf-link' onClick={() => { setEditMode(!editMode); setPendingDelete(null) }}>
                    <Text className='mf-link-text'>{editMode ? MY_FOOD_ACTION_DONE : MY_FOOD_ACTION_EDIT}</Text>
                  </View>
                </View>
              ) : null}
              {packagedFoods.length === 0 ? (
                <EmptyBox title={MY_FOOD_EMPTY_GENERIC} hint={MY_FOOD_PACKAGED_EMPTY_HINT} />
              ) : (
                <View className='mf-card list'>
                  {packagedFoods.map((row) => {
                    const p = asPackagedPayload(row.payload)
                    return (
                      <View className='mf-item' key={row.id ?? row.name}>
                        {p.front ? <Image className='mf-thumb' src={p.front} mode='aspectFill' /> : null}
                        <View className='mf-item-main'>
                          <Text className='mf-item-name'>{row.name}</Text>
                          <Text className='mf-item-sub'>{packagedLine(p.barcode)}</Text>
                        </View>
                        {editMode ? (
                          <View className='mf-link' onClick={() => { if (row.id != null) void handleDeleteMyFood(row.id) }}>
                            <Text className={pendingDelete === row.id ? 'mf-link-text danger' : 'mf-link-text'}>
                              {pendingDelete === row.id ? MY_FOOD_ACTION_DELETE_CONFIRM : MY_FOOD_ACTION_DELETE}
                            </Text>
                          </View>
                        ) : null}
                      </View>
                    )
                  })}
                </View>
              )}
              <View className='mf-cta mt8' onClick={openPackagedForm}>
                <Text className='mf-cta-text'>{MY_FOOD_ACTION_NEW_PACKAGED}</Text>
              </View>
            </>
          ) : null}

          {state === 'ok' && view === 'packagedForm' ? (
            <>
              <View className='mf-notice info'><Text>{MY_FOOD_PACKAGED_BANNER}</Text></View>
              <View className='mf-card list'>
                <View className='mf-field'>
                  <Text className='mf-field-label'>{MY_FOOD_LABEL_BARCODE}<Text className='mf-req'>*</Text></Text>
                  <Input
                    className='mf-input' type='number' value={packagedDraft.barcode} maxlength={14} placeholder={MY_FOOD_PH_BARCODE}
                    placeholderStyle={PH_STYLE}
                    onInput={(e) => setPackagedDraft((d) => ({ ...d, barcode: e.detail.value.replace(/\D/g, '').slice(0, 14) }))}
                  />
                  <View className='mf-pill' onClick={() => void scanBarcode()}>
                    <Text className='mf-pill-text'>{MY_FOOD_ACTION_SCAN}</Text>
                  </View>
                </View>
                <View className='mf-field'>
                  <Text className='mf-field-label'>{MY_FOOD_LABEL_FOOD_NAME}<Text className='mf-req'>*</Text></Text>
                  <Input
                    className='mf-input' value={packagedDraft.name} maxlength={40}
                    onInput={(e) => setPackagedDraft((d) => ({ ...d, name: e.detail.value }))}
                  />
                </View>
                <PhotoField
                  label={MY_FOOD_LABEL_PACK_FRONT} value={packagedDraft.front}
                  onPick={() => void pickPackagedPhoto('front')}
                  onClear={() => setPackagedDraft((d) => ({ ...d, front: '' }))}
                />
                <PhotoField
                  label={MY_FOOD_LABEL_PACK_INGREDIENTS} value={packagedDraft.ingredients}
                  onPick={() => void pickPackagedPhoto('ingredients')}
                  onClear={() => setPackagedDraft((d) => ({ ...d, ingredients: '' }))}
                />
                <PhotoField
                  label={MY_FOOD_LABEL_PACK_NUTRITION} value={packagedDraft.nutrition}
                  onPick={() => void pickPackagedPhoto('nutrition')}
                  onClear={() => setPackagedDraft((d) => ({ ...d, nutrition: '' }))}
                />
                <PhotoField
                  label={MY_FOOD_LABEL_PACK_BARCODE} value={packagedDraft.barcodePhoto}
                  onPick={() => void pickPackagedPhoto('barcodePhoto')}
                  onClear={() => setPackagedDraft((d) => ({ ...d, barcodePhoto: '' }))}
                />
              </View>
              <View className='mf-example-row'>
                <Text className='mf-example-hint'>{MY_FOOD_PACKAGED_PHOTO_HINT}</Text>
                <Text className='mf-example-link' onClick={() => setShowExamples(!showExamples)}>
                  {showExamples ? MY_FOOD_PACKAGED_EXAMPLE_HIDE : MY_FOOD_PACKAGED_EXAMPLE_LINK}
                </Text>
              </View>
              {showExamples ? (
                <View className='mf-notice info mt16'>
                  {MY_FOOD_PACKAGED_EXAMPLES.map((line) => <Text key={line} className='mf-example-line'>{line}</Text>)}
                </View>
              ) : null}
              <View
                className={canSubmitPackaged ? 'mf-cta mt12' : 'mf-cta mt12 disabled'}
                onClick={() => { if (canSubmitPackaged) void submitPackaged() }}
              >
                <Text className='mf-cta-text'>{saving ? MY_FOOD_ACTION_SAVING : MY_FOOD_ACTION_DONE}</Text>
              </View>
            </>
          ) : null}

          {state === 'ok' && view === 'dishes' ? (
            <>
              {myFoodsFailed ? <View className='mf-notice err'><Text>{MY_FOOD_ERR_LOAD}</Text></View> : null}
              {dishFoods.length > 0 ? (
                <View className='mf-top-actions'>
                  <View className='mf-link' onClick={() => { setEditMode(!editMode); setPendingDelete(null) }}>
                    <Text className='mf-link-text'>{editMode ? MY_FOOD_ACTION_DONE : MY_FOOD_ACTION_EDIT}</Text>
                  </View>
                </View>
              ) : null}
              {dishFoods.length === 0 ? (
                <View className='mf-empty-state'>
                  <Text className='mf-empty-title'>{MY_FOOD_DISH_EMPTY}</Text>
                </View>
              ) : (
                <View className='mf-card list'>
                  {dishFoods.map((row) => {
                    const p = asDishPayload(row.payload)
                    const t = sumMacros(p.ingredients)
                    return (
                      <View className='mf-item' key={row.id ?? row.name}>
                        {p.photo ? <Image className='mf-thumb' src={p.photo} mode='aspectFill' /> : null}
                        <View className='mf-item-main'>
                          <Text className='mf-item-name'>{row.name}</Text>
                          <Text className='mf-item-sub'>{dishLine(p.ingredients.length, t.kcal)}</Text>
                        </View>
                        {editMode ? (
                          <View className='mf-link' onClick={() => { if (row.id != null) void handleDeleteMyFood(row.id) }}>
                            <Text className={pendingDelete === row.id ? 'mf-link-text danger' : 'mf-link-text'}>
                              {pendingDelete === row.id ? MY_FOOD_ACTION_DELETE_CONFIRM : MY_FOOD_ACTION_DELETE}
                            </Text>
                          </View>
                        ) : (
                          <View className='mf-link' onClick={() => { if (busyId !== row.id) void logMyFood(row) }}>
                            <Text className='mf-link-text'>{busyId === row.id ? MY_FOOD_ACTION_LOGGING : MY_FOOD_ACTION_LOG}</Text>
                          </View>
                        )}
                      </View>
                    )
                  })}
                </View>
              )}
              <View className='mf-cta mt8' onClick={openDishForm}>
                <Text className='mf-cta-text'>{MY_FOOD_ACTION_NEW_DISH}</Text>
              </View>
            </>
          ) : null}

          {state === 'ok' && view === 'dishForm' ? (
            <>
              <View className='mf-card list'>
                <View className='mf-field'>
                  <Text className='mf-field-label'>{MY_FOOD_LABEL_DISH_NAME}<Text className='mf-req'>*</Text></Text>
                  <Input
                    className='mf-input' value={dishDraft.name} maxlength={40} placeholder={MY_FOOD_PH_DISH_NAME}
                    placeholderStyle={PH_STYLE}
                    onInput={(e) => setDishDraft((d) => ({ ...d, name: e.detail.value }))}
                  />
                </View>
                <PhotoField
                  label={MY_FOOD_LABEL_DISH_PHOTO} value={dishDraft.photo}
                  onPick={() => void pickDishPhoto()}
                  onClear={() => setDishDraft((d) => ({ ...d, photo: '' }))}
                />
                <View className='mf-field-block'>
                  <Text className='mf-field-block-label'>{MY_FOOD_LABEL_DISH_STEPS}</Text>
                  <Textarea
                    className='mf-textarea' value={dishDraft.steps} maxlength={500} placeholder={MY_FOOD_PH_DISH_STEPS}
                    placeholderStyle={PH_STYLE}
                    onInput={(e) => setDishDraft((d) => ({ ...d, steps: e.detail.value }))}
                  />
                </View>
              </View>
              <View className='mf-section-head'>
                <Text className='mf-section-head-label'>{MY_FOOD_LABEL_DISH_ITEMS}<Text className='mf-req'>*</Text></Text>
                <View className='mf-pill' onClick={() => openPicker('dish')}>
                  <Text className='mf-pill-text'>{MY_FOOD_ACTION_ADD_ITEM}</Text>
                </View>
              </View>
              {dishDraft.ingredients.length === 0 ? (
                <Text className='mf-helper'>{MY_FOOD_NO_ITEMS_YET}</Text>
              ) : (
                <View className='mf-card tight'>
                  {dishDraft.ingredients.map((it, idx) => (
                    <View className='mf-item' key={`${it.food_name}-${it.grams}-${idx}`}>
                      <View className='mf-item-main'>
                        <Text className='mf-item-name'>{it.food_name}</Text>
                        <Text className='mf-item-sub'>{it.calories} {MY_FOOD_UNIT_KCAL_TEXT}</Text>
                      </View>
                      <Input
                        className='mf-grams' type='digit' defaultValue={String(it.grams)}
                        onBlur={(e) => commitDishGrams(idx, Number(e.detail.value))}
                      />
                      <Text className='mf-unit-text'>{MY_FOOD_LABEL_GRAMS}</Text>
                      <View className='mf-link' onClick={() => setDishDraft((d) => ({ ...d, ingredients: d.ingredients.filter((_, i) => i !== idx) }))}>
                        <Text className='mf-link-text'>{MY_FOOD_ACTION_REMOVE}</Text>
                      </View>
                    </View>
                  ))}
                </View>
              )}
              <View
                className={canSubmitDish ? 'mf-cta mt12' : 'mf-cta mt12 disabled'}
                onClick={() => { if (canSubmitDish) void submitDish() }}
              >
                <Text className='mf-cta-text'>{saving ? MY_FOOD_ACTION_SAVING : MY_FOOD_ACTION_SAVE}</Text>
              </View>
            </>
          ) : null}

          {state === 'ok' && view === 'picker' ? (
            <>
              <Input
                className='mf-search' value={pickerKeyword} placeholder={MY_FOOD_PH_SEARCH_PICKER}
                placeholderStyle={PH_STYLE}
                onInput={(e) => setPickerKeyword(e.detail.value)}
              />
              <Text className='mf-helper mb20'>{MY_FOOD_PICKER_HINT}</Text>
              <View className='mf-card tight'>
                {pickerResults.length === 0 ? (
                  <View className='mf-empty-state'>
                    <Text>{MY_FOOD_PICKER_EMPTY}</Text>
                  </View>
                ) : null}
                {pickerResults.map((f) => (
                  <View key={f.name} className='mf-food-row'>
                    <View className='mf-food-main'>
                      <Text className='mf-food-name'>{f.name}</Text>
                      <Text className='mf-food-sub'>{f.kcal} {MY_FOOD_UNIT_KCAL_TEXT} / 100g · {MY_FOOD_LABEL_PROTEIN} {f.protein}g · {f.portionLabel}</Text>
                    </View>
                    <View className='mf-link' onClick={() => addPickerFood(f)}>
                      <Text className='mf-link-text'>{MY_FOOD_ACTION_ADD}</Text>
                    </View>
                  </View>
                ))}
              </View>
              <Text className='mf-helper count'>
                {MY_FOOD_PICKER_SELECTED(pickerFor === 'combo' ? comboDraft.items.length : dishDraft.ingredients.length)}
              </Text>
              <View className='mf-cta' onClick={back}><Text className='mf-cta-text'>{MY_FOOD_ACTION_DONE}</Text></View>
            </>
          ) : null}
        </ScrollView>
      </View>
    </View>
  )
}
