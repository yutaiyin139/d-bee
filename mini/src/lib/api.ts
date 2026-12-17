/**
 * 小程序端云端数据访问层（精简版，代码形状与主工程 src/lib/api.ts 对齐）。
 *
 * 🔴 先读这段再动代码：**代码对齐 ≠ 数据互通**。
 *   本端与主工程 web/iOS/Android 连的是**两套互不相通的后端**：
 *     · 小程序 → WorkBuddy 云库（`./cloud.ts` 的 CLOUD_HOST，
 *       createMiniProgramWorkBuddyCloud）；
 *     · 主工程 → 自托管 PostgreSQL + 自建网关（见 `src/cloudConfig.ts`）。
 *   同一手机号在两端是**两个独立账户**，一端的读写**不会**出现在另一端。
 *   两端表结构同源（同一份 migration）、RPC 函数同名，但部署在两套库、
 *   resourceId 不同 —— 所以「看起来像同一个后端」是最容易踩的坑。
 *   写任何跨端同步假设前，务必先读 `./cloud.ts` 顶部 2026-10-29 的更正说明。
 *
 * 🔴 2026-11-08 更正：上面「两套互不相通的后端」是云库时期的历史记录，**现已失效**。
 *    四端数据面统一为 https://d-bee.cn → 自建网关 → 自建 PostgreSQL（迁移 0045），
 *    本端与主工程共用同一套表与 RPC、数据互通；云库常量与分支已整体删除。
 *    保留原文只为历史追溯，写跨端同步假设请以本段和 `./cloud.ts` 顶部说明为准。
 *
 * 与主工程 src/lib/api.ts 的功能面对齐（档案 / 饮食 / 饮水 / 运动 / 体重 /
 * 食谱 / 会员权益与 AI 用量 / 拍照额度 / 邀请 / 蜜糖积分 / 徽章 / 数据导出清理），
 * 便于同一套业务规则在两端保持一致。
 *
 * 🔴 2026-11-08 更新：「统一支付」已在本端接线（虚拟商品走微信虚拟支付 xpay），
 *    不再是预留死代码。下单仍走 `create_payment_order` RPC，但支付拉起与核销
 *    由 `./xpay.ts` 负责（provider 固定 `wechat_xpay`，对应 0046 的查单语义分支）。
 *    是否展示售卖 UI 由 `./xpayEnabled.ts` 的构建期开关决定，与 legal.ts 口径同开关。
 *
 * owner_id 一律不传，由数据库 DEFAULT auth.uid() 填充，RLS 负责隔离（与主工程一致）。
 */
import { cloud } from './cloud'
import { bumpDataVersion } from '../state/dataVersion'
import { FREE_DAILY_AI, BONUS_TTL_DAYS, SCAN_FEATURE, roundTo, computeHoneyBalance, planPersonalWrite, normalizeMyFoodRow, outboxColumnMissing, outboxDuplicate, type Entitlement, type MealEditPatch, type PersonalFoodItem, type UserPlan, type MyFoodKind, type MyFoodRecord } from '@dbee/shared'
import { zh } from './errmsg'

/* ── 类型（与主工程 src/types.ts 一致，这里精简内联）──────────────── */

export type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack'
export type RecordSource = 'photo' | 'text' | 'barcode' | 'manual'

export interface Profile {
  id?: number
  nickname: string | null
  gender: 'male' | 'female' | null
  age: number | null
  height_cm: number | null
  start_weight_kg: number | null
  current_weight_kg: number | null
  target_weight_kg: number | null
  activity_level: string | null
  goal: 'lose' | 'keep' | 'gain' | null
  weekly_rate_kg: number | null
  daily_calorie_target: number | null
  protein_target_g: number | null
  carb_target_g: number | null
  fat_target_g: number | null
  barriers: string | null
  plan_summary: string | null
  onboarded: boolean
  health_connected?: boolean | null
  /**
   * 健康数据源连接时间（ISO）。2026-11-19 四端一致性审计补齐：白名单
   * （PROFILE_WRITABLE）早已包含该字段，但 Profile 接口漏声明 → connectHealth
   * 写入时 tsc 报 TS2561。主端 src/types.ts:39 有同名字段，两端类型形状必须一致。
   */
  health_connected_at?: string | null
  health_vendor?: 'apple' | 'health_connect' | 'huawei' | 'xiaomi' | 'werun' | null
  step_goal?: number | null
  invited_by?: string | null
  invite_code?: string | null
  ai_consented?: boolean | null
  /** 账号创建日（只读，0050 回填方案起始日时以其为近似值） */
  created_at?: string | null
  /** 当前体重管理方案的生效日；改目标确认后重置，仅改身体数据不重置 */
  plan_started_at?: string | null
}

export interface MealEntry {
  id?: number
  log_date: string
  meal_type: MealType
  food_name: string
  quantity_text: string | null
  grams: number | null
  calories: number
  protein_g: number
  carb_g: number
  fat_g: number
  sodium_mg?: number | null
  fiber_g?: number | null
  added_sugar_g?: number | null
  source: RecordSource
  image_url?: string | null
  ai_note?: string | null
  health_score?: number | null
  created_at?: string
}

/**
 * 首页专用的窄投影（0040 性能修复，与主工程 src/types.ts 的 MealSlim 对齐）。
 * 首页的连续天数与 7 日趋势只需要「日期 + 热量」，不需要营养素明细。
 */
export interface MealSlim {
  log_date: string
  calories: number
}

export interface WeightLog {
  id?: number
  log_date: string
  weight_kg: number
  note?: string | null
}

export interface WaterLog {
  id?: number
  log_date: string
  amount_ml: number
  created_at?: string
}

export interface ExerciseLog {
  id?: number
  log_date: string
  name: string
  minutes: number
  calories: number
  created_at?: string
}

export interface HoneyBalance {
  balance: number
  totalEarned: number
  totalSpent: number
}

export interface PhotoQuota {
  baseRemaining: number
  bonusRemaining: number
  totalRemaining: number
  /**
   * true = 额度服务不可用（RPC 失败），此时三个 remaining 均为 0。
   * UI 据此区分「服务降级」与「额度用尽」：前者提示稍后重试、**不弹付费墙**，
   * 后者才引导升级。语义对齐主工程 QuotaResult.degraded（src/lib/api.ts:370-385）。
   */
  degraded?: boolean
}

export interface HoneyLedger {
  id: number
  reason: string
  amount: number
  ref_id: string | null
  expires_at: string | null
  created_at: string
}

export interface Badge {
  id: number
  badge_key: string
  unlocked_at: string
}

/** 自定义食谱里的单条食物（营养按「实际摄入量」存，非每 100g） */
export interface RecipeItem {
  food_name: string
  quantity_text: string
  grams: number
  calories: number
  protein_g: number
  carb_g: number
  fat_g: number
  sodium_mg?: number | null
  fiber_g?: number | null
  added_sugar_g?: number | null
}

/** 用户自定义食谱模板（一餐 = 若干食物条目）。0075 起兼作「我的套餐」：note 说明 / cover 封面 dataURL / is_public 公开意向 */
export interface Recipe {
  id?: number
  name: string
  items: RecipeItem[]
  note?: string
  cover?: string
  is_public?: boolean
  created_at?: string
  updated_at?: string
}

