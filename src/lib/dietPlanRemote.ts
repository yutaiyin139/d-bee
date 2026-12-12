import {
  dietPlanCanStart, dietPlanDayIndex, dietPlanPauseDayIndex, dietPlanResumeStartOn,
  type DietDay, type DietFood, type DietPlan, type DietPlanRun, type DietPlanRunStatus,
} from '@dbee/shared'
import { cloud } from '../cloud'
import { todayKey } from './nutrition'

interface QueryResult {
  data: unknown
  error: { message?: string } | null
}

interface QueryBuilder extends PromiseLike<QueryResult> {
  select(columns?: string): QueryBuilder
  insert(values: Record<string, unknown> | Record<string, unknown>[]): QueryBuilder
  update(values: Record<string, unknown>): QueryBuilder
  eq(column: string, value: unknown): QueryBuilder
  in(column: string, values: unknown[]): QueryBuilder
  order(column: string, options?: { ascending?: boolean }): QueryBuilder
  maybeSingle(): Promise<QueryResult>
}

function from(table: 'diet_foods' | 'diet_plan_templates' | 'diet_plan_runs'): QueryBuilder {
  return cloud.database.from(table) as unknown as QueryBuilder
}

function fail(error: { message?: string } | null, fallback: string): never {
  throw new Error(error?.message || fallback)
}

export interface DietCatalog {
  foods: DietFood[]
  plans: DietPlan[]
  featuredIds: string[]
}

function asFood(row: Record<string, unknown>): DietFood {
  const units = Array.isArray(row.units) ? row.units.map(String) : []
  return {
    id: String(row.id),
    name: String(row.name),
    kcal: Number(row.kcal),
    protein: Number(row.protein),
    carbs: Number(row.carbs),
    fat: Number(row.fat),
    serve: String(row.serve),
    units,
  }
}

function asPlan(row: Record<string, unknown>): DietPlan {
  return {
    id: String(row.id),
    title: String(row.title),
    desc: String(row.description),
    days: Number(row.days),
    daily: Number(row.stated_daily_kcal),
    expected: String(row.expected_label ?? ''),
    tag: String(row.tag),
    cat: String(row.category),
    evidence: String(row.evidence),
    image: String(row.image_url ?? ''),
    marks: Array.isArray(row.marks) ? row.marks.map((mark) => (mark == null ? null : String(mark))) : [],
    meals: (Array.isArray(row.meals) ? row.meals : []) as DietDay[],
  }
}

function asRun(row: Record<string, unknown> | null): DietPlanRun | null {
  if (!row || typeof row.snapshot !== 'object' || row.snapshot == null) return null
  const startedOn = String(row.started_on).slice(0, 10)
  const status = (row.status === 'paused' || row.status === 'ended') ? row.status : 'active'
  const pausedDayIndex = row.paused_day_index == null ? null : Number(row.paused_day_index)
  return {
    id: Number(row.id),
    startedOn,
    status: status as DietPlanRunStatus,
    pausedDayIndex: Number.isInteger(pausedDayIndex) ? pausedDayIndex : null,
    plan: row.snapshot as DietPlan,
  }
}

export async function fetchDietCatalog(): Promise<DietCatalog> {
  // 🔴 性能优化：foods 与 plans 两个查询并行，消除串行往返（计划页首屏加载慢的主因之一）。
  const foodsP = from('diet_foods').select('id,name,kcal,protein,carbs,fat,serve,units').order('id')
  const plansP = from('diet_plan_templates')
    .select('id,title,description,days,stated_daily_kcal,expected_label,tag,category,evidence,marks,meals,featured,sort_order,image_url')
    .order('sort_order')
  const [foodsRes, plansRes] = await Promise.all([foodsP, plansP])
  if (foodsRes.error) fail(foodsRes.error, '读取食物库失败')
  if (plansRes.error) fail(plansRes.error, '读取计划目录失败')
  const foodRows = Array.isArray(foodsRes.data) ? foodsRes.data as Record<string, unknown>[] : []
  const planRows = Array.isArray(plansRes.data) ? plansRes.data as Record<string, unknown>[] : []
  return {
    foods: foodRows.map(asFood),
    plans: planRows.map(asPlan),
    featuredIds: planRows.filter((row) => row.featured === true).map((row) => String(row.id)),
  }
}

