/**
 * 已停用。计划封面是整份食谱的宣传图，不是某一种食材的特写。
 */
console.error('已停用：计划封面不用单食材照片')
process.exit(1)

import { copyFileSync, existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const src = readFileSync(join(root, 'packages/shared/src/dietPlanCatalog.ts'), 'utf8')
const foodChunk = src.slice(src.indexOf('export const DIET_FOODS'), src.indexOf('export const DIET_PLAN_TEMPLATES')).replace('export const ', 'const ').replace(/ as const\s*$/, '')
const planChunk = src.slice(src.indexOf('export const DIET_PLAN_TEMPLATES')).replace('export const DIET_PLAN_TEMPLATES = ', 'const DIET_PLAN_TEMPLATES = ').replace(/ as const\s*$/, '')
const DIET_FOODS = new Function(`${foodChunk}\nreturn DIET_FOODS`)()
const plans = new Function(`${planChunk}\nreturn DIET_PLAN_TEMPLATES`)()
const nameOf = Object.fromEntries(DIET_FOODS.map((food) => [food.id, food.name]))

const foodDir = join(root, 'public', 'food-covers')
const planDir = join(root, 'public', 'plan-covers')
const verified = new Set(['rice', 'egg', 'tea-egg', 'oatmeal', 'milk', 'soy-milk', 'banana', 'corn', 'cucumber', 'broccoli', 'pepper', 'chicken', 'mushroom', 'tomato', 'black-coffee', 'olive-oil', 'strawberry', 'pear', 'pizza', 'pomelo'])
for (const extra of ['salmon.jpg', 'shrimp.jpg', 'bun.jpg', 'beef.jpg', 'yogurt.jpg', 'quinoa.jpg', 'nuts.jpg', 'tofu.jpg', 'apple.jpg', 'rice-old.jpg', 'oatmeal-old.jpg']) {
  const path = join(foodDir, extra)
  if (existsSync(path)) unlinkSync(path)
}

const countsOf = (plan) => {
  const map = new Map()
  for (const day of plan.meals) {
    for (const slot of ['breakfast', 'lunch', 'dinner', 'snack']) {
      for (const item of day[slot] || []) map.set(item.food, (map.get(item.food) || 0) + 1)
    }
  }
  return [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
}

const titleFoods = (title) => {
  const rules = [
    [/茶叶蛋/, 'tea-egg'],
    [/燕麦/, 'oatmeal'],
    [/豆浆/, 'soy-milk'],
    [/牛奶/, 'milk'],
    [/香蕉/, 'banana'],
    [/玉米/, 'corn'],
    [/黄瓜/, 'cucumber'],
    [/西兰花/, 'broccoli'],
    [/菌菇|蘑菇/, 'mushroom'],
    [/鸡胸/, 'chicken'],
    [/鸡蛋/, 'egg'],
    [/米饭/, 'rice'],
    [/柿子椒/, 'pepper'],
    [/苹果(?!型)/, 'apple'],
    [/圣女果/, 'tomato'],
    [/黑咖啡|咖啡/, 'black-coffee'],
    [/橄榄油/, 'olive-oil'],
    [/草莓/, 'strawberry'],
    [/柚子/, 'pomelo'],
    [/披萨|pizza/i, 'pizza'],
    [/梨(?!型)/, 'pear'],
  ]
  return rules.filter(([pattern]) => pattern.test(title)).map(([, id]) => id)
}

const prefer = ['chicken', 'egg', 'broccoli', 'cucumber', 'corn', 'mushroom', 'rice', 'pizza', 'pomelo', 'strawberry', 'pear', 'tomato', 'oatmeal', 'milk', 'soy-milk', 'banana', 'apple', 'pepper', 'tea-egg', 'black-coffee', 'olive-oil']
const pick = (plan, ranked) => {
  if (ranked.length === 0) return ''
  const max = ranked[0][1]
  const tied = ranked.filter(([, count]) => count === max).map(([id]) => id)
  const shown = tied.filter((id) => verified.has(id))
  if (shown.length === 0) return ''
  const named = titleFoods(plan.title).find((id) => shown.includes(id))
  return named || prefer.find((id) => shown.includes(id)) || shown[0]
}

const report = []
for (const plan of plans) {
  const file = join(planDir, `${plan.id}.jpg`)
  const ranked = countsOf(plan)
  const chosen = pick(plan, ranked)
  const cover = chosen && existsSync(join(foodDir, `${chosen}.jpg`)) ? chosen : ''
  const top = ranked.slice(0, 3).map(([id, count]) => `${nameOf[id] || id}×${count}`).join('、')
  if (!cover) {
    if (existsSync(file)) unlinkSync(file)
    report.push({ id: plan.id, title: plan.title, cover: '', top, because: `出现最多的食材是${ranked[0] ? nameOf[ranked[0][0]] || ranked[0][0] : ''}，没有核对通过的单食材照片` })
    continue
  }
  copyFileSync(join(foodDir, `${cover}.jpg`), file)
  report.push({ id: plan.id, title: plan.title, cover, food: nameOf[cover], top, because: `封面是${nameOf[cover]}，它和这份食谱里出现最多的食材次数相同` })
}
writeFileSync(join(root, 'tools', 'plan-cover-match.json'), JSON.stringify(report, null, 2))
const foodLines = [...verified].map((id) => `  '${id}',`).join('\n')
const planLines = report.filter((item) => item.cover).map((item) => `  '${item.id}': '${item.cover}',`).join('\n')
writeFileSync(join(root, 'src', 'lib', 'dietPhotoMatch.ts'), `/** 由 tools/match-plan-covers.mjs 生成。只收录逐张看过、主体就是该食材的照片。 */\nexport const DIET_FOOD_PHOTOS: ReadonlySet<string> = new Set([\n${foodLines}\n])\n\n/** 计划 id → 封面食材。该食材在这份食谱里的出现次数并列最多。 */\nexport const DIET_PLAN_COVER_FOOD: Readonly<Record<string, string>> = {\n${planLines}\n}\n`)
const tally = {}
for (const item of report) tally[item.cover || '无'] = (tally[item.cover || '无'] || 0) + 1
console.log(JSON.stringify(tally))
for (const item of report) console.log(`${item.cover || '无'}\t${item.top}\t${item.id}\t${item.title}`)