/** 会员权益（与主工程一致，UserPlan / Entitlement 由 @dbee/shared 提供） */
export type { UserPlan, Entitlement } from '@dbee/shared'

interface QueryResult {
  data: unknown
  error: { message?: string } | null
}

type Row = Record<string, unknown>

type TableName =
  | 'profiles'
  | 'meal_entries'
  | 'meal_trash'
  | 'weight_logs'
  | 'water_logs'
  | 'exercise_logs'
  | 'honey_ledger'
  | 'invite_links'
  | 'badges'
  | 'recipes'
  | 'my_foods'
  | 'entitlements'
  | 'ai_usage'

interface QueryBuilder extends PromiseLike<QueryResult> {
  select(columns?: string): QueryBuilder
  insert(values: Row | Row[]): QueryBuilder
  update(values: Row): QueryBuilder
  delete(): QueryBuilder
  eq(column: string, value: unknown): QueryBuilder
  in(column: string, values: unknown[]): QueryBuilder
  gte(column: string, value: unknown): QueryBuilder
  lte(column: string, value: unknown): QueryBuilder
  order(column: string, options?: { ascending?: boolean }): QueryBuilder
  limit(count: number): QueryBuilder
  maybeSingle(): Promise<QueryResult>
}

function db(table: TableName): QueryBuilder {
  return cloud.database.from(table) as unknown as QueryBuilder
}

function rows<T>(data: unknown): T[] {
  return Array.isArray(data) ? (data as T[]) : []
}

function callRpc(fn: string, args: Record<string, unknown>): PromiseLike<QueryResult> {
  return (cloud.database as unknown as {
    rpc: (name: string, params: Record<string, unknown>) => PromiseLike<QueryResult>
  }).rpc(fn, args)
}

/** 本地日期 YYYY-MM-DD（打卡记录用的自然日） */
export function todayKey(): string {
  const d = new Date()
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${mm}-${dd}`
}

/* ── 档案 ─────────────────────────────────────────────────────── */

const PROFILE_WRITABLE = [
  'nickname', 'gender', 'age', 'height_cm', 'start_weight_kg', 'current_weight_kg',
  'target_weight_kg', 'activity_level', 'goal', 'weekly_rate_kg',
  'daily_calorie_target', 'protein_target_g', 'carb_target_g', 'fat_target_g',
  'barriers', 'plan_summary', 'onboarded', 'health_connected', 'health_connected_at', 'health_vendor', 'step_goal', 'ai_consented',
  'plan_started_at',
] as const

export async function getProfile(): Promise<Profile | null> {
  const { data, error } = await db('profiles').select('*').maybeSingle()
  if (error) throw new Error(`读取档案失败：${error.message ?? ''}`)
  return (data as Profile | null) ?? null
}

export async function saveProfile(patch: Partial<Profile>): Promise<Profile> {
  const fields: Row = {}
  for (const k of PROFILE_WRITABLE) {
    if (k in patch) fields[k] = (patch as Record<string, unknown>)[k]
  }
  const existing = await getProfile()
  if (!existing) {
    const { data, error } = await db('profiles').insert(fields).select()
    if (error) throw new Error(`创建档案失败：${error.message ?? ''}`)
    const created = rows<Profile>(data)
    if (created.length === 0) throw new Error('创建档案失败：服务器没有返回记录')
    return created[0]
  }
  const { data, error } = await db('profiles').update(fields).eq('id', existing.id).select()
  if (error) throw new Error(`更新档案失败：${error.message ?? ''}`)
  const list = rows<Profile>(data)
  return list[0] ?? existing
}

/* ── 饮食记录（手动）──────────────────────────────────────────── */

export async function listMealsByDate(logDate: string): Promise<MealEntry[]> {
  const { data, error } = await db('meal_entries')
    .select('*')
    .eq('log_date', logDate)
    .order('created_at', { ascending: true })
  if (error) throw new Error(`读取记录失败：${error.message ?? ''}`)
  return rows<MealEntry>(data)
}

export async function insertMeals(list: Omit<MealEntry, 'id'>[]): Promise<MealEntry[]> {
  if (list.length === 0) return []
  const { data, error } = await db('meal_entries').insert(list as unknown as Row[]).select()
  if (error) throw new Error(zh(error.message, '保存饮食记录失败'))
  bumpDataVersion()
  return rows<MealEntry>(data)
}

let mealClientKey = true
let waterClientKey = true
let exerciseClientKey = true

export async function insertMealClient(row: Omit<MealEntry, 'id'>, clientKey: string): Promise<void> {
  if (!mealClientKey) {
    await insertMeals([row])
    return
  }
  const { error } = await db('meal_entries').insert({ ...row, client_key: clientKey } as Row).select()
  if (!error) {
    bumpDataVersion()
    return
  }
  const message = error.message || ''
  if (outboxColumnMissing(message)) {
    mealClientKey = false
    await insertMeals([row])
    return
  }
  if (outboxDuplicate(message)) return
  throw new Error(zh(message, '保存饮食记录失败'))
}

export async function deleteMeal(id: number): Promise<'trash' | 'gone'> {
  const rpc = await callRpc('trash_meal_entry', { p_id: id })
  if (!rpc.error) {
    bumpDataVersion()
    return 'trash'
  }
  if (!mealRpcMissing(rpc.error.message)) throw new Error(`删除失败：${rpc.error.message ?? ''}`)
  const { data, error } = await db('meal_entries').delete().eq('id', id).select()
  if (error) throw new Error(`删除失败：${error.message ?? ''}`)
  if (rows<MealEntry>(data).length === 0) throw new Error('删除失败：该记录不属于当前账号')
  bumpDataVersion()
  return 'gone'
}

/** 回收站。函数还没上库时返回 null，调用方不要假装能恢复。 */
export async function listMealTrash(): Promise<MealEntry[] | null> {
  const rpc = await callRpc('list_meal_trash', {})
  if (rpc.error) {
    if (mealRpcMissing(rpc.error.message)) return null
    throw new Error(`读取回收站失败：${rpc.error.message ?? ''}`)
  }
  return rows<MealEntry>(rpc.data)
}

export async function restoreMeal(id: number): Promise<void> {
  const rpc = await callRpc('restore_meal_entry', { p_id: id })
  if (rpc.error) throw new Error(`恢复失败：${rpc.error.message ?? ''}`)
  bumpDataVersion()
}

/** 全字段区间查询。走 0049 list_meals_between，服务端按会员档截断窗口。 */
export async function listMealsBetween(startDate: string, endDate: string): Promise<MealEntry[]> {
  const { data, error } = await callRpc('list_meals_between', { p_start: startDate, p_end: endDate })
  if (error) throw new Error(`读取记录失败：${error.message ?? ''}`)
  return rows<MealEntry>(data)
}

/**
 * 首页专用的「窄窗口」读取（任务 #39 性能优化，与主工程 listLoggedMeals 对齐）。
 * 首页只需要「有记录的日期」集合（连续天数）+ 近 7 天每日热量（趋势条）。
 * 此前用 listMealsBetween 拉 185 天 × 全字段（25 列），小程序端流量与
 * setData 序列化成本都被无关字段放大。这里只投影 log_date + calories 两列
 * （PostgREST 列裁剪），载荷降到 ~1/10，且仍是一次请求（不增加往返）。
 * 纯客户端改动，不依赖 0040 迁移。报告页营养素走 listReportMeals，只取计算用到的列。
 */
export async function listLoggedMeals(startDate: string, endDate: string): Promise<MealSlim[]> {
  const { data, error } = await db('meal_entries')
    .select('log_date,calories')
    .gte('log_date', startDate)
    .lte('log_date', endDate)
    .order('log_date', { ascending: true })
  if (error) throw new Error(`读取记录失败：${error.message ?? ''}`)
  return rows<MealSlim>(data)
}

export interface ReportMealRow {
  log_date: string
  meal_type: string
  food_name: string
  calories: number
  protein_g: number | null
  carb_g: number | null
  fat_g: number | null
}

export async function listReportMeals(startDate: string, endDate: string): Promise<ReportMealRow[]> {
  const { data, error } = await db('meal_entries')
    .select('log_date,meal_type,food_name,calories,protein_g,carb_g,fat_g')
    .gte('log_date', startDate)
    .lte('log_date', endDate)
    .order('log_date', { ascending: true })
  if (error) throw new Error(`读取记录失败：${error.message ?? ''}`)
  return rows<ReportMealRow>(data)
}

/** 返回 days 天前的 YYYY-MM-DD（本地时区） */
function shiftDateISO(days: number): string {
  const d = new Date()
  d.setDate(d.getDate() - days)
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${mm}-${dd}`
}