export async function fetchActiveDietRun(): Promise<DietPlanRun | null> {
  const res = await from('diet_plan_runs').select('id,started_on,snapshot,status,paused_day_index').eq('status', 'active').maybeSingle()
  if (res.error) fail(res.error, '读取正在执行的计划失败')
  const run = asRun(res.data as Record<string, unknown> | null)
  if (!run) return null
  const placed = dietPlanDayIndex(run.startedOn, todayKey(), run.plan.days)
  if (placed?.state !== 'after') return run
  try { await endDietRun(run.id) } catch { /* 下次打开再结束 */ }
  return null
}

export async function fetchPausedRuns(): Promise<DietPlanRun[]> {
  const res = await from('diet_plan_runs').select('id,started_on,snapshot,status,paused_day_index').eq('status', 'paused').order('updated_at', { ascending: false })
  if (res.error) fail(res.error, '读取已暂停的计划失败')
  const rows = Array.isArray(res.data) ? res.data as Record<string, unknown>[] : []
  return rows.map(asRun).filter((run): run is DietPlanRun => run != null)
}

/** 未结束计划总数（active + paused）。业务规则：同时最多 2 个，启动第 3 个前须先结束一个。 */
export async function countOpenRuns(): Promise<number> {
  const res = await from('diet_plan_runs').select('status').in('status', ['active', 'paused'])
  if (res.error) fail(res.error, '读取计划数量失败')
  return Array.isArray(res.data) ? res.data.length : 0
}

async function insertActiveRun(plan: DietPlan): Promise<DietPlanRun> {
  const startedOn = todayKey()
  const inserted = await from('diet_plan_runs').insert({
    template_id: plan.id === 'custom' ? null : plan.id,
    started_on: startedOn,
    status: 'active',
    snapshot: plan,
  }).select('id,started_on,snapshot,status,paused_day_index')
  if (inserted.error) fail(inserted.error, '开始计划失败')
  const row = Array.isArray(inserted.data) ? inserted.data[0] as Record<string, unknown> : null
  const run = asRun(row)
  if (!run) throw new Error('开始计划后没有读回记录')
  return run
}

export async function startDietRun(plan: DietPlan, mode: 'pause' | 'end' = 'pause'): Promise<DietPlanRun> {
  // 🔴 计划数量上限：同时最多 2 个未结束计划（active + paused），启动第 3 个前须先结束一个。
  //    mode='pause' 会把旧 active 挤成 paused（名额不释放，+1）；mode='end' 会结束旧 active（释放名额，持平）。
  const openCount = await countOpenRuns()
  if (!dietPlanCanStart(openCount, mode)) {
    throw new Error('同时最多保留 2 份计划。请先结束一份，再开始新的。')
  }
  // 🔴 并发竞态防护：清理旧 active 与插入新 active 是两步非原子操作，
  //    双击「开始执行」时两次 INSERT 会撞 diet_plan_runs_one_active 唯一索引。
  //    策略：先按 mode 清理一次 → 尝试插入 → 若仍撞唯一约束（并发窗口），
  //    再无条件清理一次后重试，确保插入前 active 一定已被清空。
  const cleanup = async () => {
    if (mode === 'pause') {
      const paused = await pauseActiveDietRun()
      if (paused.error) fail(paused.error, '暂停上一份计划失败')
    } else {
      const ended = await from('diet_plan_runs').update({
        status: 'ended',
        updated_at: new Date().toISOString(),
      }).eq('status', 'active')
      if (ended.error) fail(ended.error, '结束上一份计划失败')
    }
  }
  await cleanup()
  try {
    return await insertActiveRun(plan)
  } catch (err) {
    // 并发兜底：再清理一次后重试（duplicate key 意味着仍有残留 active）
    await cleanup()
    return await insertActiveRun(plan)
  }
}

