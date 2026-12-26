/**
 * 「我的食物」共享文案与纯逻辑（2026-12-16）。
 *
 * 覆盖参考九屏：hub（收藏 / 套餐 / 自定义食物 / 包装食品 / 菜肴）+ 各列表与表单。
 * 设计约束（同 myPage.ts）：只放无环境依赖的纯逻辑；文案单一真源，两端组件只引用常量。
 * 数值口径：roundTo 来自 numfmt（克类 2 位、kcal 与钠取整），不自写 toFixed / Math.round(n*f)/f。
 *
 * 数据落点：套餐 = recipes（新增 note/cover/is_public）；其余四类 = my_foods(kind, payload jsonb)。
 * 迁移见 db/migrations/0075-my-foods.sql。
 */
import { roundTo } from './numfmt'

/* ── 类型 ─────────────────────────────────────────────────────── */

export type MyFoodKind = 'favorite' | 'custom' | 'packaged' | 'dish'

export interface MyFoodRecord {
  id?: number
  kind: MyFoodKind
  name: string
  payload: Record<string, unknown>
  created_at?: string
  updated_at?: string
}

/** 收藏：内置食物库条目的每 100g 快照 */
export interface FavoritePayload {
  category: string
  kcal: number
  protein: number
  carb: number
  fat: number
  portionG: number
  portionLabel: string
  sodium: number | null
  fiber: number | null
}

/** 自定义食物：一份 = amount × unit，营养为该份的绝对值 */
export interface CustomFoodPayload {
  amount: number
  unit: string
  kcal: number
  protein_g: number
  fat_g: number
  carb_g: number
  fiber_g: number | null
  sodium_mg: number | null
  photo: string
}

export interface DishIngredient {
  food_name: string
  grams: number
  calories: number
  protein_g: number
  carb_g: number
  fat_g: number
}

/** 菜肴：做法 + 若干食材（克数已换算为实际摄入量） */
export interface DishPayload {
  photo: string
  steps: string
  ingredients: DishIngredient[]
}

/** 上传的包装食品：条形码 + 四张包装照片（压缩 dataURL，V1 仅本人可见） */
export interface PackagedPayload {
  barcode: string
  front: string
  ingredients: string
  nutrition: string
  barcodePhoto: string
}

/** 落 meal_entries 的最小草稿（不含 log_date / meal_type / source，由页面补） */
export interface MyMealDraft {
  food_name: string
  quantity_text: string
  grams: number
  calories: number
  protein_g: number
  carb_g: number
  fat_g: number
  sodium_mg: number | null
  fiber_g: number | null
}

/** 内置食物库（每 100g）入参的最小形状：主端/mini 的 FoodItem 都满足 */
export interface FoodPer100 {
  name: string
  category?: string
  kcal: number
  protein: number
  carb: number
  fat: number
  portionG?: number
  portionLabel?: string
  sodium?: number
  fiber?: number
}

/* ── hub 五行 ─────────────────────────────────────────────────── */

export const MY_FOOD_HUB_COMBO_TITLE = '我的套餐'
export const MY_FOOD_HUB_COMBO_SUB = '常吃的食物组合，可记录也可分享'
export const MY_FOOD_HUB_FAVORITE_TITLE = '我收藏的食物'
export const MY_FOOD_HUB_FAVORITE_SUB = '常吃的食物收藏起来，便于记录'
export const MY_FOOD_HUB_CUSTOM_TITLE = '自定义食物'
export const MY_FOOD_HUB_CUSTOM_SUB = '记不清算不清，那就模糊记录吧'
export const MY_FOOD_HUB_PACKAGED_TITLE = '我上传的包装食品'
export const MY_FOOD_HUB_PACKAGED_SUB = '谢谢你帮助完善食物数据库'
export const MY_FOOD_HUB_DISH_TITLE = '我的菜肴'
export const MY_FOOD_HUB_DISH_SUB = '我怎么烧菜我做主'

export interface MyFoodHubItem {
  key: 'favorite' | 'combo' | 'custom' | 'packaged' | 'dish'
  title: string
  sub: string
  action: string
}