export async function listRecentMeals(days = 30, limit = 200): Promise<MealEntry[]> {
  const start = shiftDateISO(days)
  const { data, error } = await db('meal_entries')
    .select('*')
    .gte('log_date', start)
    .order('created_at', { ascending: false })
    .limit(limit)
  if (error) throw new Error(`读取最近记录失败：${error.message ?? ''}`)
  return rows<MealEntry>(data)
}

/** 原位编辑份量：按「每克营养值」等比缩放，保留原食物构成 */
export async function updateMealGrams(id: number, grams: number): Promise<MealEntry> {
  const { data: found, error: findErr } = await db('meal_entries')
    .select('*')
    .eq('id', id)
    .maybeSingle()
  if (findErr) throw new Error(`读取记录失败：${findErr.message ?? ''}`)
  const existing = found as MealEntry | null
  if (!existing) throw new Error('该记录不存在或不属于当前账号')

  const g = Math.max(1, Math.round(grams))
  // 原来有克数才按比例改热量。没有克数时只补上克数，热量保持记入时的值。
  const baseGrams = Number(existing.grams)
  const scale = baseGrams > 0 ? g / baseGrams : 1

  const patch: Row = {
    grams: g,
    quantity_text: `${g} 克`,
    // 热量与钠（mg）取整；克数类营养素保留 2 位小数（与 AI/条码/食物库换算同口径）。
    // 走 roundTo 而非 Math.round(n*10)/10：后者大数时乘法溢出精度。
    // 🔴 口径与主工程 src/lib/api.ts:194-205 逐字一致（P1-A 下沉 @dbee/shared 后同源）。
    calories: roundTo((Number(existing.calories) || 0) * scale, 0),
    protein_g: roundTo((Number(existing.protein_g) || 0) * scale, 2),
    carb_g: roundTo((Number(existing.carb_g) || 0) * scale, 2),
    fat_g: roundTo((Number(existing.fat_g) || 0) * scale, 2),
    sodium_mg: existing.sodium_mg != null ? roundTo((Number(existing.sodium_mg) || 0) * scale, 0) : null,
    fiber_g: existing.fiber_g != null ? roundTo((Number(existing.fiber_g) || 0) * scale, 2) : null,
    added_sugar_g: existing.added_sugar_g != null ? roundTo((Number(existing.added_sugar_g) || 0) * scale, 2) : null,
    // 🔴 禁止写入 updated_at：与主工程 src/lib/api.ts:206 同源口径。
    //    public.meal_entries（0030 建表）没有该列，写入会触发 PostgREST PGRST204
    //    "… in the schema cache"，被前端翻成「服务版本不匹配」，导致编辑份量保存失败
    //    且停在编辑态（2026-11-14 生产实证）。旧注释「靠前端写入维护」是错误假设，已纠正。
  }

  const { data, error } = await db('meal_entries').update(patch).eq('id', id).select()
  if (error) throw new Error(`修改失败：${error.message ?? ''}`)
  const list = rows<MealEntry>(data)
  if (list.length === 0) throw new Error('修改失败：该记录不属于当前账号')
  bumpDataVersion()
  return list[0]
}

function mealRpcMissing(message: string | undefined): boolean {
  return /could not find the function/i.test(message || '')
}

/** 改正已保存的一餐。与主端同一白名单；函数未上库时退回直写。 */
export async function updateMealEntry(id: number, patch: MealEditPatch): Promise<MealEntry> {
  const rpc = await callRpc('update_meal_entry', {
    p_id: id,
    p_food_name: patch.food_name,
    p_meal_type: patch.meal_type,
    p_grams: patch.grams,
    p_calories: patch.calories,
    p_protein_g: patch.protein_g,
    p_carb_g: patch.carb_g,
    p_fat_g: patch.fat_g,
    p_sodium_mg: patch.sodium_mg,
    p_fiber_g: patch.fiber_g,
    p_added_sugar_g: patch.added_sugar_g,
  })
  if (!rpc.error) {
    const row = (Array.isArray(rpc.data) ? rpc.data[0] : rpc.data) as MealEntry | null
    if (row?.food_name) {
      bumpDataVersion()
      return row
    }
  } else if (!mealRpcMissing(rpc.error.message)) {
    throw new Error(`修改失败：${rpc.error.message ?? ''}`)
  }

  const rowPatch: Row = {
    food_name: patch.food_name,
    meal_type: patch.meal_type,
    grams: patch.grams,
    quantity_text: patch.quantity_text,
    calories: patch.calories,
    protein_g: patch.protein_g,
    carb_g: patch.carb_g,
    fat_g: patch.fat_g,
    sodium_mg: patch.sodium_mg,
    fiber_g: patch.fiber_g,
    added_sugar_g: patch.added_sugar_g,
  }
  const { data, error } = await db('meal_entries').update(rowPatch).eq('id', id).select()
  if (error) throw new Error(`修改失败：${error.message ?? ''}`)
  const list = rows<MealEntry>(data)
  if (list.length === 0) throw new Error('修改失败：该记录不属于当前账号')
  bumpDataVersion()
  return list[0]
}

/* ── 饮水 ─────────────────────────────────────────────────────── */

export async function listWaterByDate(logDate: string): Promise<WaterLog[]> {
  const { data, error } = await db('water_logs')
    .select('*')
    .eq('log_date', logDate)
    .order('created_at', { ascending: true })
  if (error) throw new Error(`读取饮水记录失败：${error.message ?? ''}`)
  return rows<WaterLog>(data)
}

/** 报告页区间查询：与主端同表、同 RLS、同窄列。 */
export async function listWaterBetween(startDate: string, endDate: string): Promise<WaterLog[]> {
  const { data, error } = await db('water_logs')
    .select('log_date,amount_ml')
    .gte('log_date', startDate)
    .lte('log_date', endDate)
    .order('log_date', { ascending: true })
  if (error) throw new Error(`读取饮水记录失败：${error.message ?? ''}`)
  return rows<WaterLog>(data)
}