export async function pauseDietRun(id: number): Promise<void> {
  const res = await from('diet_plan_runs').select('id,started_on,snapshot,status,paused_day_index').eq('id', id).maybeSingle()
  if (res.error) fail(res.error, '读取计划失败')
  const run = asRun(res.data as Record<string, unknown> | null)
  if (!run) throw new Error('计划不存在')
  if (run.status !== 'active') return
  const index = dietPlanPauseDayIndex(run.startedOn, todayKey(), run.plan.days)
  if (index == null) {
    await endDietRun(id)
    return
  }
  const updated = await from('diet_plan_runs').update({
    status: 'paused',
    paused_day_index: index,
    updated_at: new Date().toISOString(),
  }).eq('id', id)
  if (updated.error) fail(updated.error, '暂停计划失败')
}

export async function resumeDietRun(id: number): Promise<DietPlanRun> {
  const res = await from('diet_plan_runs').select('id,started_on,snapshot,status,paused_day_index').eq('id', id).maybeSingle()
  if (res.error) fail(res.error, '读取计划失败')
  const run = asRun(res.data as Record<string, unknown> | null)
  if (!run) throw new Error('计划不存在')
  if (run.status !== 'paused') throw new Error('该计划不是暂停状态')
  const index = run.pausedDayIndex ?? 0
  const newStart = dietPlanResumeStartOn(todayKey(), index)
  if (newStart == null) throw new Error('恢复日期计算失败')
  const apply = async () => {
    // 恢复前必须先清掉当前 active（否则恢复出来的 active 会撞唯一索引）
    const paused = await pauseActiveDietRun()
    if (paused.error) fail(paused.error, '暂停当前计划失败')
    const updated = await from('diet_plan_runs').update({
      status: 'active',
      started_on: newStart,
      paused_day_index: null,
      updated_at: new Date().toISOString(),
    }).eq('id', id).select('id,started_on,snapshot,status,paused_day_index')
    if (updated.error) fail(updated.error, '恢复计划失败')
    const row = Array.isArray(updated.data) ? updated.data[0] as Record<string, unknown> : null
    const restored = asRun(row)
    if (!restored) throw new Error('恢复计划后没有读回记录')
    return restored
  }
  try {
    return await apply()
  } catch (err) {
    // 并发兜底：清一次残留 active 后重试
    await pauseActiveDietRun()
    return await apply()
  }
}

async function pauseActiveDietRun(): Promise<QueryResult> {
  const activeRes = await from('diet_plan_runs').select('id,started_on,snapshot,status,paused_day_index').eq('status', 'active').maybeSingle()
  if (activeRes.error) return activeRes
  const active = asRun(activeRes.data as Record<string, unknown> | null)
  if (!active) return { data: null, error: null }
  const index = dietPlanPauseDayIndex(active.startedOn, todayKey(), active.plan.days)
  if (index == null) {
    return from('diet_plan_runs').update({ status: 'ended', updated_at: new Date().toISOString() }).eq('id', active.id)
  }
  return from('diet_plan_runs').update({
    status: 'paused',
    paused_day_index: index,
    updated_at: new Date().toISOString(),
  }).eq('id', active.id)
}

export async function saveDietRunSnapshot(plan: DietPlan): Promise<void> {
  const res = await from('diet_plan_runs').update({
    snapshot: plan,
    updated_at: new Date().toISOString(),
  }).eq('status', 'active')
  if (res.error) fail(res.error, '保存计划修改失败')
}

export async function endDietRun(id?: number): Promise<void> {
  const q = from('diet_plan_runs').update({
    status: 'ended',
    updated_at: new Date().toISOString(),
  })
  if (id != null) q.eq('id', id)
  else q.eq('status', 'active')
  const res = await q
  if (res.error) fail(res.error, '结束计划失败')
}