/** hub 五行顺序与参考图一致；action 为空串表示无右侧胶囊 */
export const MY_FOOD_HUB: MyFoodHubItem[] = [
  { key: 'favorite', title: MY_FOOD_HUB_FAVORITE_TITLE, sub: MY_FOOD_HUB_FAVORITE_SUB, action: '' },
  { key: 'combo', title: MY_FOOD_HUB_COMBO_TITLE, sub: MY_FOOD_HUB_COMBO_SUB, action: '' },
  { key: 'custom', title: MY_FOOD_HUB_CUSTOM_TITLE, sub: MY_FOOD_HUB_CUSTOM_SUB, action: '添加' },
  { key: 'packaged', title: MY_FOOD_HUB_PACKAGED_TITLE, sub: MY_FOOD_HUB_PACKAGED_SUB, action: '上传' },
  { key: 'dish', title: MY_FOOD_HUB_DISH_TITLE, sub: MY_FOOD_HUB_DISH_SUB, action: '添加' },
]

/* ── 子页标题 / 通用操作 ───────────────────────────────────────── */

export const MY_FOOD_COMBO_FORM_TITLE = '创建套餐'
export const MY_FOOD_CUSTOM_FORM_TITLE = '添加自定义食物'
export const MY_FOOD_PACKAGED_FORM_TITLE = '上传食物'
export const MY_FOOD_DISH_FORM_TITLE = '上传我的菜肴'
export const MY_FOOD_PICKER_TITLE = '添加食材'

export const MY_FOOD_ACTION_EDIT = '编辑'
export const MY_FOOD_ACTION_DONE = '完成'
export const MY_FOOD_ACTION_BACK = '返回我的食物'
export const MY_FOOD_ACTION_SAVE = '保存'
export const MY_FOOD_ACTION_SAVING = '保存中…'
export const MY_FOOD_ACTION_REMOVE = '移除'
export const MY_FOOD_ACTION_ADD_ITEM = '+ 添加食材'
export const MY_FOOD_ACTION_FAVORITE = '收藏'
export const MY_FOOD_ACTION_UNFAVORITE = '取消'
export const MY_FOOD_ACTION_SCAN = '扫一扫'
export const MY_FOOD_ACTION_ADD = '添加'
export const MY_FOOD_ACTION_NEW_COMBO = '新增套餐'
export const MY_FOOD_ACTION_NEW_CUSTOM = '自定义食物'
export const MY_FOOD_ACTION_NEW_PACKAGED = '上传包装食品'
export const MY_FOOD_ACTION_NEW_DISH = '新增菜肴'
export const MY_FOOD_ACTION_PICK_PHOTO = '上传照片'
export const MY_FOOD_ACTION_CLOSE_SCAN = '关闭扫码'
export const MY_FOOD_ACTION_RETRY = '重试'
export const MY_FOOD_ADDED_ITEM = (name: string): string => `已添加「${name}」`
export const MY_FOOD_PICKER_SELECTED = (n: number): string => `已选 ${n} 项`

/* ── 空态 ─────────────────────────────────────────────────────── */

export const MY_FOOD_EMPTY_GENERIC = '哎呦，这里是空哒！'
export const MY_FOOD_COMBO_EMPTY_HINT = '把常吃的一餐存成套餐，下次在食物库一键记入'
export const MY_FOOD_CUSTOM_EMPTY_HINT = '记不清算不清的食物，自定义一份以后直接用'
export const MY_FOOD_PACKAGED_EMPTY_HINT = '把常吃包装食品的条形码与包装信息存下来'
export const MY_FOOD_DISH_EMPTY = '您可以将经常吃的食物组合在一起便于记录，也可以自定义喜欢的菜肴添加到饮食记录里哦～'
export const MY_FOOD_FAVORITE_EMPTY = '还没有收藏的食物'
export const MY_FOOD_FAVORITE_EMPTY_HINT = '在下面搜一个常吃的食物，点「收藏」'
export const MY_FOOD_PICKER_EMPTY = '没有找到这个食物，换个关键词试试'
export const MY_FOOD_PICKER_HINT = '点「添加」按默认份量加入，可在表单里改克数'

/* ── 表单文案 ─────────────────────────────────────────────────── */