export async function addWater(logDate: string, amountMl: number): Promise<WaterLog[]> {
  const { error } = await db('water_logs').insert({ log_date: logDate, amount_ml: Math.round(amountMl) }).select()
  if (error) throw new Error(`记录饮水失败：${error.message ?? ''}`)
  bumpDataVersion()
  return listWaterByDate(logDate)
}

export async function insertWaterClient(logDate: string, amountMl: number, clientKey: string): Promise<void> {
  if (!waterClientKey) {
    await addWater(logDate, amountMl)
    return
  }
  const { error } = await db('water_logs').insert({ log_date: logDate, amount_ml: Math.round(amountMl), client_key: clientKey }).select()
  if (!error) {
    bumpDataVersion()
    return
  }
  const message = error.message || ''
  if (outboxColumnMissing(message)) {
    waterClientKey = false
    await addWater(logDate, amountMl)
    return
  }
  if (outboxDuplicate(message)) return
  throw new Error(`记录饮水失败：${message}`)
}

/** 撤销最近一杯水（删最后一条饮水记录） */
export async function undoLastWater(logDate: string): Promise<void> {
  const list = await listWaterByDate(logDate)
  const last = list[list.length - 1]
  if (!last?.id) return
  const { data, error } = await db('water_logs').delete().eq('id', last.id).select()
  if (error) throw new Error(`撤销失败：${error.message ?? ''}`)
  if (rows<WaterLog>(data).length === 0) throw new Error('撤销失败：该记录不属于当前账号')
  bumpDataVersion()
}

/* ── 运动 ─────────────────────────────────────────────────────── */

export async function listExerciseByDate(logDate: string): Promise<ExerciseLog[]> {
  const { data, error } = await db('exercise_logs')
    .select('*')
    .eq('log_date', logDate)
    .order('created_at', { ascending: true })
  if (error) throw new Error(`读取运动记录失败：${error.message ?? ''}`)
  return rows<ExerciseLog>(data)
}

export async function listExerciseBetween(startDate: string, endDate: string): Promise<ExerciseLog[]> {
  const { data, error } = await db('exercise_logs')
    .select('log_date,name,minutes,calories')
    .gte('log_date', startDate)
    .lte('log_date', endDate)
    .order('log_date', { ascending: true })
  if (error) throw new Error(`读取运动记录失败：${error.message ?? ''}`)
  return rows<ExerciseLog>(data)
}

export async function addExercise(log: Omit<ExerciseLog, 'id'>): Promise<ExerciseLog[]> {
  const { error } = await db('exercise_logs').insert(log as unknown as Row).select()
  if (error) throw new Error(`记录运动失败：${error.message ?? ''}`)
  bumpDataVersion()
  return listExerciseByDate(log.log_date)
}

export async function insertExerciseClient(log: Omit<ExerciseLog, 'id'>, clientKey: string): Promise<void> {
  if (!exerciseClientKey) {
    await addExercise(log)
    return
  }
  const { error } = await db('exercise_logs').insert({ ...log, client_key: clientKey } as Row).select()
  if (!error) {
    bumpDataVersion()
    return
  }
  const message = error.message || ''
  if (outboxColumnMissing(message)) {
    exerciseClientKey = false
    await addExercise(log)
    return
  }
  if (outboxDuplicate(message)) return
  throw new Error(`记录运动失败：${message}`)
}

export async function deleteExercise(id: number, logDate: string): Promise<ExerciseLog[]> {
  const { data, error } = await db('exercise_logs').delete().eq('id', id).select()
  if (error) throw new Error(`删除失败：${error.message ?? ''}`)
  if (rows<ExerciseLog>(data).length === 0) throw new Error('删除失败：该记录不属于当前账号')
  bumpDataVersion()
  return listExerciseByDate(logDate)
}

/* ── 体重 ─────────────────────────────────────────────────────── */

export async function listWeightLogs(limit = 90): Promise<WeightLog[]> {
  const { data, error } = await db('weight_logs')
    .select('*')
    .order('log_date', { ascending: false })
    .limit(limit)
  if (error) throw new Error(`读取体重记录失败：${error.message ?? ''}`)
  return rows<WeightLog>(data)
}

/** 升序体重记录（报告页体重曲线用） */
export async function listWeightLogsAsc(limit = 365): Promise<WeightLog[]> {
  const list = await listWeightLogs(limit)
  return list.slice().reverse()
}

export async function listWeightLogsBetween(startDate: string, endDate: string): Promise<WeightLog[]> {
  const { data, error } = await db('weight_logs')
    .select('log_date,weight_kg')
    .gte('log_date', startDate)
    .lte('log_date', endDate)
    .order('log_date', { ascending: true })
  if (error) throw new Error(`读取体重记录失败：${error.message ?? ''}`)
  return rows<WeightLog>(data)
}

/** 与主端相同：最新一天的称重回写档案当前体重，不改热量预算。 */
async function syncCurrentWeightIfLatest(logDate: string, weightKg: number): Promise<Profile | null> {
  const { data, error } = await db('weight_logs')
    .select('log_date')
    .order('log_date', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) throw new Error(`读取最新体重失败：${error.message ?? ''}`)
  const latest = (data as { log_date?: string } | null)?.log_date
  if (!latest || logDate < latest) return null
  return saveProfile({ current_weight_kg: weightKg })
}

export async function saveWeight(logDate: string, weightKg: number, note?: string): Promise<Profile | null> {
  const { data: found, error: findErr } = await db('weight_logs')
    .select('id')
    .eq('log_date', logDate)
    .maybeSingle()
  if (findErr) throw new Error(`查询体重记录失败：${findErr.message ?? ''}`)
  const existing = found as { id?: number } | null

  if (existing?.id !== undefined) {
    const { data, error } = await db('weight_logs')
      .update({ weight_kg: weightKg, note: note ?? null })
      .eq('id', existing.id)
      .select()
    if (error) throw new Error(`更新体重失败：${error.message ?? ''}`)
    if (rows<WeightLog>(data).length === 0) throw new Error('更新失败：该记录不属于当前账号')
    bumpDataVersion()
    return syncCurrentWeightIfLatest(logDate, weightKg)
  }
  const { error } = await db('weight_logs').insert({ log_date: logDate, weight_kg: weightKg, note: note ?? null }).select()
  if (error) throw new Error(`保存体重失败：${error.message ?? ''}`)
  bumpDataVersion()
  return syncCurrentWeightIfLatest(logDate, weightKg)
}

/* ── 自定义食谱 ─────────────────────────────────────────────── */

export async function listRecipes(): Promise<Recipe[]> {
  const { data, error } = await db('recipes').select('*').order('updated_at', { ascending: false })
  if (error) throw new Error(`读取食谱失败：${error.message ?? ''}`)
  return rows<Recipe>(data).map((r) => ({ ...r, items: normalizeRecipeItems(r.items) }))
}

/** extra：0075 起套餐的说明 / 封面 / 公开意向（旧调用不传，沿用默认值） */
export async function saveRecipe(name: string, items: Recipe['items'], extra?: { note?: string; cover?: string; is_public?: boolean }): Promise<Recipe> {
  const { data, error } = await db('recipes')
    .insert({ name, items: items as unknown as Row, ...(extra ?? {}) })
    .select()
  if (error) throw new Error(`保存食谱失败：${error.message ?? ''}`)
  const created = rows<Recipe>(data)
  if (created.length === 0) throw new Error('保存食谱失败：服务器没有返回记录')
  return { ...created[0], items: normalizeRecipeItems(created[0].items) }
}

