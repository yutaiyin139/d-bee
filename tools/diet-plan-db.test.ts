import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { dietFoods, dietPlanTemplates, type DietFood, type DietPlan } from '@dbee/shared'

const sql = readFileSync(new URL('../db/migrations/0061-diet-plans.sql', import.meta.url), 'utf8')
const coverSql = readFileSync(new URL('../db/migrations/0062-diet-plan-covers.sql', import.meta.url), 'utf8')
const pauseSql = readFileSync(new URL('../db/migrations/0072-diet-plan-pause.sql', import.meta.url), 'utf8')

describe('0061 饮食计划入库', () => {
  it('迁移要求正好 84 份计划，且每份都有依据', () => {
    expect(sql.includes('IF plan_n <> 84 OR evidence_n <> 84')).toBe(true)
  })

  it('迁移里的计划 id 和共享目录逐个相同', () => {
    const ids = dietPlanTemplates().map((plan) => plan.id)
    expect(ids.every((id) => sql.includes(`'${id}'`))).toBe(true)
    expect(ids.length).toBe(84)
  })

  it('84 张封面各是一份计划的宣传图，依据原文都在', () => {
    const plans = dietPlanTemplates()
    const coverSources = JSON.parse(readFileSync(new URL('./diet-plan-cover-sources.json', import.meta.url), 'utf8')) as { id: string; source: string; file: string }[]
    expect(coverSources).toHaveLength(84)
    expect(new Set(coverSources.map((item) => item.source)).size).toBe(84)
    for (const plan of plans) {
      expect(plan.evidence.trim().length).toBeGreaterThan(0)
      expect(plan.image).toBe(`/plan-covers/${plan.id}.jpg`)
      const source = coverSources.find((item) => item.id === plan.id)
      expect(source?.file).toBe(plan.image)
      expect(source?.source.startsWith('https://images.unsplash.com/photo-')).toBe(true)
      expect(existsSync(new URL(`../public${plan.image}`, import.meta.url))).toBe(true)
      expect(coverSql.includes(`'${plan.id}', '${plan.image}'`)).toBe(true)
    }
    expect(coverSql.includes('cover_n <> 84 OR distinct_n <> 84 OR evidence_n <> 84')).toBe(true)
  })

  it('目录只读，执行记录按账号隔离，结束不删行', () => {
    expect(sql.includes('GRANT SELECT ON public.diet_foods, public.diet_plan_templates TO authenticated')).toBe(true)
    expect(sql.includes('USING (owner_id = auth.uid())')).toBe(true)
    expect(sql.includes("CHECK (status IN ('active', 'ended'))")).toBe(true)
    expect(sql.includes('FOR DELETE')).toBe(false)
  })
})

describe('0072 饮食计划暂停三态', () => {
  it('status 枚举增加 paused', () => {
    expect(pauseSql.includes("CHECK (status IN ('active', 'paused', 'ended'))")).toBe(true)
    expect(pauseSql.includes('DROP CONSTRAINT diet_plan_runs_status_check')).toBe(true)
  })

  it('新增暂停天序号列，且不删旧列', () => {
    expect(pauseSql.includes('ADD COLUMN IF NOT EXISTS paused_day_index integer')).toBe(true)
  })

  it('唯一索引仍只约束 active，未改为三态', () => {
    expect(pauseSql.includes('DROP INDEX')).toBe(false)
    expect(pauseSql.includes("WHERE status = 'active'")).toBe(false)
  })
})

// ── 0061 SQL 与真源**逐字段全等** ──────────────────────────────────────────
//
// 为什么需要这一组（2026-12-23 部署核对时发现的真实缺口）：
//   上面「迁移里的计划 id 和共享目录逐个相同」只校验 **id**。而 0061 是由
//   `tools/gen-0061-diet-plans.mjs` 从 `packages/shared/src/dietPlanCatalog.ts`
//   **生成**的 —— 于是最日常的漂移形态「改了真源文案但忘了重跑生成器」
//   在旧护栏下**完全抓不到**：id 没变，全绿，但 SQL 里还是旧文案。
//   C2 整改改的正是 84 条 evidence 文案，且 App 的计划目录**完全来自线上库、
//   无本地兜底**（src/lib/dietPlanRemote.ts:82 → PlanScreen.tsx:67）→
//   部署这份 SQL 后线上文案是否等于仓库文案，直接决定 1.4.1 整改对用户是否可见。
//
// 🔴 为什么不能用 `sql.includes(文案)`（红验证 W2/W4 抓出的真实逃逸）：
//   ① 往 SQL **追加**文字（`'减脂入门 · 标准档'` → `'减脂入门 · 标准档（旧）'`）后，
//      原串仍是新串的子串 → `includes` 照样命中，漂移逃逸；
//   ② 同一个值在多行出现（`cat='身材管理'` 有多份计划），改掉其中一处后
//      `includes` 仍能命中另一处 → 同样逃逸。
//   故必须**解析 INSERT 行、按列名逐字段全等比对**，而不是全文找子串。
//
// 🔴 字段名映射（易错点，实测）：真源 DietPlan 用 `desc`/`cat`/`daily`/`expected`，
//   SQL 列名是 `description`/`category`/`stated_daily_kcal`/`expected_label`。
//
// 📌 诚实边界：`featured` 的真源在生成器里（`new Set(['shape7','muscle-fit','muscle-std'])`），
//   不在 `@dbee/shared` 导出中 → 本组只能校验它是合法布尔形态，无法校验取值；
//   若在此硬编码那三个 id，就等于制造第二份真源，违反单一真源纪律。
//   `image_url` 属 0062，不在 0061，故不参与比对（另有一条断言防它被 upsert 覆盖）。

