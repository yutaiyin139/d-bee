import { cloud } from '../cloud'
import { publicConfig } from '../cloudConfig'
// 🔴 AIGC 导出标识的「服务提供者名称」单一真相源：只认 legal.ts 的 SITE.operator，
//   不在导出物里写死第二份公司名称（工商名称变更时会漏改一处 → 披露的责任主体
//   与实际运营方不一致）。见 buildAigcLabeling()。
import { SITE } from '../content/legal'
import type { Badge, Entitlement, ExerciseLog, HoneyBalance, HoneyLedger, InviteLink, MealEntry, MealSlim, Profile, Recipe, WaterLog, WeightLog } from '../types'
import { planPersonalWrite, normalizeMyFoodRow, outboxColumnMissing, outboxDuplicate, type PersonalFoodItem, type MyFoodKind, type MyFoodRecord } from '@dbee/shared'
import { BONUS_TTL_DAYS, FREE_DAILY_AI, SCAN_FEATURE, type MealEditPatch } from './entitlement'
import { zh } from './errmsg'
import { computeHoneyBalance } from './honeyLedger'
import { todayKey } from './nutrition'
import { roundTo } from './numfmt'
import { bumpDataVersion } from '../state/dataVersion'
import { createNativeFetch } from './originProxy'
import { verifyViaApppayGateway } from './payment/apppayClient'
import { platformName } from './platform'

/**
 * 云数据库访问封装。
 * 约定：owner_id 一律不传，由数据库 DEFAULT auth.uid() 填充，RLS 负责隔离。
 *
 * 关于下面的 `db()`：SDK 没有暴露数据库 schema 泛型，未经类型生成的链式查询会被
 * TypeScript 推成 never，导致每个调用点都要写断言。这里用一次受控的宽松类型收口，
 * 换取业务代码里干净的调用的同时，仍然保留方法名的拼写检查。
 */

interface QueryResult {
  data: unknown
  error: { message?: string } | null
}

type Row = Record<string, unknown>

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

function db(
  table: 'profiles' | 'meal_entries' | 'meal_trash' | 'weight_logs' | 'water_logs' | 'exercise_logs' | 'entitlements' | 'ai_usage' | 'recipes' | 'my_foods' | 'invite_links' | 'honey_ledger' | 'badges',
): QueryBuilder {
  return cloud.database.from(table) as unknown as QueryBuilder
}

function rows<T>(data: unknown): T[] {
  return Array.isArray(data) ? (data as T[]) : []
}

const PROFILE_WRITABLE = [
  'nickname', 'gender', 'age', 'height_cm', 'start_weight_kg', 'current_weight_kg',
  'target_weight_kg', 'activity_level', 'goal', 'weekly_rate_kg',
  'daily_calorie_target', 'protein_target_g', 'carb_target_g', 'fat_target_g',
  'barriers', 'plan_summary', 'onboarded',
  'health_connected', 'health_connected_at', 'health_vendor',
  'step_goal', 'ai_consented',
  'plan_started_at',
] as const

function pickProfileFields(patch: Partial<Profile>): Row {
  const out: Row = {}
  for (const k of PROFILE_WRITABLE) {
    if (k in patch) out[k] = (patch as Record<string, unknown>)[k]
  }
  return out
}

export async function getProfile(): Promise<Profile | null> {
  const { data, error } = await db('profiles').select('*').maybeSingle()
  if (error) throw new Error(zh(error.message, '读取档案失败'))
  return (data as Profile | null) ?? null
}

export async function saveProfile(patch: Partial<Profile>): Promise<Profile> {
  const fields = pickProfileFields(patch)
  const existing = await getProfile()

  if (!existing) {
    const { data, error } = await db('profiles').insert(fields).select()
    if (error) throw new Error(zh(error.message, '创建档案失败'))
    const created = rows<Profile>(data)
    if (created.length === 0) throw new Error('创建档案失败：服务器没有返回记录')
    return created[0]
  }

  if (existing.id === undefined) throw new Error('保存失败：档案缺少主键')

  const { data, error } = await db('profiles')
    .update({ ...fields, updated_at: new Date().toISOString() })
    .eq('id', existing.id)
    .select()
  if (error) throw new Error(zh(error.message, '保存档案失败'))
  const updated = rows<Profile>(data)
  if (updated.length === 0) throw new Error('保存失败：该档案不属于当前账号')
  return updated[0]
}

export async function listMealsByDate(logDate: string): Promise<MealEntry[]> {
  const { data, error } = await db('meal_entries')
    .select('*')
    .eq('log_date', logDate)
    .order('created_at', { ascending: true })
  if (error) throw new Error(zh(error.message, '读取记录失败'))
  return rows<MealEntry>(data)
}

/**
 * 按日期区间批量读取全字段（含首尾），用于报告营养分析。
 * 走 0049 list_meals_between：服务端按会员档截断窗口，不信客户端起止日。
 */
export async function listMealsBetween(startDate: string, endDate: string): Promise<MealEntry[]> {
  const { data, error } = await callRpc('list_meals_between', { p_start: startDate, p_end: endDate })
  if (error) throw new Error(zh(error.message, '读取记录失败'))
  return rows<MealEntry>(data)
}

/**
 * 首页专用的「窄窗口」读取（0040 性能修复）。
 *
 * 首页只需要两样东西：① 近半年「有记录的日期」集合（连续天数 + 热力图）；
 * ② 近 7 天每日热量（迷你趋势条）。此前用 listMealsBetween 拉 185 天 × **全字段**
 * （25 列，含 food_name / 营养素 / plan_summary 等），单用户半年记录可达上千行，
 * 首屏传输量与 JSON 解析成本都被无关字段放大了十几倍。
 *
 * 这里只投影 log_date + calories 两列（PostgREST 列裁剪），载荷降到原来的 ~1/10，
 * 且**仍然只有一次请求**（不额外增加往返）。
 * 报告页的营养素走 listReportMeals，只取计算用到的列，不拉照片和备注。
 */