/* ── 我的食物：收藏 / 自定义食物 / 包装食品 / 菜肴（my_foods，0075）── */

export async function listMyFoods(kind?: MyFoodKind): Promise<MyFoodRecord[]> {
  let q = db('my_foods').select('*')
  if (kind) q = q.eq('kind', kind)
  const { data, error } = await q.order('created_at', { ascending: false })
  if (error) throw new Error(`读取我的食物失败：${error.message ?? ''}`)
  return rows<unknown>(data).map(normalizeMyFoodRow).filter((r): r is MyFoodRecord => r !== null)
}

export async function saveMyFood(kind: MyFoodKind, name: string, payload: Record<string, unknown>): Promise<MyFoodRecord> {
  const { data, error } = await db('my_foods')
    .insert({ kind, name: name.trim(), payload: payload as unknown as Row })
    .select()
  if (error) throw new Error(`保存我的食物失败：${error.message ?? ''}`)
  const created = rows<unknown>(data).map(normalizeMyFoodRow).filter((r): r is MyFoodRecord => r !== null)
  if (created.length === 0) throw new Error('保存我的食物失败：服务器没有返回记录')
  bumpDataVersion()
  return created[0]
}

export async function deleteMyFood(id: number): Promise<void> {
  const { data, error } = await db('my_foods').delete().eq('id', id).select()
  if (error) throw new Error(`删除失败：${error.message ?? ''}`)
  if (rows<unknown>(data).length === 0) throw new Error('删除失败：该记录不属于当前账号')
  bumpDataVersion()
}

/** 把改正后的一份食物写入我的食物。同名的单食物食谱会被更新，多食物食谱不动。 */
export async function rememberCorrectedFood(item: PersonalFoodItem): Promise<void> {
  const recipes = await listRecipes()
  const plan = planPersonalWrite(recipes, item)
  if (plan.action === 'update') {
    const { data, error } = await db('recipes')
      .update({ name: item.food_name, items: [item] as unknown as Row, updated_at: new Date().toISOString() })
      .eq('id', plan.id)
      .select()
    if (error) throw new Error(`写入我的食物失败：${error.message ?? ''}`)
    if (rows<Recipe>(data).length === 0) throw new Error('写入我的食物失败')
    return
  }
  await saveRecipe(item.food_name, [item])
}

export async function deleteRecipe(id: number): Promise<void> {
  const { data, error } = await db('recipes').delete().eq('id', id).select()
  if (error) throw new Error(`删除食谱失败：${error.message ?? ''}`)
  if (rows<Recipe>(data).length === 0) throw new Error('删除失败：该食谱不属于当前账号')
}

/** 食谱 items 在库里是 jsonb，读回时可能已是数组也可能还是字符串，这里归一化 */
function normalizeRecipeItems(items: unknown): Recipe['items'] {
  if (Array.isArray(items)) return items as Recipe['items']
  if (typeof items === 'string') {
    try {
      const parsed = JSON.parse(items)
      return Array.isArray(parsed) ? (parsed as Recipe['items']) : []
    } catch {
      return []
    }
  }
  return []
}

/* ── 积分 ─────────────────────────────────────────────────────── */

/**
 * 🔴 0040 性能修复：优先走服务端聚合 RPC honey_balance()（与主工程对齐），
 * 避免全量下载 honey_ledger 流水；RPC 不可用时回退旧全量路径。
 */
export async function getHoneyBalance(): Promise<HoneyBalance> {
  try {
    const { data, error } = await callRpc('honey_balance', {})
    if (!error) {
      const d = (Array.isArray(data) ? data[0] : data) as {
        balance?: number; total_earned?: number; total_spent?: number
      } | null
      if (d && typeof d === 'object' && 'balance' in d) {
        return {
          balance: Math.max(0, Number(d.balance) || 0),
          totalEarned: Number(d.total_earned) || 0,
          totalSpent: Number(d.total_spent) || 0,
        }
      }
    }
  } catch { /* RPC 不存在（0040 未应用）→ 走下方回退 */ }
  // 🔴 2026-11-17 修双扣：改用 @dbee/shared 的 FEFO 口径重算，
  //    不再用「排除过期正流水 + 纳入 expire 冲正」的旧循环（会双扣）。
  //    需 reason 字段以忽略物理冲正流水 reason='expire'。
  const { data, error } = await db('honey_ledger').select('amount, reason, expires_at, created_at, id')
  if (error) throw new Error(`读取积分失败：${error.message ?? ''}`)
  const rs = rows<{ amount: number; reason: string; expires_at: string | null; created_at?: string; id?: number }>(data)
  return computeHoneyBalance(rs, Date.now())
}

export type RedeemOutcome = { ok: boolean; message: string }

export async function redeemHoney(kind: 'pro1Day' | 'pro30Day' | 'ai1Scan'): Promise<RedeemOutcome> {
  try {
    const { data, error } = await callRpc('redeem_honey', { p_kind: kind })
    if (error) return { ok: false, message: error.message ?? '兑换失败，请稍后重试' }
    const v = Array.isArray(data) ? data[0] : data
    if (v === true || v === 'true' || v === 1 || v === '1') return { ok: true, message: '兑换成功' }
    return { ok: false, message: '兑换失败，请稍后重试' }
  } catch {
    return { ok: false, message: '兑换失败，请稍后重试' }
  }
}

/* ── 会员权益与 AI 用量 ─────────────────────────────────────── */

export async function getEntitlement(): Promise<Entitlement | null> {
  const { data, error } = await db('entitlements').select('*').maybeSingle()
  if (error) throw new Error(`读取会员信息失败：${error.message ?? ''}`)
  return (data as Entitlement | null) ?? null
}

export interface UsageRow {
  usage_date: string
  feature: string
  count: number
}

export async function getUsage(usageDate: string, feature: string): Promise<number> {
  const { data, error } = await db('ai_usage')
    .select('count')
    .eq('usage_date', usageDate)
    .eq('feature', feature)
    .maybeSingle()
  if (error) throw new Error(`读取用量失败：${error.message ?? ''}`)
  const row = data as { count?: number } | null
  return row?.count ?? 0
}

/**
 * 原子占用一次 AI 配额（走 consume_ai_quota RPC，多端并发不超发）。
 *
 * 🔴 fail-closed（2026-11-03 P0-B 修）：RPC 不可用时**拒绝**本次调用，返回
 * `allowed:false + degraded:true`。旧实现是回退「先读 count 再写 count+1」
 * （原 bumpUsage）后放行，有两宗罪：
 *   ① 绕过 consume_ai_quota 的服务端原子限制，并发下互相覆盖，免费额度形同虚设
 *      —— AI 调用有真实模型成本，fail-open 等于「数据库函数一出问题就免费无限用」；
 *   ② 0035 之后 authenticated 对 ai_usage 只有 SELECT（写只能走 RPC，见
 *      db/migrations/0035-security-and-integrity.sql:101-105），这条直写路径必然抛错，
 *      而旧代码把它 await 在 catch 里 → 症状是「识别功能静默失效，日志无痕」。
 * 故与主工程 src/lib/api.ts:417-447 同口径：一律拒绝，并用 degraded 让 UI 把
 * 「服务降级」与「额度用尽」区分开（前者不弹付费墙）。
 */
