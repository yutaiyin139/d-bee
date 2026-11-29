/**
 * 给食物库里还没有封面的食材找一张对应的食物照片。
 * 只补缺，不覆盖已有文件。下不到就留空，页面用食材名首字代替。
 */
import { setDefaultResultOrder } from 'node:dns'
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

setDefaultResultOrder('ipv4first')
const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const src = readFileSync(join(root, 'packages/shared/src/dietPlanCatalog.ts'), 'utf8')
const start = src.indexOf('export const DIET_FOODS')
const end = src.indexOf('export const DIET_PLAN_TEMPLATES')
const chunk = src.slice(start, end).replace('export const ', 'const ').replace(/ as const\s*$/, '')
const DIET_FOODS = new Function(`${chunk}\nreturn DIET_FOODS`)()

const QUERY = {
  rice: 'steamed white rice bowl',
  egg: 'boiled chicken egg',
  'tea-egg': 'tea egg Chinese',
  bun: 'Chinese steamed bun mantou',
  oatmeal: 'oatmeal bowl',
  milk: 'glass of milk',
  'soy-milk': 'soy milk glass',
  banana: 'banana fruit',
  apple: 'red apple fruit',
  corn: 'cooked corn cob',
  tomato: 'cherry tomatoes',
  cucumber: 'cucumber vegetable',
  pepper: 'bell pepper',
  broccoli: 'broccoli vegetable',
  mushroom: 'shiitake mushroom',
  chicken: 'cooked chicken breast',
  salmon: 'cooked salmon fillet',
  shrimp: 'cooked shrimp',
  beef: 'lean beef steak cooked',
  quinoa: 'cooked quinoa',
  'sweet-potato': 'baked sweet potato',
  yogurt: 'plain yogurt bowl',
  nuts: 'mixed nuts',
  tofu: 'firm tofu',
  dragonfruit: 'dragon fruit',
  blueberry: 'blueberries',
  strawberry: 'strawberries',
  watermelon: 'watermelon slice',
  pear: 'pear fruit',
  orange: 'orange fruit',
  kiwi: 'kiwi fruit sliced',
  pomelo: 'pomelo fruit',
  spinach: 'spinach leaves',
  lettuce: 'lettuce leaves',
  wintermelon: 'winter melon',
  zucchini: 'zucchini vegetable',
  carrot: 'carrot vegetable',
  potato: 'potato vegetable',
  'purple-sweetpotato': 'purple sweet potato',
  taro: 'taro root',
  lotus: 'lotus root slices',
  pumpkin: 'pumpkin vegetable',
  yam: 'Chinese yam',
  'wood-ear': 'wood ear mushroom',
  seaweed: 'kelp seaweed',
  edamame: 'edamame',
  bokchoy: 'bok choy',
  steak: 'beef steak cooked',
  cod: 'cod fish fillet',
  'chicken-leg': 'chicken drumstick skinless',
  'roast-chicken': 'roast chicken',
  'pork-lean': 'lean pork cooked',
  liver: 'pork liver cooked',
  'brown-rice': 'brown rice bowl',
  'whole-bread': 'whole wheat bread slice',
  'millet-porridge': 'millet porridge',
  'rice-porridge': 'rice congee',
  'corn-paste': 'corn porridge',
  'pumpkin-porridge': 'pumpkin porridge',
  'mungbean-porridge': 'mung bean soup',
  'redbean-porridge': 'red bean porridge',
  'silver-ear-soup': 'white fungus soup',
  'radish-soup': 'radish soup',
  'konjac-noodle': 'konjac noodles',
  noodles: 'cooked noodles',
  'steamed-egg': 'Chinese steamed egg',
  'tofu-pudding': 'tofu pudding',
  'dried-tofu': 'dried tofu',
  avocado: 'avocado half',
  cheese: 'cheese slice',
  'black-sesame': 'black sesame seeds',
  'red-date': 'jujube red dates',
  burger: 'hamburger',
  'chicken-burger': 'chicken burger',
  sandwich: 'sandwich',
  pizza: 'pizza slice',
  'dumpling-steamed': 'steamed dumplings',
  wonton: 'wonton soup',
  'bun-veg': 'vegetable steamed bun',
  'bun-meat': 'meat steamed bun',
  peanut: 'peanuts',
  walnut: 'walnuts',
  'olive-oil': 'olive oil',
  'black-coffee': 'black coffee cup',
  'lowfat-milk': 'glass of milk',
}

const dir = join(root, 'public', 'food-covers')
mkdirSync(dir, { recursive: true })
const badTitle = /icon|logo|flag|map|diagram|coat of arms|illustration|drawing|svg|symbol|cartoon|funny|emoji/i

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function findThumb(query) {
  const url = 'https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrlimit=8&prop=imageinfo&iiprop=url|mime|size&iiurlwidth=480&format=json&gsrsearch=' + encodeURIComponent(query)
  let res = await fetch(url, { headers: { 'user-agent': 'DBeeFoodCover/0.8 (food thumbnails for diet plans)' } })
  if (res.status === 429) {
    await sleep(4000)
    res = await fetch(url, { headers: { 'user-agent': 'DBeeFoodCover/0.8 (food thumbnails for diet plans)' } })
  }
  if (!res.ok) return ''
  const json = await res.json()
  const pages = Object.values(json.query?.pages || {})
  for (const page of pages) {
    const info = page.imageinfo?.[0]
    if (!info || info.mime !== 'image/jpeg') continue
    if (!info.thumburl || info.thumbwidth < 300) continue
    if (badTitle.test(page.title || '')) continue
    return info.thumburl
  }
  return ''
}

async function saveOne(food) {
  const file = join(dir, `${food.id}.jpg`)
  if (existsSync(file)) return 'kept'
  const query = QUERY[food.id] || `${food.name} food`
  const thumb = await findThumb(query)
  if (!thumb) return 'miss'
  const res = await fetch(thumb, { headers: { 'user-agent': 'DBeeFoodCover/0.8 (food thumbnails for diet plans)' } })
  if (!res.ok) return 'miss'
  const bytes = Buffer.from(await res.arrayBuffer())
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes.length < 4000) return 'miss'
  writeFileSync(file, bytes)
  return 'saved'
}

const missed = []
for (let i = 0; i < DIET_FOODS.length; i += 1) {
  const food = DIET_FOODS[i]
  let status = 'miss'
  try {
    status = await saveOne(food)
  } catch {
    await sleep(1500)
    try { status = await saveOne(food) } catch { status = 'miss' }
  }
  if (status === 'miss') missed.push(food.id)
  if (status !== 'kept') await sleep(900)
  if ((i + 1) % 5 === 0 || i === DIET_FOODS.length - 1) console.log(`foods ${i + 1}/${DIET_FOODS.length}`)
}
console.log(missed.length ? `missing ${missed.join(',')}` : 'all foods have a cover')