export async function listLoggedMeals(startDate: string, endDate: string): Promise<MealSlim[]> {
  const { data, error } = await db('meal_entries')
    .select('log_date,calories')
    .gte('log_date', startDate)
    .lte('log_date', endDate)
    .order('log_date', { ascending: true })
  if (error) throw new Error(zh(error.message, '读取记录失败'))
  return rows<MealSlim>(data)
}

/** 报告页用的窄列。热量、三大营养素、餐次和菜名足够画近 7 天和近 30 天。 */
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
  if (error) throw new Error(zh(error.message, '读取记录失败'))
  return rows<ReportMealRow>(data)
}

/** 最近 N 天的记录，按时间倒序，用于「最近吃过」快捷复记 */
export async function listRecentMeals(days = 30, limit = 200): Promise<MealEntry[]> {
  const start = shiftDateISO(days)
  const { data, error } = await db('meal_entries')
    .select('*')
    .gte('log_date', start)
    .order('created_at', { ascending: false })
    .limit(limit)
  if (error) throw new Error(zh(error.message, '读取最近记录失败'))
  return rows<MealEntry>(data)
}

/** 返回 days 天前的 YYYY-MM-DD（本地时区） */
function shiftDateISO(days: number): string {
  const d = new Date()
  d.setDate(d.getDate() - days)
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${mm}-${dd}`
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

/** 带客户端编号写入。库还没有这一列时退回普通插入；编号已存在则视为成功。 */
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
  if (!mealRpcMissing(rpc.error.message)) throw new Error(zh(rpc.error.message, '删除失败'))
  const { data, error } = await db('meal_entries').delete().eq('id', id).select()
  if (error) throw new Error(zh(error.message, '删除失败'))
  if (rows<MealEntry>(data).length === 0) throw new Error('删除失败：该记录不属于当前账号')
  bumpDataVersion()
  return 'gone'
}

/** 回收站。函数还没上库时返回 null，调用方不要假装能恢复。 */
export async function listMealTrash(): Promise<MealEntry[] | null> {
  const rpc = await callRpc('list_meal_trash', {})
  if (rpc.error) {
    if (mealRpcMissing(rpc.error.message)) return null
    throw new Error(zh(rpc.error.message, '读取回收站失败'))
  }
  return rows<MealEntry>(rpc.data)
}

export async function restoreMeal(id: number): Promise<void> {
  const rpc = await callRpc('restore_meal_entry', { p_id: id })
  if (rpc.error) throw new Error(zh(rpc.error.message, '恢复失败'))
  bumpDataVersion()
}

/**
 * 原位编辑已保存的饮食记录：改份量（grams）。
 * 营养值按「每克」等比缩放，保留原记录的食物构成与来源，不重新走 AI。
 * 自律茄子坑 2 的解法 —— 竞品「提交后不能改份量」是本功能最直接的补位。
 */
export async function updateMealGrams(id: number, grams: number): Promise<MealEntry> {
  const { data: found, error: findErr } = await db('meal_entries')
    .select('*')
    .eq('id', id)
    .maybeSingle()
  if (findErr) throw new Error(zh(findErr.message, '读取记录失败'))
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
    calories: roundTo((Number(existing.calories) || 0) * scale, 0),
    protein_g: roundTo((Number(existing.protein_g) || 0) * scale, 2),
    carb_g: roundTo((Number(existing.carb_g) || 0) * scale, 2),
    fat_g: roundTo((Number(existing.fat_g) || 0) * scale, 2),
    sodium_mg: existing.sodium_mg != null ? roundTo((Number(existing.sodium_mg) || 0) * scale, 0) : null,
    fiber_g: existing.fiber_g != null ? roundTo((Number(existing.fiber_g) || 0) * scale, 2) : null,
    added_sugar_g: existing.added_sugar_g != null ? roundTo((Number(existing.added_sugar_g) || 0) * scale, 2) : null,
    // 🔴 禁止写入 updated_at：public.meal_entries 建表（0030）从未有这一列，也没有维护它的触发器。
    //    此前写它会让 PostgREST 返回 PGRST204「Could not find the 'updated_at' column of
    //    'meal_entries' in the schema cache」；errmsg.ts 把 "schema cache" 映射成
    //    「服务版本不匹配，请更新应用后重试」，四端「编辑份量」保存因此全部失败（2026-11-14 生产实证）。
  }

  const { data, error } = await db('meal_entries').update(patch).eq('id', id).select()
  if (error) throw new Error(zh(error.message, '修改失败'))
  const list = rows<MealEntry>(data)
  if (list.length === 0) throw new Error('修改失败：该记录不属于当前账号')
  bumpDataVersion()
  return list[0]
}

function mealRpcMissing(message: string | undefined): boolean {
  return /could not find the function/i.test(message || '')
}

/** 改正已保存的一餐。优先走服务端白名单；函数还没上库时退回同样的字段白名单。 */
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
    throw new Error(zh(rpc.error.message, '修改失败'))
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
  if (error) throw new Error(zh(error.message, '修改失败'))
  const list = rows<MealEntry>(data)
  if (list.length === 0) throw new Error('修改失败：该记录不属于当前账号')
  bumpDataVersion()
  return list[0]
}

export async function listWeightLogs(limit = 90): Promise<WeightLog[]> {
  const { data, error } = await db('weight_logs')
    .select('*')
    .order('log_date', { ascending: false })
    .limit(limit)
  if (error) throw new Error(zh(error.message, '读取体重记录失败'))
  return rows<WeightLog>(data)
}

/** 体重记录按日期升序，便于画曲线 */
export async function listWeightLogsAsc(limit = 365): Promise<WeightLog[]> {
  const list = await listWeightLogs(limit)
  return list.slice().reverse()
}

/** 报告曲线只取窗口内的日期和公斤数，不拉全年、也不拉备注。 */
export async function listWeightLogsBetween(startDate: string, endDate: string): Promise<WeightLog[]> {
  const { data, error } = await db('weight_logs')
    .select('log_date,weight_kg')
    .gte('log_date', startDate)
    .lte('log_date', endDate)
    .order('log_date', { ascending: true })
  if (error) throw new Error(zh(error.message, '读取体重记录失败'))
  return rows<WeightLog>(data)
}

/**
 * 记下的这一天若是最新的称重，把档案当前体重改成同一个数。
 * 只写 current_weight_kg，不改热量预算和食谱份量。
 * 改旧日期时档案保持最新那天的数。
 */
async function syncCurrentWeightIfLatest(logDate: string, weightKg: number): Promise<Profile | null> {
  const { data, error } = await db('weight_logs')
    .select('log_date')
    .order('log_date', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) throw new Error(zh(error.message, '读取最新体重失败'))
  const latest = (data as { log_date?: string } | null)?.log_date
  if (!latest || logDate < latest) return null
  return saveProfile({ current_weight_kg: weightKg })
}

export async function saveWeight(logDate: string, weightKg: number, note?: string): Promise<Profile | null> {
  const { data: found, error: findErr } = await db('weight_logs')
    .select('id')
    .eq('log_date', logDate)
    .maybeSingle()
  if (findErr) throw new Error(zh(findErr.message, '查询体重记录失败'))

  const existing = found as { id?: number } | null

  if (existing?.id !== undefined) {
    const { data, error } = await db('weight_logs')
      .update({ weight_kg: weightKg, note: note ?? null })
      .eq('id', existing.id)
      .select()
    if (error) throw new Error(zh(error.message, '更新体重失败'))
    if (rows<WeightLog>(data).length === 0) throw new Error('更新失败：该记录不属于当前账号')
    bumpDataVersion()
    return syncCurrentWeightIfLatest(logDate, weightKg)
  }

  const { error } = await db('weight_logs')
    .insert({ log_date: logDate, weight_kg: weightKg, note: note ?? null })
    .select()
  if (error) throw new Error(zh(error.message, '保存体重失败'))
  bumpDataVersion()
  return syncCurrentWeightIfLatest(logDate, weightKg)
}

/* ── 饮水 ── */

export async function listWaterByDate(logDate: string): Promise<WaterLog[]> {
  const { data, error } = await db('water_logs')
    .select('*')
    .eq('log_date', logDate)
    .order('created_at', { ascending: true })
  if (error) throw new Error(zh(error.message, '读取饮水记录失败'))
  return rows<WaterLog>(data)
}

/** 报告页区间查询：与单日读取共用表和 RLS，只投影聚合所需窄列。 */
export async function listWaterBetween(startDate: string, endDate: string): Promise<WaterLog[]> {
  const { data, error } = await db('water_logs')
    .select('log_date,amount_ml')
    .gte('log_date', startDate)
    .lte('log_date', endDate)
    .order('log_date', { ascending: true })
  if (error) throw new Error(zh(error.message, '读取饮水记录失败'))
  return rows<WaterLog>(data)
}

export async function addWater(logDate: string, amountMl: number): Promise<WaterLog[]> {
  const { error } = await db('water_logs').insert({ log_date: logDate, amount_ml: Math.round(amountMl) }).select()
  if (error) throw new Error(zh(error.message, '记录饮水失败'))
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
  throw new Error(zh(message, '记录饮水失败'))
}

/** 饮水支持撤销：删掉当天最后一杯 */
export async function undoLastWater(logDate: string): Promise<void> {
  const list = await listWaterByDate(logDate)
  const last = list[list.length - 1]
  if (!last?.id) return
  const { data, error } = await db('water_logs').delete().eq('id', last.id).select()
  if (error) throw new Error(zh(error.message, '撤销失败'))
  if (rows<WaterLog>(data).length === 0) throw new Error('撤销失败：该记录不属于当前账号')
  bumpDataVersion()
}

/* ── 运动 ── */

export async function listExerciseByDate(logDate: string): Promise<ExerciseLog[]> {
  const { data, error } = await db('exercise_logs')
    .select('*')
    .eq('log_date', logDate)
    .order('created_at', { ascending: true })
  if (error) throw new Error(zh(error.message, '读取运动记录失败'))
  return rows<ExerciseLog>(data)
}

export async function listExerciseBetween(startDate: string, endDate: string): Promise<ExerciseLog[]> {
  const { data, error } = await db('exercise_logs')
    .select('log_date,name,minutes,calories')
    .gte('log_date', startDate)
    .lte('log_date', endDate)
    .order('log_date', { ascending: true })
  if (error) throw new Error(zh(error.message, '读取运动记录失败'))
  return rows<ExerciseLog>(data)
}

export async function addExercise(log: Omit<ExerciseLog, 'id'>): Promise<ExerciseLog[]> {
  const { error } = await db('exercise_logs').insert(log as unknown as Row).select()
  if (error) throw new Error(zh(error.message, '记录运动失败'))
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
  throw new Error(zh(message, '记录运动失败'))
}

export async function deleteExercise(id: number, logDate: string): Promise<ExerciseLog[]> {
  const { data, error } = await db('exercise_logs').delete().eq('id', id).select()
  if (error) throw new Error(zh(error.message, '删除失败'))
  if (rows<ExerciseLog>(data).length === 0) throw new Error('删除失败：该记录不属于当前账号')
  bumpDataVersion()
  return listExerciseByDate(logDate)
}

/* ── 自定义食谱 ── */

export async function listRecipes(): Promise<Recipe[]> {
  const { data, error } = await db('recipes').select('*').order('updated_at', { ascending: false })
  if (error) throw new Error(zh(error.message, '读取食谱失败'))
  return rows<Recipe>(data).map((r) => ({ ...r, items: normalizeRecipeItems(r.items) }))
}

/** extra：0075 起套餐的说明 / 封面 / 公开意向（旧调用不传，沿用默认值） */
export async function saveRecipe(name: string, items: Recipe['items'], extra?: { note?: string; cover?: string; is_public?: boolean }): Promise<Recipe> {
  const { data, error } = await db('recipes')
    .insert({ name, items: items as unknown as Row, ...(extra ?? {}) })
    .select()
  if (error) throw new Error(zh(error.message, '保存食谱失败'))
  const created = rows<Recipe>(data)
  if (created.length === 0) throw new Error('保存食谱失败：服务器没有返回记录')
  return { ...created[0], items: normalizeRecipeItems(created[0].items) }
}

/* ── 我的食物：收藏 / 自定义食物 / 包装食品 / 菜肴（my_foods，0075）── */

export async function listMyFoods(kind?: MyFoodKind): Promise<MyFoodRecord[]> {
  let q = db('my_foods').select('*')
  if (kind) q = q.eq('kind', kind)
  const { data, error } = await q.order('created_at', { ascending: false })
  if (error) throw new Error(zh(error.message, '读取我的食物失败'))
  return rows<unknown>(data).map(normalizeMyFoodRow).filter((r): r is MyFoodRecord => r !== null)
}

export async function saveMyFood(kind: MyFoodKind, name: string, payload: Record<string, unknown>): Promise<MyFoodRecord> {
  const { data, error } = await db('my_foods')
    .insert({ kind, name: name.trim(), payload: payload as unknown as Row })
    .select()
  if (error) throw new Error(zh(error.message, '保存我的食物失败'))
  const created = rows<unknown>(data).map(normalizeMyFoodRow).filter((r): r is MyFoodRecord => r !== null)
  if (created.length === 0) throw new Error('保存我的食物失败：服务器没有返回记录')
  bumpDataVersion()
  return created[0]
}

export async function deleteMyFood(id: number): Promise<void> {
  const { data, error } = await db('my_foods').delete().eq('id', id).select()
  if (error) throw new Error(zh(error.message, '删除失败'))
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
    if (error) throw new Error(zh(error.message, '写入我的食物失败'))
    if (rows<Recipe>(data).length === 0) throw new Error('写入我的食物失败')
    return
  }
  await saveRecipe(item.food_name, [item])
}

export async function deleteRecipe(id: number): Promise<void> {
  const { data, error } = await db('recipes').delete().eq('id', id).select()
  if (error) throw new Error(zh(error.message, '删除食谱失败'))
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

/* ── 会员权益与 AI 用量 ── */

export async function getEntitlement(): Promise<Entitlement | null> {
  const { data, error } = await db('entitlements').select('*').maybeSingle()
  if (error) throw new Error(zh(error.message, '读取会员信息失败'))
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
  if (error) throw new Error(zh(error.message, '读取用量失败'))
  const row = data as { count?: number } | null
  return row?.count ?? 0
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
   */
  degraded?: boolean
}

interface QuotaRpcRow {
  allowed?: boolean
  used?: number
  remaining?: number
  token?: string | null
}

function callRpc(fn: string, args: Record<string, unknown>): PromiseLike<QueryResult> {
  return (cloud.database as unknown as {
    rpc: (name: string, params: Record<string, unknown>) => PromiseLike<QueryResult>
  }).rpc(fn, args)
}

/**
 * 原子占用一次 AI 配额。
 *
 * 走数据库函数 consume_ai_quota，在服务端一条语句内完成「判断是否超限 + 自增」，
 * 因此多设备 / 多标签页同时调用也不会超发（旧的「先读 count 再写 count+1」在并发下
 * 会互相覆盖，免费额度限制形同虚设）。
 *
 * 采用「先占后用」而不是「先用后记」：AI 请求一旦发出就已产生成本，即使用户中途
 * 关掉页面，这次占用也应保留；调用失败时由带 token 的 releasePhotoQuota 退还（拍照额度）。
 *
 * 🔴 fail-closed（2026-10-23 P0-2，配合 0035 收回 ai_usage 写权限）：
 *   旧实现是 RPC 失败后回退「先读 count 再写 count+1」（原 bumpUsage），
 *   有两个致命问题：
 *     ① 它绕过 consume_ai_quota 的服务端原子限制，并发下互相覆盖，
 *        免费额度形同虚设 —— 正是 0015 要封堵的东西，等于自己留了个后门；
 *     ② 0035 之后 authenticated 对 ai_usage 只有 SELECT，这条直写路径必然抛错，
 *        而外层 catch 已把它吞掉，症状是「识别功能静默失效，日志无痕」。
 *   现在改为：RPC 不可用 → 返回 allowed:false + degraded:true（拒绝服务），
 *   而不是 fail-open 放行。理由：AI 调用有真实成本，fail-open 等于
 *   「数据库函数一出问题就免费无限用」；而 consume_ai_quota 走网关 → PostgREST RPC，
 *   与主链路同生共死，它挂了业务本来就不可用。
 *   degraded 标志让 UI 能把「服务降级」与「额度用尽」区分开
 *   （见 LogSheet.guardAiQuota），不把基础设施故障说成用户该付费。
 */
export async function consumeAiQuota(usageDate: string, feature: string, limit: number): Promise<QuotaResult> {
  try {
    const { data, error } = await callRpc('consume_ai_quota', {
      p_usage_date: usageDate,
      p_feature: feature,
      p_limit: limit,
      p_amount: 1,
    })
    if (error) throw new Error(zh(error.message, '配额函数调用失败'))
    const row = (Array.isArray(data) ? data[0] : data) as QuotaRpcRow | null
    if (!row || typeof row.allowed !== 'boolean') throw new Error('配额函数返回格式异常')
    const used = Number(row.used ?? 0)
    return {
      allowed: row.allowed,
      used,
      remaining: Number.isFinite(Number(row.remaining)) ? Number(row.remaining) : Math.max(0, limit - used),
    }
  } catch (err) {
    // 尽力读一次用量，仅用于展示（读权限保留，不受 0035 REVOKE 影响）。
    // 读失败也不能放行 —— 一律拒绝，只是 remaining 退化为 0。
    const used = await getUsage(usageDate, feature).catch(() => 0)
    console.warn('[consumeAiQuota] 配额 RPC 不可用，已 fail-closed 拒绝本次调用', err)
    return { allowed: false, used, remaining: 0, degraded: true }
  }
}

/* ── 拍照额度（基础 3 次 + 奖励余额）── */

export interface PhotoQuota {
  /** 基础额度剩余（自然日重置） */
  baseRemaining: number
  /** 奖励额度剩余（带 7 天有效期） */
  bonusRemaining: number
  /** 总剩余 = 基础 + 奖励 */
  totalRemaining: number
}

/** 查询当前拍照额度（基础 + 未过期奖励） */
export async function getPhotoQuota(): Promise<PhotoQuota> {
  const { data, error } = await callRpc('get_photo_quota', { p_base_limit: FREE_DAILY_AI })
  if (error) throw new Error(zh(error.message, '读取额度失败'))
  const row = (Array.isArray(data) ? data[0] : data) as {
    base_remaining?: number
    bonus_remaining?: number
    total_remaining?: number
  } | null
  if (!row) return { baseRemaining: FREE_DAILY_AI, bonusRemaining: 0, totalRemaining: FREE_DAILY_AI }
  return {
    baseRemaining: Number(row.base_remaining ?? 0),
    bonusRemaining: Number(row.bonus_remaining ?? 0),
    totalRemaining: Number(row.total_remaining ?? 0),
  }
}

/**
 * 查询「当日成功拍照次数」（云端唯一真相源，跨设备一致）。
 * 统计 ai_quota_claims 中当日未释放（released_at IS NULL）的占用记录数；
 * 识别失败/重复会调 release 置 released_at，故不计入。
 * RPC 不可用时回退 0（阶梯提示降级为「不拦截」，安全边界仍由 DB 额度保证）。
 */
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
 * 原子占用一次「拍照识别」额度。
 * 先扣当天免费次数，免费用完再扣最早到期的赠送次数；识别失败由 releasePhotoQuota 退还。
 * 返回预占 token（releasePhotoQuota 凭它一次性精确释放）。
 */
export async function consumePhotoQuota(): Promise<QuotaResult> {
  try {
    const { data, error } = await callRpc('consume_photo_quota', {
      p_usage_date: todayKey(),
      p_base_limit: FREE_DAILY_AI,
    })
    if (error) throw new Error(zh(error.message, '配额函数调用失败'))
    const row = (Array.isArray(data) ? data[0] : data) as QuotaRpcRow | null
    if (!row || typeof row.allowed !== 'boolean') throw new Error('配额函数返回格式异常')
    const used = Number(row.used ?? 0)
    return {
      allowed: row.allowed,
      used,
      remaining: Number.isFinite(Number(row.remaining)) ? Number(row.remaining) : Math.max(0, FREE_DAILY_AI - used),
      token: row.token ?? null,
    }
  } catch {
    // 函数不可用回退：走基础额度的 consume_ai_quota（无 token，奖励额度一并失效，不阻断主流程）
    return consumeAiQuota(todayKey(), SCAN_FEATURE, FREE_DAILY_AI)
  }
}

/** 退还一次拍照额度（识别失败时调用，凭 consume 返回的 token 精确释放） */
export async function releasePhotoQuota(token: string | null): Promise<void> {
  if (!token) return
  await callRpc('release_photo_quota', { p_token: token })
}

/** 发放奖励额度（防重复领取靠数据库 UNIQUE 约束） */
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
    if (error) throw new Error(zh(error.message, '发放奖励失败'))
    return (Array.isArray(data) ? data[0] : data) === true
  } catch {
    return false
  }
}

/* ── 数据导出与清理 ── */

/**
 * 导出物里的「AI 生成合成内容」标识块。
 *
 * ## 为什么导出物也要标识
 *
 * 《人工智能生成合成内容标识办法》（2025-09-01 施行）第五条要求：提供生成合成内容
 * **下载、导出、复制**等功能的，应当在导出文件中添加显式标识；GB 45438-2025 进一步
 * 要求在文件元数据中写入「内容属性信息 + 服务提供者名称或编码 + 内容编号」等
 * 制作要素信息（即隐式标识）。
 *
 * 2026-09-15 国家网信办通报第 9 案（四川某科技公司小程序被责令下线）点名的三项中，
 * 第三项正是「未在提供导出功能时添加显式标识」。本应用确实踩在同一条事实上：
 *   · `meal_entries.ai_note`（0030-schema.sql:95，AI 生成的餐食点评）
 *   · `profile.plan_summary`（Onboarding.tsx:206，AI 生成的健康计划）
 * 二者都被 0049 的 `export_user_bundle()` 用 `json_agg(m)` **整行**导出，
 * 而改造前 `src/lib/share.ts` 只做裸 `JSON.stringify` → 导出物零标识。
 *
 * ## 三要素的当前完成度
 *
 * 🔴 **第三项「服务提供者编码」留空是有意的，不要「顺手补一个」**：该编码即
 * 生成合成服务的算法备案编号，本公司备案尚在办理中（见
 * `docs/AIGC合规-北京大模型登记与安全评估调研-2026-11-21.md`）。编造一个编号写进
 * 导出物 = 向用户与监管披露虚假信息，比留空严重得多。备案下证后，把编号填进
 * `@dbee/shared` 常量并在此引用即可（与 ICP_BEIAN_D_BEE_CN 同一套真相源纪律）。
 */
export interface AigcLabeling {
  /** 要素① 内容属性信息：声明本文件含 AI 生成合成内容 */
  content_property: string
  /** 要素② 服务提供者名称：与 legal.ts 的 SITE.operator 同源，不另写一份名称副本 */
  service_provider: string
  /**
   * 要素③ 服务提供者编码（算法备案号）。
   * 🔴 备案未下证前恒为 ''（空串而非省略该键：键缺失会让接收方以为本文件无需编码，
   * 空串才如实表达「该项待补」）。
   */
  service_provider_code: string
  /** 逐条 `ai_generated` 字段的判定口径，便于接收方复核而非只能盲信 */
  labeling_rule: string
  /** 本导出物中属于 AI 生成合成内容的字段清单（显式指明，避免「笼统声明」） */
  ai_generated_fields: string[]
}

/** 饮食记录的导出形态：数据库原行 + 逐条 AIGC 标识（**派生字段，不落库**） */
export type ExportMealEntry = MealEntry & { ai_generated: boolean }

/** 体重记录的导出形态：全部由用户手工录入，恒为非 AI 生成 */
export type ExportWeightLog = WeightLog & { ai_generated: boolean }

/**
 * 由既有 `source` 列判定一条饮食记录是否含 AI 生成合成内容。
 *
 * 🔴 **刻意不改数据库**：判定完全派生自 0030-schema.sql:93 已有的 `source` 列
 * （'photo' | 'text' | 'barcode' | 'manual'），不新增列、不写迁移。
 *
 * ## barcode 的口径与 LogSheet 的 isAiDraft 有一处**已知偏差**，此处从宽
 *
 * `source = 'barcode'` 实际覆盖两条来路（见 src/pages/LogSheet.tsx:191 的注释）：
 *   1. 扫码命中 Open Food Facts 商品库（fromPackaged）—— 第三方实测数据，**不是** AI 生成；
 *   2. 商品库查不到时拍包装、由视觉模型读营养表（identifyPackagedFood → toDraft）—— **是** AI 生成。
 * 界面上靠 `isAiDraft()` 的 `confidence !== undefined` 区分二者，但
 * **confidence 从未落库**（db/migrations/ 全库零命中该列）→ 导出侧无法从 source 复原这个区分。
 *
 * 两难之下选择**从宽（barcode 一律判为 AI 生成）**，理由：
 *   · 漏标 = 复现第 9 案被点名的违规事实，是本办法直接处罚的对象；
 *     多标 = 对商品库数据偏保守，属「过度谨慎的提示」，不构成对用户的不利陈述；
 *   · 与 legal.ts「四之一」向用户承诺的标识范围不冲突：该条承诺的是「AI 读取包装
 *     营养表产生的条目会标注」，从宽只是把商品库条目也一并标了，并未少标任何一条。
 * 要做到精确，需要把 provenance 或 confidence 持久化（改库），本轮明确不做。
 */
export function isAiGeneratedSource(source: unknown): boolean {
  return source === 'photo' || source === 'text' || source === 'barcode'
}

/** 逐条标识：给一行导出记录追加 `ai_generated` 布尔位（不改动原有字段） */
function markAiGenerated<T extends object>(row: T, aiGenerated: boolean): T & { ai_generated: boolean } {
  return { ...row, ai_generated: aiGenerated }
}

/**
 * 组装导出物的 AIGC 标识块。
 *
 * 单独抽成函数（而不是在 exportAllData 里内联字面量）是为了让护栏与测试能直接调用它
 * 断言三要素，不必去解析 JSON 字符串。
 */
export function buildAigcLabeling(): AigcLabeling {
  return {
    content_property:
      '本文件包含人工智能生成合成内容。其中的 AI 餐食点评、AI 健康计划，' +
      '以及标记为 ai_generated=true 的饮食记录行（含由 AI 识别/估算的食物名称与营养素数值），' +
      '均由大语言模型或视觉模型自动生成，可能存在误差，不构成医疗或营养建议，请核对后再作决定。',
    // 🔴 单一真相源：运营主体名称只认 legal.ts 的 SITE.operator（可用 VITE_SITE_OPERATOR 覆盖）。
    //   在此写死第二份「北京迪蜂科技有限公司」会在工商名称变更时漏改一处 →
    //   导出物披露的责任主体与实际运营方不一致。
    service_provider: SITE.operator,
    // 🔴 算法备案下证前保持空串，禁止填入任何未经核实的编号（见 AigcLabeling 注释）。
    service_provider_code: '',
    labeling_rule:
      'meal_entries[].ai_generated 由既有 source 列派生：photo / text / barcode 为 true，' +
      'manual 为 false。其中 barcode 含「扫码命中商品库」与「AI 读包装营养表」两条来路，' +
      '因 confidence 未落库无法区分，一律从宽判为 true。' +
      'weight_logs / water_logs / exercise_logs 均为用户手工录入，ai_generated 恒为 false。',
    ai_generated_fields: [
      'meal_entries[].ai_note',
      'meal_entries[].health_score',
      'meal_entries[].food_name（仅 ai_generated=true 的行）',
      'meal_entries[].calories/protein_g/carb_g/fat_g/sodium_mg/fiber_g/added_sugar_g（仅 ai_generated=true 的行，AI 估算值）',
      'profile.plan_summary',
    ],
  }
}

export interface ExportBundle {
  app: string
  exported_at: string
  /** AIGC 标识块（《标识办法》第五条 / GB 45438-2025 制作要素信息） */
  aigc_labeling: AigcLabeling
  profile: Profile | null
  meal_entries: ExportMealEntry[]
  weight_logs: ExportWeightLog[]
  water_logs: unknown[]
  exercise_logs: unknown[]
  /** AI 用量记录同样属于个人数据，一并导出以满足数据可携带权 */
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
    // 🔴 标识块一律本地重建，不透传服务端字段：0049 的 export_user_bundle() 不产出本键，
    //   且合规标识的口径必须由客户端单一真相源决定，不能依赖数据库函数同步维护。
    aigc_labeling: buildAigcLabeling(),
    profile: bundle.profile,
    meal_entries: rows<MealEntry>(bundle.meal_entries).map((m) => markAiGenerated(m, isAiGeneratedSource(m.source))),
    weight_logs: rows<WeightLog>(bundle.weight_logs).map((w) => markAiGenerated(w, false)),
    water_logs: rows<Record<string, unknown>>(bundle.water_logs).map((w) => markAiGenerated(w, false)),
    exercise_logs: rows<Record<string, unknown>>(bundle.exercise_logs).map((e) => markAiGenerated(e, false)),
    ai_usage: rows<unknown>(bundle.ai_usage),
  }
}

/** 清空全部记录（保留账号与身体档案）。按 id 分批删，避免无过滤 DELETE 的兼容性问题 */
/**
 * 永久删除当前账号（Apple Guideline 5.1.1(v) / PIPL 第 47 条删除权）。
 *
 * 走 0045 的 `delete_own_account` SECURITY DEFINER RPC，在**数据库一个事务内**
 * 删除 16 张业务表的全部行 + `app_users` 身份行（apple_transactions 自 0056 起改为
 * owner_id 匿名化保留，以保住 transaction_id UNIQUE 幂等键），因此：
 *   · 中间失败会整体回滚，不会留下「删了一半」的半成品账号；
 *   · 身份行删掉后，原手机号/邮箱可以重新注册，旧 JWT 的 sub 不再对应任何用户；
 *   · 函数只信 PostgREST 由已验签 JWT 注入的 `auth.uid()`，**不接受调用方指定删谁**，
 *     也不接受删别人的账号。
 *
 * 🔴 不要在此函数里再调 `clearAllRecords()` / `saveProfile()`：服务端已经删干净，
 *    前者会做无谓的空查询，后者会 **INSERT 出一条新的 profiles 档案**（等于把刚删掉的
 *    账号又重建回来）。删号成功后调用方只需 `onSignOut()` 清本地会话即可。
 *
 * `p_confirm` 是服务端的二次闸门（不信任前端确认 UI），值由本函数统一提供。
 */
export async function deleteAccount(): Promise<void> {
  const { error } = await callRpc('delete_own_account', { p_confirm: 'DELETE_MY_ACCOUNT' })
  if (error) throw new Error(zh(error.message, '注销失败，请重试'))
}

/**
 * 清空当前账号的全部饮食 / 体重 / 饮水 / 运动记录（**保留账号与身体档案**）。
 *
 * 与 `deleteAccount()` 的区别：这里只删记录表和回收站，不碰 `app_users`，
 * 是「我的 → 清空全部记录」那个常规入口，不是账号注销。
 */
export async function clearAllRecords(): Promise<void> {
  for (const table of ['meal_entries', 'meal_trash', 'weight_logs', 'water_logs', 'exercise_logs'] as const) {
    for (let guard = 0; guard < 500; guard++) {
      const { data, error } = await db(table).select('id').limit(500)
      if (error) {
        if (table === 'meal_trash' && /could not find|schema cache|does not exist/i.test(error.message || '')) break
        throw new Error(zh(error.message, '清空记录失败'))
      }
      const ids = rows<{ id: number }>(data).map((r) => r.id)
      if (ids.length === 0) break
      const { error: delErr } = await db(table).delete().in('id', ids).select()
      if (delErr) throw new Error(zh(delErr.message, '清空记录失败'))
    }
  }
}

/* ── 饮食记录 CSV 导出 ── */

function csvCell(v: unknown): string {
  const s = v == null ? '' : String(v)
  // Excel 兼容：含逗号/引号/换行的字段加引号包裹
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`
  return s
}