export async function consumeAiQuota(usageDate: string, feature: string, limit: number): Promise<QuotaResult> {
  try {
    const { data, error } = await callRpc('consume_ai_quota', {
      p_usage_date: usageDate,
      p_feature: feature,
      p_limit: limit,
      p_amount: 1,
    })
    if (error) throw new Error(`配额函数调用失败：${error.message ?? ''}`)
    const row = (Array.isArray(data) ? data[0] : data) as { allowed?: boolean; used?: number; remaining?: number } | null
    if (!row || typeof row.allowed !== 'boolean') throw new Error('配额函数返回格式异常')
    const used = Number(row.used ?? 0)
    return {
      allowed: row.allowed,
      used,
      remaining: Number.isFinite(Number(row.remaining)) ? Number(row.remaining) : Math.max(0, limit - used),
    }
  } catch (err) {
    // 尽力读一次用量，仅用于展示（读权限保留，不受 0035 REVOKE 影响）。
    // 读失败也不能放行 —— 一律拒绝，只是 used 退化为 0。
    const used = await getUsage(usageDate, feature).catch(() => 0)
    console.warn('[consumeAiQuota] 配额 RPC 不可用，已 fail-closed 拒绝本次调用', err)
    return { allowed: false, used, remaining: 0, degraded: true }
  }
}

/* ── 拍照额度（AI 识别前置）───────────────────────────────────── */

/**
 * 查询当前拍照额度（基础 + 未过期奖励）。
 *
 * 🔴 2026-11-03 P0-B 修：RPC 出错时旧实现**静默返回满额 FREE_DAILY_AI**，
 * 等于「额度服务一挂就告诉用户你还有 3 次」→ 绕过预检，用户点了拍照才在
 * consumePhotoQuota 处被拒（体验断裂），且展示与实际不符。
 * 现在出错返回全 0 + `degraded:true`，由 UI 区分「服务降级」与「额度用尽」。
 * 注：主工程此处是 throw（src/lib/api.ts:462-464），本端改返回 degraded 标记
 * 而不抛异常——小程序两个调用点（scan/checkin）都是 `Promise.all` 并发拉取，
 * 抛异常会让整屏数据（积分/权益/记录）一起进 catch 变空，代价大于收益；
 * 语义等价（都不放行、都让 UI 知道是降级）。
 */
export async function getPhotoQuota(): Promise<PhotoQuota> {
  const { data, error } = await callRpc('get_photo_quota', { p_base_limit: FREE_DAILY_AI })
  if (error) return { baseRemaining: 0, bonusRemaining: 0, totalRemaining: 0, degraded: true }
  const row = (Array.isArray(data) ? data[0] : data) as { base_remaining?: number; bonus_remaining?: number; total_remaining?: number } | null
  if (!row) return { baseRemaining: 0, bonusRemaining: 0, totalRemaining: 0, degraded: true }
  return {
    baseRemaining: Number(row.base_remaining ?? 0),
    bonusRemaining: Number(row.bonus_remaining ?? 0),
    totalRemaining: Number(row.total_remaining ?? 0),
  }
}

export interface QuotaResult {
  /** 是否成功占用到一次额度 */
  allowed: boolean
  /** 占用后的当日累计用量 */
  used: number
  /** 本周期剩余次数 */
  remaining: number
  /** 预占 token（识别失败退还时凭它精确释放；仅拍照额度返回，可空） */
  token?: string | null
  /**
   * true = 配额服务不可用（RPC 失败）导致的 fail-closed 拒绝，
   * 而非「今日额度已用尽」。UI 据此区分：额度用尽 → 引导升级；
   * 服务降级 → 提示「暂时不可用，请稍后重试」，不把基础设施故障说成用户该付费。
   * 语义与主工程 src/lib/api.ts:370-385 一致。
   */
  degraded?: boolean
}

/** 查询「当日成功拍照次数」（云端唯一真相源，跨设备一致） */
export async function getTodayPhotoCount(): Promise<number> {
  try {
    const { data, error } = await callRpc('get_today_photo_count', {})
    if (error) return 0
    const n = Number(Array.isArray(data) ? data[0] : data)
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0
  } catch {
    return 0
  }
}

/**
 * 原子占用一次「拍照识别」额度（识别失败由 releasePhotoQuota 退还）。
 *
 * 🔴 fail-closed + degraded 标记（2026-11-03 P0-B 修）：RPC 出错或返回格式异常时，
 * 旧实现只返回 `allowed:false`（不带 degraded）→ UI 无法区分「服务故障」与「额度用尽」，
 * 会把基础设施故障说成「你该付费了」并弹付费墙。现在两种拒绝都带 `degraded:true`。
 * 与主工程 src/lib/api.ts:495-520 同口径（主端是回退到同样 fail-closed 的 consumeAiQuota）。
 */
export async function consumePhotoQuota(): Promise<QuotaResult> {
  try {
    const { data, error } = await callRpc('consume_photo_quota', {
      p_usage_date: todayKey(),
      p_base_limit: FREE_DAILY_AI,
    })
    if (error) throw new Error(zh(error.message, '配额函数调用失败'))
    const row = (Array.isArray(data) ? data[0] : data) as { allowed?: boolean; token?: string; used?: number; remaining?: number } | null
    if (!row || typeof row.allowed !== 'boolean') throw new Error('配额函数返回格式异常')
    const used = Number(row.used ?? 0)
    return {
      allowed: row.allowed === true,
      used,
      remaining: Number.isFinite(Number(row.remaining)) ? Number(row.remaining) : Math.max(0, FREE_DAILY_AI - used),
      token: row.token ?? null,
    }
  } catch {
    // 🔴 2026-11-08 对齐主工程 src/lib/api.ts:517-520：RPC 不可用/格式异常时
    //    回退到基础额度 consume_ai_quota（无 token、奖励额度一并失效），
    //    而不是直接把异常抛穿到页面 catch。此前 mini 缺此回退，callRpc reject
    //    会让 scan 页 claim=null，下一次 LLM 请求必被网关 402 quota_not_claimed 拦住。
    //    consumeAiQuota 自身仍是 fail-closed，不会造成额度超发。
    return consumeAiQuota(todayKey(), SCAN_FEATURE, FREE_DAILY_AI)
  }
}

/**
 * 退还一次拍照额度（识别失败时调用，凭 consume 返回的 token 精确释放）。
 *
 * 🔴 返回退还结果（2026-11-03 P0-C）：旧签名返回 void 且吞掉 error，
 *   调用方无从判断是否真退成功 —— 而 UI 要对用户说「本次未消耗识别次数」，
 *   退还失败时这句话就是虚假承诺（付费墙也宣传「识别成功才扣次数」）。
 *   现在返回 true = 已退还；false = 无 token（无可退）或 RPC 报错。
 *   主工程此处仍是 void（src/lib/api.ts:524），本端加返回值属向后兼容的超集，
 *   不改任何既有调用行为。
 */
export async function releasePhotoQuota(token: string | null | undefined): Promise<boolean> {
  if (!token) return false
  try {
    const { error } = await callRpc('release_photo_quota', { p_token: token })
    if (error) {
      console.warn('[releasePhotoQuota] 退还失败', error.message)
      return false
    }
    return true
  } catch (err) {
    console.warn('[releasePhotoQuota] 退还异常', err)
    return false
  }
}