/** SQL 字面量 → JS 字符串：去外层单引号并把 `''` 还原为 `'`（与生成器的 q() 逆运算）。 */
const lit = (raw: string) => {
  const body = raw.replace(/::jsonb$/, '')
  return body.startsWith("'") && body.endsWith("'") ? body.slice(1, -1).replace(/''/g, "'") : body
}

/**
 * 解析 `INSERT INTO public.<table> (cols) VALUES (row),(row)… ON CONFLICT` 段。
 * 单引号内的逗号/括号一律不当分隔符；`''` 视为转义单引号。
 */
function parseInsert(src: string, table: string): { columns: string[]; rows: string[][] } {
  const head = `INSERT INTO public.${table} (`
  const at = src.indexOf(head)
  if (at < 0) throw new Error(`找不到 ${table} 的 INSERT 段`)
  const colEnd = src.indexOf(')', at + head.length)
  const columns = src.slice(at + head.length, colEnd).split(',').map((c) => c.trim()).filter(Boolean)
  const vAt = src.indexOf('VALUES', colEnd)
  if (vAt < 0) throw new Error(`${table} 段找不到 VALUES`)

  const rows: string[][] = []
  let row: string[] | null = null
  let cur = ''
  let depth = 0
  let inQuote = false
  for (let i = vAt + 'VALUES'.length; i < src.length; i++) {
    const c = src[i]
    if (inQuote) {
      if (c === "'") {
        if (src[i + 1] === "'") { cur += "''"; i++ } else { inQuote = false; cur += c }
      } else cur += c
      continue
    }
    if (c === "'") { inQuote = true; cur += c; continue }
    if (c === '(') {
      depth++
      if (depth === 1) { row = []; cur = '' } else cur += c
      continue
    }
    if (c === ')') {
      depth--
      if (depth === 0) {
        row!.push(cur.trim())
        rows.push(row!)
        row = null
        cur = ''
        if (/^\s*ON CONFLICT/i.test(src.slice(i + 1, i + 40))) break
        continue
      }
      cur += c
      continue
    }
    if (c === ',' && depth === 1) { row!.push(cur.trim()); cur = ''; continue }
    if (depth >= 1) cur += c
  }
  return { columns, rows }
}

const PLAN_COLUMNS = [
  'id', 'title', 'description', 'days', 'stated_daily_kcal', 'expected_label',
  'tag', 'category', 'evidence', 'marks', 'meals', 'featured', 'sort_order',
]
const FOOD_COLUMNS = ['id', 'name', 'kcal', 'protein', 'carbs', 'fat', 'serve', 'units']

/** SQL 列名 → 真源取值（列名与字段名不同，见上方映射说明）。 */
const PLAN_VALUE: Record<string, (p: DietPlan) => string> = {
  id: (p) => p.id,
  title: (p) => p.title,
  description: (p) => p.desc,
  days: (p) => String(p.days),
  stated_daily_kcal: (p) => String(p.daily),
  expected_label: (p) => p.expected,
  tag: (p) => p.tag,
  category: (p) => p.cat,
  evidence: (p) => p.evidence,
  marks: (p) => JSON.stringify(p.marks ?? []),
  meals: (p) => JSON.stringify(p.meals),
}
const FOOD_VALUE: Record<string, (f: DietFood) => string> = {
  id: (f) => f.id,
  name: (f) => f.name,
  kcal: (f) => String(f.kcal),
  protein: (f) => String(f.protein),
  carbs: (f) => String(f.carbs),
  fat: (f) => String(f.fat),
  serve: (f) => f.serve,
  units: (f) => JSON.stringify(f.units),
}