export const MY_FOOD_LABEL_COVER = '添加图片（选填）'
export const MY_FOOD_LABEL_COVER_CHANGE = '更换图片'
export const MY_FOOD_LABEL_NAME = '套餐名称'
export const MY_FOOD_PH_NAME = '输入套餐名称'
export const MY_FOOD_LABEL_PUBLIC = '是否公开'
export const MY_FOOD_PUBLIC_HINT = '仅自己可见，不会展示给其他人'
export const MY_FOOD_LABEL_COMBO_ITEMS = '套餐食物'
export const MY_FOOD_LABEL_COMBO_NOTE = '套餐说明'
export const MY_FOOD_PH_COMBO_NOTE = '介绍一下制作方法或小贴士吧…'
export const MY_FOOD_SECTION_BASIC = '基本信息'
export const MY_FOOD_SECTION_OPTIONAL = '选填信息'
export const MY_FOOD_LABEL_FOOD_NAME = '食物名称'
export const MY_FOOD_PH_FOOD_NAME = '如：水果沙拉'
export const MY_FOOD_LABEL_AMOUNT = '数量'
export const MY_FOOD_LABEL_UNIT = '单位'
export const MY_FOOD_PH_UNIT = '如：盘、碟、克'
export const MY_FOOD_DEFAULT_UNIT = '份'
export const MY_FOOD_LABEL_KCAL = '热量'
export const MY_FOOD_UNIT_KCAL_TEXT = '千卡'
export const MY_FOOD_UNIT_KJ_TEXT = '千焦'
export const MY_FOOD_LABEL_PROTEIN = '蛋白质'
export const MY_FOOD_LABEL_FAT = '脂肪'
export const MY_FOOD_LABEL_CARB = '碳水化合物'
export const MY_FOOD_LABEL_FIBER = '膳食纤维'
export const MY_FOOD_LABEL_SODIUM = '钠'
export const MY_FOOD_LABEL_CUSTOM_PHOTO = '照片（可选）'
export const MY_FOOD_PH_NUMBER = '请输入数值'
export const MY_FOOD_UNIT_G = '克'
export const MY_FOOD_UNIT_MG = '毫克'
export const MY_FOOD_CUSTOM_IMMUTABLE_HINT = '为了避免饮食数据混乱，自定义食物创建后不可以修改。'
export const MY_FOOD_LABEL_BARCODE = '条形码'
export const MY_FOOD_PH_BARCODE = '先扫描或输入包装上的条形码'
export const MY_FOOD_LABEL_PACK_FRONT = '包装正面'
export const MY_FOOD_LABEL_PACK_INGREDIENTS = '配料表'
export const MY_FOOD_LABEL_PACK_NUTRITION = '营养成分表'
export const MY_FOOD_LABEL_PACK_BARCODE = '条形码照片'
export const MY_FOOD_PACKAGED_BANNER = '上传你手中的包装食物，记下条形码与包装信息（当前仅自己可见）'
export const MY_FOOD_PACKAGED_PHOTO_HINT = '请上传包装上对应位置的图片，'
export const MY_FOOD_PACKAGED_EXAMPLE_LINK = '查看图片示例>>'
export const MY_FOOD_PACKAGED_EXAMPLE_HIDE = '收起图片示例'
export const MY_FOOD_PACKAGED_EXAMPLES: string[] = [
  '包装正面：能看清产品名称与品牌的一面',
  '配料表：包装上的配料清单',
  '营养成分表：每 100g 或每份的能量与营养素表',
  '条形码照片：包装上的条形码特写',
]
export const MY_FOOD_LABEL_DISH_NAME = '菜肴名称'
export const MY_FOOD_PH_DISH_NAME = '请在此输入名称'
export const MY_FOOD_LABEL_DISH_PHOTO = '上传菜肴照片'
export const MY_FOOD_LABEL_DISH_STEPS = '做法'
export const MY_FOOD_PH_DISH_STEPS = '请在此输入菜肴做法……'
export const MY_FOOD_LABEL_DISH_ITEMS = '添加食材'
export const MY_FOOD_PH_SEARCH_PICKER = '搜索食物，如「鸡胸肉」「米饭」'
export const MY_FOOD_PH_SEARCH_FAVORITE = '搜索食物并收藏，如「鸡胸肉」'
export const MY_FOOD_LABEL_GRAMS = '克'
export const MY_FOOD_LABEL_KCAL_SHORT = '千卡'
export const MY_FOOD_PER_100G = '每 100g'
export const MY_FOOD_NO_ITEMS_YET = '还没有添加食材'
export const MY_FOOD_NO_PHOTO = '未选择图片'
export const MY_FOOD_SWITCH_ON = '公开'
export const MY_FOOD_SWITCH_OFF = '不公开'