/** 发放拍照奖励额度（新手/连续打卡/积分兑换），grant_key 防重复 */
export async function grantPhotoBonus(
  source: 'newbie' | 'streak7' | 'honey',
  grantKey: string,
  amount: number,
  ttlDays = BONUS_TTL_DAYS,
): Promise<boolean> {
  try {
    const { data, error } = await callRpc('grant_photo_bonus', {
      p_source: source,
      p_grant_key: grantKey,
      p_amount: amount,
      p_ttl_days: ttlDays,
    })
    if (error) return false
    return (Array.isArray(data) ? data[0] : data) === true
  } catch {
    return false
  }
}

/* ── 邀请 / 积分 / 徽章 ─────────────────────────────────────── */

/** 生成 6 位邀请码（排除易混淆字符） */
function randomCode(len = 6): string {
  const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let out = ''
  for (let i = 0; i < len; i++) out += ALPHABET[Math.floor(Math.random() * ALPHABET.length)]
  return out
}

export async function getMyInviteCode(): Promise<string> {
  const existing = await db('invite_links').select('code').maybeSingle()
  const found = existing.data as { code?: string } | null
  if (found?.code) return found.code

  for (let attempt = 0; attempt < 3; attempt++) {
    const code = randomCode()
    const { data, error } = await db('invite_links').insert({ code }).select()
    if (!error) {
      const row = rows<{ code: string }>(data)[0]
      if (row?.code) return row.code
    }
  }
  throw new Error('生成邀请码失败，请重试')
}

export async function listInvitees(): Promise<{ code: string; invitees: number; settled: number }> {
  const code = await getMyInviteCode()
  try {
    const { data, error } = await callRpc('count_invitees', {})
    if (error) return { code, invitees: 0, settled: 0 }
    const stats = (Array.isArray(data) ? data[0] : data) as { invitees?: number; settled?: number } | null
    return {
      code,
      invitees: Number(stats?.invitees ?? 0) || 0,
      settled: Number(stats?.settled ?? 0) || 0,
    }
  } catch {
    return { code, invitees: 0, settled: 0 }
  }
}

/** 新用户注册后绑定邀请码（原子：绑定关系 + 双向发积分，见 bind_invite RPC） */
export async function bindInvite(code: string): Promise<'ok' | 'invalid' | 'self' | 'already' | 'throttled' | 'daily_limit'> {
  const normalized = code.trim().toUpperCase()
  if (!normalized) return 'invalid'

  try {
    const { data, error } = await callRpc('bind_invite', { p_code: normalized })
    if (error) return 'invalid'
    const status = (Array.isArray(data) ? data[0] : data) as string | null
    if (status === 'ok' || status === 'already' || status === 'self' || status === 'invalid' || status === 'throttled' || status === 'daily_limit') {
      return status
    }
    return 'invalid'
  } catch {
    return 'invalid'
  }
}

/** 受邀人 7 日打卡达标后结算双向奖励（走 settle_invite_checkin RPC，幂等） */
export async function settleInviteCheckin(): Promise<boolean> {
  try {
    const { data, error } = await callRpc('settle_invite_checkin', {})
    if (error) return false
    return (Array.isArray(data) ? data[0] : data) === true
  } catch {
    return false
  }
}

export async function listHoneyLedger(limit = 200): Promise<HoneyLedger[]> {
  const { data, error } = await db('honey_ledger')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limit)
  if (error) throw new Error(`读取积分流水失败：${error.message ?? ''}`)
  return rows<HoneyLedger>(data)
}

/** 发放积分（走 RPC 原子发放 + UNIQUE 防重复，返回是否实际发放） */
export async function grantHoney(reason: string, refId: string, amount: number, ttlDays = 365): Promise<boolean> {
  try {
    const { data, error } = await callRpc('grant_honey', {
      p_reason: reason,
      p_ref_id: refId,
      p_amount: amount,
      p_ttl_days: ttlDays,
    })
    if (error) return false
    return (Array.isArray(data) ? data[0] : data) === true
  } catch {
    return false
  }
}

/** 兑换码核销（SECURITY DEFINER，服务端校验，返回 ok/used/bad） */
export async function redeemByCode(code: string): Promise<'ok' | 'used' | 'bad'> {
  try {
    const { data, error } = await callRpc('redeem_by_code', { p_code: code })
    if (error) return 'bad'
    const r = (Array.isArray(data) ? data[0] : data) as string
    return r === 'ok' || r === 'used' ? r : 'bad'
  } catch {
    return 'bad'
  }
}

/** 解锁徽章（UNIQUE 防重复，返回是否实际解锁） */
export async function unlockBadge(badgeKey: string): Promise<boolean> {
  try {
    const { data, error } = await callRpc('unlock_badge', { p_badge_key: badgeKey })
    if (error) return false
    return (Array.isArray(data) ? data[0] : data) === true
  } catch {
    return false
  }
}

/** 删除当日最后一条饮食记录后收回打卡积分（防刷，幂等，SECURITY DEFINER） */
export async function refundCheckinHoney(logDate: string): Promise<boolean> {
  try {
    const { data, error } = await callRpc('refund_checkin_honey_by_date', { p_log_date: logDate })
    if (error) return false
    return (Array.isArray(data) ? data[0] : data) === true
  } catch {
    return false
  }
}

/** 撤销饮水后，若当日总量不再达标则收回 checkin_water 积分（防刷，幂等） */
export async function refundCheckinWater(logDate: string): Promise<boolean> {
  try {
    const { data, error } = await callRpc('refund_checkin_water_by_date', { p_log_date: logDate })
    if (error) return false
    return (Array.isArray(data) ? data[0] : data) === true
  } catch {
    return false
  }
}

/** 删除运动后，若当日已无运动记录则收回 checkin_exercise 积分（防刷，幂等） */
export async function refundCheckinExercise(logDate: string): Promise<boolean> {
  try {
    const { data, error } = await callRpc('refund_checkin_exercise_by_date', { p_log_date: logDate })
    if (error) return false
    return (Array.isArray(data) ? data[0] : data) === true
  } catch {
    return false
  }
}

export async function expireStaleHoney(): Promise<number> {
  try {
    const { data, error } = await callRpc('expire_stale_honey', {})
    if (error) return 0
    return Number(Array.isArray(data) ? data[0] : data) || 0
  } catch {
    return 0
  }
}

export async function listMyBadges(): Promise<Badge[]> {
  const { data, error } = await db('badges').select('*').order('unlocked_at', { ascending: false })
  if (error) throw new Error(`读取徽章失败：${error.message ?? ''}`)
  return rows<Badge>(data)
}

export interface BadgeStats {
  photo_count: number
  barcode_count: number
  recipe_count: number
  water_days: number
  exercise_count: number
  weight_lost: number
  invitees: number
  invite_settled: number
}

export async function getBadgeStats(): Promise<BadgeStats | null> {
  try {
    const { data, error } = await callRpc('badge_stats', {})
    if (error) return null
    const d = (Array.isArray(data) ? data[0] : data) as BadgeStats | null
    if (!d || typeof d !== 'object') return null
    return {
      photo_count: Number(d.photo_count) || 0,
      barcode_count: Number(d.barcode_count) || 0,
      recipe_count: Number(d.recipe_count) || 0,
      water_days: Number(d.water_days) || 0,
      exercise_count: Number(d.exercise_count) || 0,
      weight_lost: Number(d.weight_lost) || 0,
      invitees: Number(d.invitees) || 0,
      invite_settled: Number(d.invite_settled) || 0,
    }
  } catch {
    return null
  }
}