const CSV_HEADERS = [
  '日期', '餐次', '食物', '份量', '克数', '热量(kcal)',
  '蛋白质(g)', '碳水(g)', '脂肪(g)', '钠(mg)', '膳食纤维(g)', '添加糖(g)', '来源',
] as const

const MEAL_CN: Record<string, string> = {
  breakfast: '早餐', lunch: '午餐', dinner: '晚餐', snack: '加餐',
}

/** 把全部饮食记录拼成 CSV 文本（UTF-8 BOM，Excel 直接打开不乱码） */
export function buildMealsCsv(meals: MealEntry[]): string {
  const lines: string[] = [CSV_HEADERS.join(',')]
  for (const m of meals) {
    lines.push(
      [
        m.log_date,
        MEAL_CN[m.meal_type] ?? m.meal_type,
        m.food_name,
        m.quantity_text ?? '',
        m.grams ?? '',
        m.calories,
        m.protein_g,
        m.carb_g,
        m.fat_g,
        m.sodium_mg ?? '',
        m.fiber_g ?? '',
        m.added_sugar_g ?? '',
        m.source,
      ]
        .map(csvCell)
        .join(','),
    )
  }
  return '\ufeff' + lines.join('\r\n')
}

/* ── 邀约拉新 + 蜜糖积分 + 成就徽章 ── */