/* ── 提示 / 错误 ──────────────────────────────────────────────── */

export const MY_FOOD_SAVED_COMBO = '已保存套餐'
export const MY_FOOD_SAVED_CUSTOM = '已添加到自定义食物'
export const MY_FOOD_SAVED_PACKAGED = '已保存包装食品'
export const MY_FOOD_SAVED_DISH = '已保存菜肴'
export const MY_FOOD_FAVORITED = '已收藏'
export const MY_FOOD_UNFAVORITED = '已取消收藏'
export const MY_FOOD_DELETED = '已删除'
export const MY_FOOD_ERR_LOAD = '读取失败，请稍后重试'
export const MY_FOOD_ERR_SAVE = '保存失败，请重试'
export const MY_FOOD_ERR_DELETE = '删除失败，请重试'
export const MY_FOOD_ERR_FAVORITE = '收藏失败，请重试'
export const MY_FOOD_ERR_PHOTO = '图片处理失败，请重试'
export const MY_FOOD_PHOTO_PRIVACY_TEXT = '添加照片需要同意微信隐私授权。你也可以不添加照片，继续手动录入。'
export const MY_FOOD_ERR_NAME = '请填写名称'
export const MY_FOOD_ERR_COMBO_ITEMS = '请至少添加一样食材'
export const MY_FOOD_ERR_CUSTOM_AMOUNT = '数量需大于 0'
export const MY_FOOD_ERR_CUSTOM_KCAL = '请填写正确的热量'
export const MY_FOOD_ERR_DISH_ITEMS = '请至少添加一样食材'
export const MY_FOOD_ERR_BARCODE = '请填写条形码（8–14 位数字）'
export const MY_FOOD_ERR_PACKAGED_PHOTOS = '请上传全部四张包装照片'

/* ── 单位换算与供能占比 ───────────────────────────────────────── */

export const KJ_PER_KCAL = 4.184

export function kcalToKj(kcal: number): number {
  return roundTo(kcal * KJ_PER_KCAL, 0)
}

export function kjToKcal(kj: number): number {
  return roundTo(kj / KJ_PER_KCAL, 0)
}

/** 自定义食物热量输入框在「千卡 ⇄ 千焦」间切换时，把已填数字按当前口径换算 */
export function convertEnergyValue(raw: string, from: 'kcal' | 'kj', to: 'kcal' | 'kj'): string {
  if (from === to) return raw
  const n = Number(raw)
  if (!raw.trim() || !Number.isFinite(n) || n < 0) return raw
  return String(from === 'kcal' ? kcalToKj(n) : kjToKcal(n))
}

/** 把输入框里的热量按当前单位换算为千卡；非法返回 NaN */
export function energyToKcal(raw: string | number, unit: 'kcal' | 'kj'): number {
  const n = Number(raw)
  if (!Number.isFinite(n) || n < 0) return NaN
  return unit === 'kj' ? kjToKcal(n) : roundTo(n, 0)
}

export interface EnergyShare {
  proteinPct: number
  fatPct: number
  carbPct: number
}

/**
 * 三大营养素供能占比（蛋白质 4 / 脂肪 9 / 碳水 4 kcal/g）。
 * 蛋白、脂肪各自取整，碳水用 100 − 两者 补齐，保证三段合计恒为 100（全 0 时三项均 0）。
 */