/* ── 数据导出与清理 ─────────────────────────────────────── */

export interface ExportBundle {
  app: string
  exported_at: string
  profile: Profile | null
  meal_entries: MealEntry[]
  weight_logs: WeightLog[]
  water_logs: unknown[]
  exercise_logs: unknown[]
  ai_usage: unknown[]
}

export async function exportAllData(): Promise<ExportBundle> {
  const { data, error } = await callRpc('export_user_bundle', {})
  if (error) throw new Error(zh(error.message, '导出失败'))
  const bundle = (Array.isArray(data) ? data[0] : data) as (ExportBundle & { ok?: boolean; code?: string }) | null
  if (!bundle || bundle.ok === false) {
    if (bundle?.code === 'pro_required') throw new Error('数据导出是 Pro 功能，升级后可随时打包带走全部记录。')
    throw new Error('导出失败')
  }
  return {
    app: bundle.app,
    exported_at: bundle.exported_at,
    profile: bundle.profile,
    meal_entries: rows<MealEntry>(bundle.meal_entries),
    weight_logs: rows<WeightLog>(bundle.weight_logs),
    water_logs: rows<unknown>(bundle.water_logs),
    exercise_logs: rows<unknown>(bundle.exercise_logs),
    ai_usage: rows<unknown>(bundle.ai_usage),
  }
}

/**
 * 永久删除当前账号（对齐主工程 src/lib/api.ts deleteAccount，0045 SECURITY DEFINER RPC）。
 *
 * 网关侧 PostgREST `delete_own_account` 在一个事务内删除 16 张业务表 + `app_users`
 * 身份行（apple_transactions 自 0056 起改为 owner_id 匿名化保留，以保住
 * transaction_id UNIQUE 幂等键），身份只取 `auth.uid()`，调用方无法指定删谁。
 * 小程序与主工程打同一网关、同一套 RPC，故无需改网关（A-5 纪律）。
 *
 * 🔴 成功后调用方只需清本地会话：绝不能再调 `clearAllRecords()` / `saveProfile()`，
 *    后者会 INSERT 出新的 profiles 档案 = 把刚删掉的账号又重建回来。
 */
export async function deleteAccount(): Promise<void> {
  const { error } = await callRpc('delete_own_account', { p_confirm: 'DELETE_MY_ACCOUNT' })
  if (error) throw new Error(`注销失败：${error.message ?? ''}`)
}

/** 清空全部记录（保留账号与身体档案）。按 id 分批删 */
export async function clearAllRecords(): Promise<void> {
  for (const table of ['meal_entries', 'meal_trash', 'weight_logs', 'water_logs', 'exercise_logs'] as const) {
    for (let guard = 0; guard < 500; guard++) {
      const { data, error } = await db(table).select('id').limit(500)
      if (error) {
        if (table === 'meal_trash' && /could not find|schema cache|does not exist/i.test(error.message || '')) break
        throw new Error(`清空记录失败：${error.message ?? ''}`)
      }
      const ids = rows<{ id: number }>(data).map((r) => r.id)
      if (ids.length === 0) break
      const { error: delErr } = await db(table).delete().in('id', ids).select()
      if (delErr) throw new Error(`清空记录失败：${delErr.message ?? ''}`)
    }
  }
}

/** 把全部饮食记录拼成 CSV 文本（UTF-8 BOM，Excel 直接打开不乱码） */
export function buildMealsCsv(meals: MealEntry[]): string {
  const csvCell = (v: unknown): string => {
    const s = v == null ? '' : String(v)
    if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`
    return s
  }
  const headers = ['日期', '餐次', '食物', '份量', '克数', '热量(kcal)', '蛋白质(g)', '碳水(g)', '脂肪(g)', '钠(mg)', '膳食纤维(g)', '添加糖(g)', '来源']
  const mealCn: Record<string, string> = { breakfast: '早餐', lunch: '午餐', dinner: '晚餐', snack: '加餐' }
  const lines: string[] = [headers.join(',')]
  for (const m of meals) {
    lines.push([
      m.log_date, mealCn[m.meal_type] ?? m.meal_type, m.food_name, m.quantity_text ?? '', m.grams ?? '',
      m.calories, m.protein_g, m.carb_g, m.fat_g, m.sodium_mg ?? '', m.fiber_g ?? '', m.added_sugar_g ?? '', m.source,
    ].map(csvCell).join(','))
  }
  return '\ufeff' + lines.join('\r\n')
}

/* ── 统一支付（订单 + 核销，走服务端 RPC）── */

/** 服务端下单返回的订单信息 */
export interface PaymentOrder {
  order_no: string
  product_id: string
  plan: 'pro' | 'lifetime'
  months: number | null
  amount_cents: number
  currency: string
}

/**
 * 🔴 2026-11-08 起「统一支付」在本端**已接线**（不再是预留死代码）：
 *   `./xpay.ts` 的 `buyProduct()` 会调 `createPaymentOrder(realProductId, 'wechat_xpay')`
 *   下单，再走网关 `/.cloud/payment/wechat/params` 取签名、`wx.requestVirtualPayment`
 *   拉起收银台，权益由服务端推送 / 查单落地（推模式，见 xpay.ts 文件头）。
 *
 *   `verifyPaymentOrder` 仍**不由客户端上传凭证**：0046 已把 `verify_payment_order`
 *   的 wechat_xpay 分支改成「查订单是否已 paid」语义，真正的验签与发放在网关，
 *   客户端回传的任何值都不作为信任依据（P1-D §二 决策 B）。本函数因此只作
 *   兼容保留，xpay 链路不调它。
 *
 *   售卖 UI 与法务口径由 `./xpayEnabled.ts` 的单一构建期开关同时驱动 ——
 *   未开时 legal.ts 保持「免费提供」，本函数虽存在但无任何调用点。
 */
export async function createPaymentOrder(
  productId: string,
  provider: 'apple' | 'google' | 'wechat' | 'wechat_xpay' | 'alipay',
): Promise<PaymentOrder> {
  const { data, error } = await callRpc('create_payment_order', {
    p_product_id: productId,
    p_provider: provider,
  })
  if (error) throw new Error(`创建订单失败：${error.message ?? ''}`)
  const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | null
  if (!row || row.error) throw new Error('创建订单失败')
  return {
    order_no: String(row.order_no),
    product_id: String(row.product_id),
    plan: row.plan as 'pro' | 'lifetime',
    months: row.months == null ? null : Number(row.months),
    amount_cents: Number(row.amount_cents),
    currency: String(row.currency),
  }
}

/** 核销订单（回传平台凭证，服务端幂等发权益） */
export async function verifyPaymentOrder(
  orderNo: string,
  providerTxnId: string,
  receipt: string,
): Promise<boolean> {
  try {
    const { data, error } = await callRpc('verify_payment_order', {
      p_order_no: orderNo,
      p_provider_txn_id: providerTxnId,
      p_receipt: receipt,
    })
    if (error) return false
    return (Array.isArray(data) ? data[0] : data) === true
  } catch {
    return false
  }
}