/** 生成 6 位邀请码（大小写字母+数字，排除易混淆字符） */
function randomCode(len = 6): string {
  const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let out = ''
  for (let i = 0; i < len; i++) out += ALPHABET[Math.floor(Math.random() * ALPHABET.length)]
  return out
}

/** 获取我的邀请码；不存在则创建（一人一码，UNIQUE 约束兜底并发） */
export async function getMyInviteCode(): Promise<string> {
  const existing = await db('invite_links').select('code').maybeSingle()
  const found = existing.data as { code?: string } | null
  if (found?.code) return found.code

  // 最多重试 3 次，撞码则换码重试（UNIQUE(code) 会拒绝重复）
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

/** 邀请记录：我的邀请码 + 已绑定好友数 + 达标好友数（SECURITY DEFINER 统计） */
export async function listInvitees(): Promise<{ code: string; invitees: number; settled: number }> {
  const code = await getMyInviteCode()
  try {
    const { data, error } = await callRpc('count_invitees', {})
    if (error) return { code, invitees: 0, settled: 0 }
    const stats = (Array.isArray(data) ? data[0] : data) as
      | { invitees?: number; settled?: number }
      | null
    return {
      code,
      invitees: Number(stats?.invitees ?? 0) || 0,
      settled: Number(stats?.settled ?? 0) || 0,
    }
  } catch {
    return { code, invitees: 0, settled: 0 }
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

/**
 * 读取我的积分余额（未过期入账 − 未过期消耗）。
 *
 * 🔴 0040 性能修复：优先走服务端聚合 RPC honey_balance()——旧实现把
 * honey_ledger 自己名下**全部流水**拉到客户端逐行求和（流水只增不减，
 * 重度用户一年 1500+ 行，每次进首页/积分页都全量下载）。RPC 版在库内
 * 一条聚合 SQL 算完，载荷 1 行 json，口径与旧实现逐字一致（见迁移 0040）。
 * 0040 尚未应用的库会 RPC 报错 → 回退旧全量路径（行为不变，功能不中断）。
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
  // 回退：旧全量路径（RPC 不可用时的兜底）。
  // 🔴 2026-11-17 修双扣：改用 @dbee/shared 的 FEFO 口径重算，
  //    不再用「排除过期正流水 + 纳入 expire 冲正」的旧循环（会双扣）。
  //    需 reason 字段以忽略物理冲正流水 reason='expire'。
  const { data, error } = await db('honey_ledger')
    .select('amount, reason, expires_at, created_at, id')
  if (error) throw new Error(zh(error.message, '读取积分失败'))
  const rows_ = rows<{ amount: number; reason: string; expires_at: string | null; created_at?: string; id?: number }>(data)
  return computeHoneyBalance(rows_, Date.now())
}

/** 读取积分流水（倒序，最多 200 条） */
export async function listHoneyLedger(limit = 200): Promise<HoneyLedger[]> {
  const { data, error } = await db('honey_ledger')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limit)
  if (error) throw new Error(zh(error.message, '读取积分流水失败'))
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

/** 结算已过期积分（记 expire 负流水，返回失效笔数，幂等） */
export async function expireStaleHoney(): Promise<number> {
  try {
    const { data, error } = await callRpc('expire_stale_honey', {})
    if (error) return 0
    const n = Array.isArray(data) ? data[0] : data
    return Number(n) || 0
  } catch {
    return 0
  }
}

/** 徽章统计快照（badge_stats RPC，SECURITY DEFINER，一次返回全部徽章所需计数） */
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

/** 读取我已解锁的徽章 */
export async function listMyBadges(): Promise<Badge[]> {
  const { data, error } = await db('badges').select('*').order('unlocked_at', { ascending: false })
  if (error) throw new Error(zh(error.message, '读取徽章失败'))
  return rows<Badge>(data)
}

/** 积分兑换结果（走 RPC 原子扣积分 + 发权益） */
export interface RedeemOutcome {
  ok: boolean
  /** 可直接展示的提示文案 */
  message: string
}

export async function redeemHoney(kind: 'pro1Day' | 'pro30Day' | 'ai1Scan'): Promise<RedeemOutcome> {
  try {
    const { data, error } = await callRpc('redeem_honey', { p_kind: kind })
    if (error) {
      // 透传后端/网络错误，让用户知道是「登录过期」还是「网络异常」，而非笼统「兑换失败」
      return { ok: false, message: zh(error.message, '兑换失败，请稍后重试') }
    }
    const v = Array.isArray(data) ? data[0] : data
    if (v === true || v === 'true' || v === 1 || v === '1') {
      return { ok: true, message: '兑换成功' }
    }
    return { ok: false, message: '兑换失败，请稍后重试' }
  } catch {
    return { ok: false, message: '兑换失败，请稍后重试' }
  }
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

/** 创建支付订单（服务端查价，客户端只传 product_id + provider） */
export async function createPaymentOrder(
  productId: string,
  provider: 'apple' | 'google' | 'wechat' | 'alipay',
): Promise<PaymentOrder> {
  const { data, error } = await callRpc('create_payment_order', {
    p_product_id: productId,
    p_provider: provider,
  })
  if (error) throw new Error(zh(error.message, '创建订单失败'))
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
  expectedOwnerId?: string,
): Promise<boolean> {
  // iOS + 自托管网关：优先走网关的 Apple 验签端点（server/lib/iap.mjs）。
  // 数据库 RPC 的 apple 分支是 TODO 空实现（0029 pg_net 方案已作废，
  // 10-22 决策 #6：验签落在 Node 网关），不回退到另一次会话读取。
  if (platformName() === 'ios') {
    return (await verifyViaGateway(orderNo, providerTxnId, receipt, expectedOwnerId)) === true
  }
  // Android + 自托管网关：走 apppay 查单端点（server/lib/apppay.mjs）。
  // 数据库 RPC 的 wechat/alipay 分支在 0047 改为「查单」语义：paid 由服务端
  // 验签回调写入，RPC 只回状态，对未结算恒 false，故客户端直调 RPC 拿不到真值，
  // 必须走网关（网关会外呼平台查单并补发权益）。与 iOS 分支同构。
  if (platformName() === 'android') {
    const gw = await verifyViaApppayGateway(orderNo)
    if (gw !== null) return gw
    // gw === null：网关端点不存在/未配置（旧网关、503）→ 回退 RPC（此时恒 false，
    // 保持未实装态的旧行为，绝不谎报成功）
  }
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

/**
 * 走自托管网关的 Apple 验签核销。
 *
 * 返回值语义：
 *   · true / false —— 网关明确给出了核销结果（成功 / 业务性失败如 bundle 不符、
 *     交易被他人核销、Apple 状态码异常），调用方直接采信。
 *   · null —— 网关通道本身不可用（端点 404/405 = 旧版网关；503 = 未配
 *     APPLE_BUNDLE_ID；网络/鉴权异常），交易留待重试。
 *
 * 端点契约（server/lib/iap.mjs）：
 *   POST {endpoint}/.cloud/payment/apple/verify
 *   Bearer = 会话 access_token（网关用 JWT_SECRET 验签，sub 即权益归属人）
 *   body { receipt, order_no?, provider_txn_id? }
 *   receipt 为 StoreKit 2 的 jwsRepresentation，或旧版 base64 收据文件
 *   200 { settled:true, duplicate, plan, pro_until, transaction_id }
 *   4xx CloudError 形状 { message, error }
 */
async function verifyViaGateway(
  orderNo: string,
  providerTxnId: string,
  receipt: string,
  expectedOwnerId?: string,
): Promise<boolean | null> {
  try {
    const { data: session } = await cloud.auth.getSession()
    const accessToken = session?.accessToken
    if (!accessToken) return null
    // 比对与发请求使用同一次会话快照，避免前一次核对后切号、凭证却发到新账号。
    if (expectedOwnerId && session.user?.id !== expectedOwnerId) return false

    // 原生端 WebView 的 fetch 会被 CORS/Origin 校验拦住，须走 originProxy
    // 插件在原生层转发（与 cloud.ts 注入 SDK 的同一实现）；Web 端返回
    // undefined → 用全局 fetch（同源经 nginx，无跨域）。
    const doFetch = createNativeFetch() ?? fetch
    const resp = await doFetch(`${publicConfig.endpoint}/.cloud/payment/apple/verify`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        receipt,
        order_no: orderNo,
        provider_txn_id: providerTxnId,
      }),
    })

    // 网关通道不可用，保留交易待重试。
    if (resp.status === 404 || resp.status === 405 || resp.status === 503) return null

    if (resp.ok) {
      const body = (await resp.json().catch(() => null)) as { settled?: boolean; transaction_id?: string } | null
      return body?.settled === true && body.transaction_id === providerTxnId
    }
    // 其余 4xx/5xx：网关明确拒绝（402 验签失败 / 409 重放 / 502 Apple 不可达）
    return false
  } catch {
    // 网络层异常（插件缺失、DNS、超时）→ 交易留待重试。
    return null
  }
}