export function energyShare(m: { protein: number; fat: number; carb: number }): EnergyShare {
  const p = Math.max(0, Number(m.protein) || 0) * 4
  const f = Math.max(0, Number(m.fat) || 0) * 9
  const c = Math.max(0, Number(m.carb) || 0) * 4
  const total = p + f + c
  if (!(total > 0)) return { proteinPct: 0, fatPct: 0, carbPct: 0 }
  const proteinPct = roundTo((p / total) * 100, 0)
  const fatPct = roundTo((f / total) * 100, 0)
  const carbPct = Math.max(0, roundTo(100 - proteinPct - fatPct, 0))
  return { proteinPct, fatPct, carbPct }
}

/* ── 营养合计 / 换算 ──────────────────────────────────────────── */

export interface MacroTotals {
  kcal: number
  protein: number
  fat: number
  carb: number
}

export function sumMacros(items: { calories: number; protein_g: number; carb_g: number; fat_g: number }[]): MacroTotals {
  let kcal = 0
  let protein = 0
  let fat = 0
  let carb = 0
  for (const it of items) {
    kcal += Number.isFinite(it.calories) ? it.calories : 0
    protein += Number.isFinite(it.protein_g) ? it.protein_g : 0
    fat += Number.isFinite(it.fat_g) ? it.fat_g : 0
    carb += Number.isFinite(it.carb_g) ? it.carb_g : 0
  }
  return { kcal: roundTo(kcal, 0), protein: roundTo(protein, 2), fat: roundTo(fat, 2), carb: roundTo(carb, 2) }
}

/** 内置食物（每 100g）+ 克数 → 套餐食材条目（一条 1 项，营养为该份实际摄入量） */
export function comboItemFromFood(f: FoodPer100, grams: number) {
  const g = Math.max(1, Math.round(Number(grams) || 1))
  const r = g / 100
  return {
    food_name: f.name,
    quantity_text: `${g} ${MY_FOOD_LABEL_GRAMS}`,
    grams: g,
    calories: roundTo((Number(f.kcal) || 0) * r, 0),
    protein_g: roundTo((Number(f.protein) || 0) * r, 2),
    carb_g: roundTo((Number(f.carb) || 0) * r, 2),
    fat_g: roundTo((Number(f.fat) || 0) * r, 2),
    sodium_mg: f.sodium != null ? roundTo(f.sodium * r, 0) : null,
    fiber_g: f.fiber != null ? roundTo(f.fiber * r, 2) : null,
  }
}

/** 内置食物 → 收藏快照（每 100g） */
export function favoriteFromFood(f: FoodPer100): FavoritePayload {
  return {
    category: f.category ?? '其他',
    kcal: roundTo(Number(f.kcal) || 0, 0),
    protein: roundTo(Number(f.protein) || 0, 2),
    carb: roundTo(Number(f.carb) || 0, 2),
    fat: roundTo(Number(f.fat) || 0, 2),
    portionG: Math.max(1, Math.round(Number(f.portionG) || 100)),
    portionLabel: f.portionLabel ?? '',
    sodium: f.sodium != null ? roundTo(f.sodium, 0) : null,
    fiber: f.fiber != null ? roundTo(f.fiber, 2) : null,
  }
}

/* ── 校验（空串 = 通过） ──────────────────────────────────────── */

export function validateCombo(name: string, itemCount: number): string {
  if (!name.trim()) return MY_FOOD_ERR_NAME
  if (itemCount < 1) return MY_FOOD_ERR_COMBO_ITEMS
  return ''
}

export function validateCustomFood(input: { name: string; amount: string | number; kcal: number }): string {
  if (!input.name.trim()) return MY_FOOD_ERR_NAME
  const amount = Number(input.amount)
  if (!Number.isFinite(amount) || amount <= 0) return MY_FOOD_ERR_CUSTOM_AMOUNT
  if (!Number.isFinite(input.kcal) || input.kcal < 0) return MY_FOOD_ERR_CUSTOM_KCAL
  return ''
}

export function validateDish(name: string, ingredientCount: number): string {
  if (!name.trim()) return MY_FOOD_ERR_NAME
  if (ingredientCount < 1) return MY_FOOD_ERR_DISH_ITEMS
  return ''
}

export function validatePackaged(input: { barcode: string; name: string; photos: string[] }): string {
  if (!input.name.trim()) return MY_FOOD_ERR_NAME
  if (!/^\d{8,14}$/.test(input.barcode.trim())) return MY_FOOD_ERR_BARCODE
  if (input.photos.filter((p) => !!p).length < 4) return MY_FOOD_ERR_PACKAGED_PHOTOS
  return ''
}

