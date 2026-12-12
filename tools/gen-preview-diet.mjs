/**
 * 从 packages/shared/src/dietPlanCatalog.ts 抽取「饮食计划目录」，生成预览专用数据。
 *
 * 为什么需要：`PlanScreen` 通过 `fetchDietCatalog()` 读 `diet_foods` / `diet_plan_templates`
 * 两张表。本地预览（store-preview.html）把 `cloud.database.from` 换成了 demo mock，
 * 这两张表原本不存在 → 计划页只能截到空画廊。
 *
 * 做法：目录文件本身是 tools/extract-diet-plans.mjs 生成的纯 JSON 字面量，
 * 这里按 JSON 解析后映射成数据库列名（`desc`→`description`、`daily`→`stated_daily_kcal` 等，
 * 与 src/lib/dietPlanRemote.ts 的 asFood/asPlan 对齐），产出静态 TS 文件。
 *
 * 输出：src/preview-diet.ts（仅供本地预览/截图入口引用，不进正式构建）
 * 用法：node tools/gen-preview-diet.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.join(__dirname, '..')
const SRC = path.join(ROOT, 'packages', 'shared', 'src', 'dietPlanCatalog.ts')
const OUT = path.join(ROOT, 'src', 'preview-diet.ts')

/** 截取 `export const NAME = <json>` 的数组字面量（文件为生成物，数组内无注释/尾逗号） */
function extractArray(text, name) {
  const marker = `export const ${name}`
  const at = text.indexOf(marker)
  if (at < 0) throw new Error(`未找到 ${name}`)
  const eq = text.indexOf('=', at)
  let i = text.indexOf('[', eq)
  const start = i
  let depth = 0
  let inStr = false
  let esc = false
  for (; i < text.length; i += 1) {
    const ch = text[i]
    if (inStr) {
      if (esc) esc = false
      else if (ch === '\\') esc = true
      else if (ch === '"') inStr = false
      continue
    }
    if (ch === '"') inStr = true
    else if (ch === '[') depth += 1
    else if (ch === ']') {
      depth -= 1
      if (depth === 0) break
    }
  }
  const literal = text.slice(start, i + 1)
  return JSON.parse(literal)
}

const text = readFileSync(SRC, 'utf8')
const foods = extractArray(text, 'DIET_FOODS')
const plans = extractArray(text, 'DIET_PLAN_TEMPLATES')

const PLAN_LIMIT = 12

const foodRows = foods.map((f) => ({
  id: f.id,
  name: f.name,
  kcal: f.kcal,
  protein: f.protein,
  carbs: f.carbs,
  fat: f.fat,
  serve: f.serve,
  units: f.units,
}))

const planRows = plans.slice(0, PLAN_LIMIT).map((p, i) => ({
  id: p.id,
  title: p.title,
  description: p.desc,
  days: p.days,
  stated_daily_kcal: p.daily,
  expected_label: p.expected,
  tag: p.tag,
  category: p.cat,
  evidence: p.evidence,
  marks: p.marks ?? [],
  meals: p.meals ?? [],
  featured: i < 3,
  sort_order: i,
  image_url: '',
}))

const head = `/* eslint-disable */
/**
 * 由 tools/gen-preview-diet.mjs 从 packages/shared/src/dietPlanCatalog.ts 生成，**请勿手改**。
 * 仅供 preview.html / store-preview.html 两个本地入口使用，不进正式构建。
 * 重新生成：node tools/gen-preview-diet.mjs
 */

`
const body =
  `export const DIET_FOOD_ROWS: Record<string, unknown>[] = ${JSON.stringify(foodRows)}\n\n` +
  `export const DIET_PLAN_ROWS: Record<string, unknown>[] = ${JSON.stringify(planRows)}\n`

writeFileSync(OUT, head + body, 'utf8')
console.log(`食材 ${foodRows.length} 条、计划 ${planRows.length} 条 → ${path.relative(ROOT, OUT)}`)