describe('0061 SQL 与真源逐字段全等（防「改了真源忘重跑生成器」）', () => {
  it('列结构未被改动（列名/列序一变，下面的逐字段比对就会错位）', () => {
    expect(parseInsert(sql, 'diet_plan_templates').columns).toEqual(PLAN_COLUMNS)
    expect(parseInsert(sql, 'diet_foods').columns).toEqual(FOOD_COLUMNS)
  })

  it('🔴 84 行计划与真源逐字段全等（11 个可比字段，含 evidence 全文）', () => {
    const { columns, rows } = parseInsert(sql, 'diet_plan_templates')
    const diffs: string[] = []
    if (rows.length !== 84) diffs.push(`行数 ${rows.length} ≠ 84`)
    const pending = new Map(dietPlanTemplates().map((p) => [p.id, p]))
    for (const row of rows) {
      if (row.length !== columns.length) { diffs.push(`某行列数 ${row.length} ≠ ${columns.length}`); continue }
      const rec: Record<string, string> = {}
      columns.forEach((c, idx) => { rec[c] = lit(row[idx]) })
      const truth = pending.get(rec.id)
      if (!truth) { diffs.push(`${rec.id}: 真源里没有这个计划`); continue }
      pending.delete(rec.id)
      for (const [col, get] of Object.entries(PLAN_VALUE)) {
        if (rec[col] !== get(truth)) diffs.push(`${rec.id}.${col}`)
      }
      if (rec.featured !== 'true' && rec.featured !== 'false') diffs.push(`${rec.id}.featured 不是布尔`)
    }
    for (const id of pending.keys()) diffs.push(`${id}: SQL 里缺这一行`)
    expect(
      diffs,
      `0061 与真源 dietPlanCatalog 漂移：${diffs.slice(0, 12).join(', ')}${diffs.length > 12 ? ' …' : ''}\n` +
        '   修法：node tools/gen-0061-diet-plans.mjs（重跑生成器），不要手改 SQL。\n' +
        '   App 的计划目录完全来自线上库且无本地兜底 → 漂移会让 1.4.1 的整改对用户不可见。',
    ).toEqual([])
  })

  it('🔴 85 行食物与真源逐字段全等（含热量/蛋白/碳水/脂肪四素）', () => {
    const { columns, rows } = parseInsert(sql, 'diet_foods')
    const diffs: string[] = []
    if (rows.length !== 85) diffs.push(`行数 ${rows.length} ≠ 85`)
    const pending = new Map(dietFoods().map((f) => [f.id, f]))
    for (const row of rows) {
      if (row.length !== columns.length) { diffs.push(`某行列数 ${row.length} ≠ ${columns.length}`); continue }
      const rec: Record<string, string> = {}
      columns.forEach((c, idx) => { rec[c] = lit(row[idx]) })
      const truth = pending.get(rec.id)
      if (!truth) { diffs.push(`${rec.id}: 真源里没有这个食物`); continue }
      pending.delete(rec.id)
      for (const [col, get] of Object.entries(FOOD_VALUE)) {
        if (rec[col] !== get(truth)) diffs.push(`${rec.id}.${col}`)
      }
    }
    for (const id of pending.keys()) diffs.push(`${id}: SQL 里缺这一行`)
    expect(diffs, `0061 食物库与真源漂移：${diffs.slice(0, 12).join(', ')}（修法同上：重跑生成器）`).toEqual([])
  })

  it('sort_order 必须等于行序 0…83（防重排、防重复、防漏号）', () => {
    const { columns, rows } = parseInsert(sql, 'diet_plan_templates')
    const idx = columns.indexOf('sort_order')
    const bad = rows
      .map((row, i) => ({ i, v: Number(lit(row[idx])) }))
      .filter((x) => x.v !== x.i)
      .map((x) => `第${x.i}行 sort_order=${x.v}`)
    expect(bad, `sort_order 不是 0…83 连续：${bad.slice(0, 8).join(', ')}`).toEqual([])
  })

  it('🔴 0061 的 upsert 不得覆盖 image_url（否则重跑 0061 会抹掉 0062 的 84 张封面）', () => {
    // image_url 由 0062 `ADD COLUMN IF NOT EXISTS` 添加，0061 成文时还不存在。
    // 若将来有人手改 0061 把它加进 ON CONFLICT 列表，重跑 0061 就会把封面清空。
    const pStart = sql.indexOf('INSERT INTO public.diet_plan_templates')
    const conflict = sql.slice(sql.indexOf('ON CONFLICT (id) DO UPDATE SET', pStart))
    const head = conflict.slice(0, conflict.indexOf(';'))
    expect(head.includes('image_url'), '🔴 0061 的 upsert 列表含 image_url → 重跑会清空 0062 写入的封面').toBe(false)
  })
})
