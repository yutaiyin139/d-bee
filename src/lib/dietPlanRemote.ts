import {
  dietPlanDayIndex,
  type DietDay, type DietFood, type DietPlan, type DietPlanRun,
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
  return { startedOn, plan: row.snapshot as DietPlan }
}

export async function fetchDietCatalog(): Promise<DietCatalog> {
  const foodsRes = await from('diet_foods').select('id,name,kcal,protein,carbs,fat,serve,units').order('id')
  if (foodsRes.error) fail(foodsRes.error, '读取食物库失败')
  const plansRes = await from('diet_plan_templates')
    .select('id,title,description,days,stated_daily_kcal,expected_label,tag,category,evidence,marks,meals,featured,sort_order,image_url')
    .order('sort_order')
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
  const res = await from('diet_plan_runs').select('started_on,snapshot,status').eq('status', 'active').maybeSingle()
  if (res.error) fail(res.error, '读取正在执行的计划失败')
  const run = asRun(res.data as Record<string, unknown> | null)
  if (!run) return null
  const placed = dietPlanDayIndex(run.startedOn, todayKey(), run.plan.days)
  if (placed?.state !== 'after') return run
  try { await endDietRun() } catch { /* 下次打开再结束 */ }
  return null
}

export async function startDietRun(plan: DietPlan): Promise<DietPlanRun> {
  const ended = await from('diet_plan_runs').update({
    status: 'ended',
    updated_at: new Date().toISOString(),
  }).eq('status', 'active')
  if (ended.error) fail(ended.error, '结束上一份计划失败')
  const startedOn = todayKey()
  const inserted = await from('diet_plan_runs').insert({
    template_id: plan.id === 'custom' ? null : plan.id,
    started_on: startedOn,
    status: 'active',
    snapshot: plan,
  }).select('started_on,snapshot,status')
  if (inserted.error) fail(inserted.error, '开始计划失败')
  const row = Array.isArray(inserted.data) ? inserted.data[0] as Record<string, unknown> : null
  const run = asRun(row)
  if (!run) throw new Error('开始计划后没有读回记录')
  return run
}

export async function saveDietRunSnapshot(plan: DietPlan): Promise<void> {
  const res = await from('diet_plan_runs').update({
    snapshot: plan,
    updated_at: new Date().toISOString(),
  }).eq('status', 'active')
  if (res.error) fail(res.error, '保存计划修改失败')
}

export async function endDietRun(): Promise<void> {
  const res = await from('diet_plan_runs').update({
    status: 'ended',
    updated_at: new Date().toISOString(),
  }).eq('status', 'active')
  if (res.error) fail(res.error, '结束计划失败')
}
