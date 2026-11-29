/**
 * 从原型 app.js 抽出食物库和 84 份计划，原样写入 shared。
 * 不改标题、食材、依据和模板标注热量。封面由 tools/sync-diet-plan-covers.mjs 按计划 id 另存。
 */
import { readFileSync, writeFileSync } from 'node:fs'

const src = readFileSync('D:/qoder-workspaces/d-bee/app.js', 'utf8')
const start = src.indexOf('const foodDatabase')
const end = src.indexOf('const featuredIds')
if (start < 0 || end < 0) throw new Error('slice not found')
const chunk = src.slice(start, end)
const { foodDatabase, planTemplates } = new Function(`${chunk}\nreturn { foodDatabase, planTemplates }`)()

const plans = planTemplates.map((plan) => {
  const { image, ...rest } = plan
  return rest
})

const ids = new Set()
for (const plan of plans) {
  if (ids.has(plan.id)) throw new Error(`dup ${plan.id}`)
  ids.add(plan.id)
  if (!plan.evidence) throw new Error(`no evidence ${plan.id}`)
  for (const day of plan.meals) {
    for (const meal of ['breakfast', 'lunch', 'dinner', 'snack']) {
      for (const item of day[meal] || []) {
        if (!foodDatabase.some((f) => f.id === item.food)) throw new Error(`missing food ${item.food} in ${plan.id}`)
      }
    }
  }
}

const body = `/* 由 tools/extract-diet-plans.mjs 从原型计划目录原样生成。不要手改食材。 */\nexport const DIET_FOODS = ${JSON.stringify(foodDatabase, null, 2)} as const\n\nexport const DIET_PLAN_TEMPLATES = ${JSON.stringify(plans)} as const\n`
writeFileSync(new URL('../packages/shared/src/dietPlanCatalog.ts', import.meta.url), body)
console.log(`foods ${foodDatabase.length} plans ${plans.length}`)
const cats = [...new Set(plans.map((p) => p.cat))]
console.log(cats.join(' | '))