/* ── payload 安全归一化（库里的 jsonb 可能是字符串） ───────────── */

function obj(p: unknown): Record<string, unknown> {
  if (p && typeof p === 'object' && !Array.isArray(p)) return p as Record<string, unknown>
  if (typeof p === 'string') {
    try {
      const x = JSON.parse(p)
      return x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : {}
    } catch {
      return {}
    }
  }
  return {}
}

function num(v: unknown, fallback = 0): number {
  const n = Number(v)
  return Number.isFinite(n) ? n : fallback
}

function nullableNum(v: unknown): number | null {
  if (v == null || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : ''
}

export function asFavoritePayload(p: unknown): FavoritePayload {
  const o = obj(p)
  return {
    category: str(o.category) || '其他',
    kcal: num(o.kcal),
    protein: num(o.protein),
    carb: num(o.carb),
    fat: num(o.fat),
    portionG: Math.max(1, num(o.portionG, 100)),
    portionLabel: str(o.portionLabel),
    sodium: nullableNum(o.sodium),
    fiber: nullableNum(o.fiber),
  }
}

export function asCustomFoodPayload(p: unknown): CustomFoodPayload {
  const o = obj(p)
  return {
    amount: Math.max(0, num(o.amount, 1)),
    unit: str(o.unit) || MY_FOOD_DEFAULT_UNIT,
    kcal: num(o.kcal),
    protein_g: num(o.protein_g),
    fat_g: num(o.fat_g),
    carb_g: num(o.carb_g),
    fiber_g: nullableNum(o.fiber_g),
    sodium_mg: nullableNum(o.sodium_mg),
    photo: str(o.photo),
  }
}

export function asDishPayload(p: unknown): DishPayload {
  const o = obj(p)
  const raw = Array.isArray(o.ingredients) ? o.ingredients : []
  const ingredients: DishIngredient[] = []
  for (const it of raw) {
    const x = obj(it)
    const nm = str(x.food_name).trim()
    if (!nm) continue
    ingredients.push({
      food_name: nm,
      grams: Math.max(1, num(x.grams, 1)),
      calories: num(x.calories),
      protein_g: num(x.protein_g),
      carb_g: num(x.carb_g),
      fat_g: num(x.fat_g),
    })
  }
  return { photo: str(o.photo), steps: str(o.steps), ingredients }
}

export function asPackagedPayload(p: unknown): PackagedPayload {
  const o = obj(p)
  return {
    barcode: str(o.barcode),
    front: str(o.front),
    ingredients: str(o.ingredients),
    nutrition: str(o.nutrition),
    barcodePhoto: str(o.barcodePhoto),
  }
}

/** 把 my_foods 查询结果（payload 可能是字符串）归一化为 MyFoodRecord */
export function normalizeMyFoodRow(row: unknown): MyFoodRecord | null {
  const o = obj(row)
  const kind = str(o.kind)
  const name = str(o.name).trim()
  if (!name) return null
  if (kind !== 'favorite' && kind !== 'custom' && kind !== 'packaged' && kind !== 'dish') return null
  return {
    id: typeof o.id === 'number' ? o.id : Number(o.id) || undefined,
    kind,
    name,
    payload: obj(o.payload),
    created_at: str(o.created_at) || undefined,
    updated_at: str(o.updated_at) || undefined,
  }
}

/* ── 落库 / 展示辅助 ──────────────────────────────────────────── */

/** 自定义食物 → 记一餐草稿（热量按整份 amount×unit 记） */
export function customFoodToMeal(name: string, p: CustomFoodPayload): MyMealDraft {
  const amount = p.amount > 0 ? p.amount : 1
  return {
    food_name: name.trim(),
    quantity_text: `${amount} ${p.unit || MY_FOOD_DEFAULT_UNIT}`,
    grams: amount,
    calories: roundTo(p.kcal, 0),
    protein_g: roundTo(p.protein_g, 2),
    carb_g: roundTo(p.carb_g, 2),
    fat_g: roundTo(p.fat_g, 2),
    sodium_mg: p.sodium_mg == null ? null : roundTo(p.sodium_mg, 0),
    fiber_g: p.fiber_g == null ? null : roundTo(p.fiber_g, 2),
  }
}

/** 菜肴 → 记一餐草稿（每个食材各一条） */
export function dishToMeals(p: DishPayload): MyMealDraft[] {
  return p.ingredients.map((it) => ({
    food_name: it.food_name,
    quantity_text: `${it.grams} ${MY_FOOD_LABEL_GRAMS}`,
    grams: it.grams,
    calories: roundTo(it.calories, 0),
    protein_g: roundTo(it.protein_g, 2),
    carb_g: roundTo(it.carb_g, 2),
    fat_g: roundTo(it.fat_g, 2),
    sodium_mg: null,
    fiber_g: null,
  }))
}

/** 收藏（每 100g 快照）→ 按默认份量记一餐草稿 */
export function favoriteToMeal(name: string, p: FavoritePayload): MyMealDraft {
  const g = Math.max(1, Math.round(p.portionG || 100))
  const r = g / 100
  return {
    food_name: name.trim(),
    quantity_text: `${g} ${MY_FOOD_LABEL_GRAMS}`,
    grams: g,
    calories: roundTo(p.kcal * r, 0),
    protein_g: roundTo(p.protein * r, 2),
    carb_g: roundTo(p.carb * r, 2),
    fat_g: roundTo(p.fat * r, 2),
    sodium_mg: p.sodium == null ? null : roundTo(p.sodium * r, 0),
    fiber_g: p.fiber == null ? null : roundTo(p.fiber * r, 2),
  }
}

/* ── 列表副标题 ───────────────────────────────────────────────── */

export function comboLine(itemCount: number, kcal: number): string {
  return `${itemCount} 项食物 · ${roundTo(kcal, 0)} kcal`
}

export function customLine(p: CustomFoodPayload): string {
  return `${p.amount} ${p.unit || MY_FOOD_DEFAULT_UNIT} · ${roundTo(p.kcal, 0)} 千卡`
}

export function dishLine(ingredientCount: number, kcal: number): string {
  return `${ingredientCount} 种食材 · ${roundTo(kcal, 0)} kcal`
}

export function favoriteLine(p: FavoritePayload): string {
  const tail = p.portionLabel ? ` · ${p.portionLabel}` : ''
  return `每 100g · ${roundTo(p.kcal, 0)} 千卡${tail}`
}

export function packagedLine(barcode: string): string {
  return `条形码 ${barcode}`
}

export type OwnedBarcodeVia = 'mine' | 'library'

export type OwnedBarcodeHit =
  | { status: 'found'; draft: MyMealDraft; via: OwnedBarcodeVia; message: string }
  | { status: 'name_only'; name: string; message: string }
  | { status: 'not_found'; message: string }

function sameFoodName(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase()
}

function newestNamed(foods: readonly MyFoodRecord[], kind: MyFoodKind, name: string): MyFoodRecord | undefined {
  return foods
    .filter((row) => row.kind === kind && sameFoodName(row.name, name))
    .sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')))[0]
}

function catalogMeal(name: string, food: FoodPer100): MyMealDraft {
  const grams = Math.max(1, Math.round(food.portionG || 100))
  const ratio = grams / 100
  return {
    food_name: name.trim(),
    quantity_text: `${grams} ${MY_FOOD_LABEL_GRAMS}`,
    grams,
    calories: roundTo(food.kcal * ratio, 0),
    protein_g: roundTo(food.protein * ratio, 2),
    carb_g: roundTo(food.carb * ratio, 2),
    fat_g: roundTo(food.fat * ratio, 2),
    sodium_mg: food.sodium == null ? null : roundTo(food.sodium * ratio, 0),
    fiber_g: food.fiber == null ? null : roundTo(food.fiber * ratio, 2),
  }
}

/**
 * 小程序扫码只认本机已经有的数字：你的食物同名条目，或食物库里完全同名的一条。
 * 食物库没有条码列。查不到、或只有包装照片没有数字时，不生成 0 千卡记录。
 */
export function lookupOwnedBarcode(
  raw: string,
  foods: readonly MyFoodRecord[],
  catalog: readonly FoodPer100[],
): OwnedBarcodeHit {
  const code = raw.replace(/\D/g, '')
  if (code.length < 8 || code.length > 14) {
    return { status: 'not_found', message: '没有识别到条码。' }
  }
  const packed = foods
    .filter((row) => row.kind === 'packaged' && asPackagedPayload(row.payload).barcode.replace(/\D/g, '') === code)
    .sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')))[0]
  if (!packed) {
    return {
      status: 'not_found',
      message: `条码 ${code} 还没有收录。食物库按菜名收录，没有这条码；你的食物里也没有。这次不会按 0 千卡记上。`,
    }
  }
  const custom = newestNamed(foods, 'custom', packed.name)
  if (custom) {
    const draft = customFoodToMeal(packed.name, asCustomFoodPayload(custom.payload))
    return {
      status: 'found',
      via: 'mine',
      draft,
      message: `已加入「${draft.food_name}」。营养来自你保存的同名食物，请核对份量。`,
    }
  }
  const favorite = newestNamed(foods, 'favorite', packed.name)
  if (favorite) {
    const draft = favoriteToMeal(packed.name, asFavoritePayload(favorite.payload))
    return {
      status: 'found',
      via: 'mine',
      draft,
      message: `已加入「${draft.food_name}」。营养来自你保存的同名食物，请核对份量。`,
    }
  }
  const dish = newestNamed(foods, 'dish', packed.name)
  if (dish) {
    const parts = dishToMeals(asDishPayload(dish.payload))
    if (parts.length > 0) {
      const grams = parts.reduce((sum, row) => sum + row.grams, 0)
      const draft: MyMealDraft = {
        food_name: packed.name.trim(),
        quantity_text: `${grams} ${MY_FOOD_LABEL_GRAMS}`,
        grams,
        calories: roundTo(parts.reduce((sum, row) => sum + row.calories, 0), 0),
        protein_g: roundTo(parts.reduce((sum, row) => sum + row.protein_g, 0), 2),
        carb_g: roundTo(parts.reduce((sum, row) => sum + row.carb_g, 0), 2),
        fat_g: roundTo(parts.reduce((sum, row) => sum + row.fat_g, 0), 2),
        sodium_mg: null,
        fiber_g: null,
      }
      return {
        status: 'found',
        via: 'mine',
        draft,
        message: `已加入「${draft.food_name}」。营养来自你保存的同名菜肴，请核对份量。`,
      }
    }
  }
  const library = catalog.find((food) => sameFoodName(food.name, packed.name))
  if (library && library.kcal > 0) {
    const draft = catalogMeal(packed.name, library)
    return {
      status: 'found',
      via: 'library',
      draft,
      message: `已加入「${draft.food_name}」。营养按食物库同名条目，不是这包食品的检测值，请核对份量。`,
    }
  }
  return {
    status: 'name_only',
    name: packed.name.trim(),
    message: `找到了你上传的「${packed.name.trim()}」，还没有可计算的营养数字。这次不会按 0 千卡记上。`,
  }
}

/** 套餐食材克数改写：就地重算该条的热量与三大营养素（按原每克密度等比缩放） */
export function resizeComboItem<T extends { grams: number; calories: number; protein_g: number; carb_g: number; fat_g: number; sodium_mg?: number | null; fiber_g?: number | null; quantity_text: string }>(it: T, grams: number): T {
  const oldG = Number(it.grams) > 0 ? Number(it.grams) : 1
  const g = Math.max(1, Math.round(Number(grams) || 1))
  const r = g / oldG
  return {
    ...it,
    grams: g,
    quantity_text: `${g} ${MY_FOOD_LABEL_GRAMS}`,
    calories: roundTo(it.calories * r, 0),
    protein_g: roundTo(it.protein_g * r, 2),
    carb_g: roundTo(it.carb_g * r, 2),
    fat_g: roundTo(it.fat_g * r, 2),
    sodium_mg: it.sodium_mg != null ? roundTo(it.sodium_mg * r, 0) : it.sodium_mg,
    fiber_g: it.fiber_g != null ? roundTo(it.fiber_g * r, 2) : it.fiber_g,
  }
}
