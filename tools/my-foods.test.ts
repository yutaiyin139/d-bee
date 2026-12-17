/**
 * 我的食物护栏（2026-12-16 新建，设计文档 docs/我的食物-功能设计规划-2026-12-16.md）。
 *
 * 防三件事复发：
 *   1) 纯函数口径漂移（千焦换算、供能占比合计必须 = 100、校验文案、payload 归一化）；
 *   2) 文案分叉：两端页面里出现裸中文（必须全部来自 @dbee/shared myFoods.ts）；
 *   3) 结构与数据层退化：hub 五行、两端同构锚点、my_foods 迁移的 RLS/授权/注销清单。
 *
 * 运行：npx vitest run tools/my-foods.test.ts
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  MY_FOOD_HUB,
  MY_FOOD_ERR_NAME,
  MY_FOOD_ERR_COMBO_ITEMS,
  MY_FOOD_ERR_CUSTOM_AMOUNT,
  MY_FOOD_ERR_CUSTOM_KCAL,
  MY_FOOD_ERR_DISH_ITEMS,
  MY_FOOD_ERR_BARCODE,
  MY_FOOD_ERR_PACKAGED_PHOTOS,
  MY_FOOD_PUBLIC_HINT,
  MY_FOOD_PACKAGED_BANNER,
  MY_FOOD_CUSTOM_IMMUTABLE_HINT,
  MY_FOOD_PICKER_SELECTED,
  kcalToKj,
  kjToKcal,
  convertEnergyValue,
  energyToKcal,
  energyShare,
  sumMacros,
  comboItemFromFood,
  favoriteFromFood,
  validateCombo,
  validateCustomFood,
  validateDish,
  validatePackaged,
  asDishPayload,
  normalizeMyFoodRow,
  customFoodToMeal,
  dishToMeals,
  favoriteToMeal,
  comboLine,
  dishLine,
  favoriteLine,
  packagedLine,
  resizeComboItem,
  type FoodPer100,
} from '../packages/shared/src/myFoods'

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
const rd = (p: string) => readFileSync(join(ROOT, p), 'utf8')

/** 字符级状态机剥离注释（注释字符换空格，保留换行与行号）。 */
function stripComments(src: string): string {
  const out = src.split('')
  let s: 'code' | 'line' | 'block' | 'sq' | 'dq' | 'tpl' = 'code'
  let i = 0
  while (i < src.length) {
    const c = src[i]
    const c2 = src[i + 1]
    if (s === 'code') {
      if (c === '/' && c2 === '/') { s = 'line'; out[i] = ' '; out[i + 1] = ' '; i += 2; continue }
      if (c === '/' && c2 === '*') { s = 'block'; out[i] = ' '; out[i + 1] = ' '; i += 2; continue }
      if (c === "'") { s = 'sq'; i++; continue }
      if (c === '"') { s = 'dq'; i++; continue }
      if (c === '`') { s = 'tpl'; i++; continue }
      i++; continue
    }
    if (s === 'line') {
      if (c === '\n') { s = 'code'; i++; continue }
      out[i] = ' '; i++; continue
    }
    if (s === 'block') {
      if (c === '*' && c2 === '/') { out[i] = ' '; out[i + 1] = ' '; s = 'code'; i += 2; continue }
      if (c !== '\n') out[i] = ' '
      i++; continue
    }
    if (s === 'sq') {
      if (c === '\\') { i += 2; continue }
      if (c === "'") s = 'code'
      i++; continue
    }
    if (s === 'dq') {
      if (c === '\\') { i += 2; continue }
      if (c === '"') s = 'code'
      i++; continue
    }
    if (c === '\\') { i += 2; continue }
    if (c === '`') s = 'code'
    i++
  }
  return out.join('')
}

const WEB = () => rd('src/components/MyFoodSheet.tsx')
const MINI = () => rd('mini/src/components/MyFoodSheet.tsx')
const WEB_API = () => rd('src/lib/api.ts')
const MINI_API = () => rd('mini/src/lib/api.ts')
const MIG = () => rd('db/migrations/0075-my-foods.sql')

const RICE: FoodPer100 = {
  name: '米饭', category: '主食', kcal: 116, protein: 2.6, carb: 25.9, fat: 0.3,
  portionG: 50, portionLabel: '小碗', sodium: 2, fiber: 0.3,
}

/* ── 一、单位换算与供能占比 ───────────────────────────────────── */

describe('我的食物 · 单位换算', () => {
  it('千卡 → 千焦按 4.184 换算并取整', () => {
    expect(kcalToKj(100)).toBe(418)
  })

  it('千焦 → 千卡按 4.184 换算并取整', () => {
    expect(kjToKcal(418)).toBe(100)
  })

  it('换算切换：同单位原样返回', () => {
    expect(convertEnergyValue('120', 'kcal', 'kcal')).toBe('120')
  })

  it('换算切换：空串原样返回（不把空输入变成 0）', () => {
    expect(convertEnergyValue('', 'kcal', 'kj')).toBe('')
  })

  it('换算切换：千卡 → 千焦', () => {
    expect(convertEnergyValue('100', 'kcal', 'kj')).toBe('418')
  })

  it('换算切换：千焦 → 千卡', () => {
    expect(convertEnergyValue('418', 'kj', 'kcal')).toBe('100')
  })

  it('入参为非数字时换算返回原串', () => {
    expect(convertEnergyValue('abc', 'kcal', 'kj')).toBe('abc')
  })

  it('能量入参：千卡直接取整', () => {
    expect(energyToKcal('116.6', 'kcal')).toBe(117)
  })

  it('能量入参：千焦换算为千卡', () => {
    expect(energyToKcal('418', 'kj')).toBe(100)
  })

  it('能量入参：非数字返回 NaN（交给校验拦）', () => {
    expect(Number.isNaN(energyToKcal('abc', 'kcal'))).toBe(true)
  })

  it('能量入参：负数返回 NaN', () => {
    expect(Number.isNaN(energyToKcal(-5, 'kcal'))).toBe(true)
  })
})

describe('我的食物 · 供能占比', () => {
  it('三大营养素供能占比合计恒为 100', () => {
    const s = energyShare({ protein: 20, fat: 10, carb: 50 })
    expect(s.proteinPct + s.fatPct + s.carbPct).toBe(100)
  })

  it('供能占比按 4/9/4 计算（蛋白 22% / 脂肪 24% / 碳水 54%）', () => {
    expect(energyShare({ protein: 20, fat: 10, carb: 50 })).toEqual({ proteinPct: 22, fatPct: 24, carbPct: 54 })
  })

  it('全 0 时三项均为 0（不出现 100% 碳水）', () => {
    expect(energyShare({ protein: 0, fat: 0, carb: 0 })).toEqual({ proteinPct: 0, fatPct: 0, carbPct: 0 })
  })

  it('负数营养素按 0 处理', () => {
    expect(energyShare({ protein: -10, fat: 10, carb: 0 })).toEqual({ proteinPct: 0, fatPct: 100, carbPct: 0 })
  })
})

/* ── 二、合计 / 换算 / 校验 / 归一化 ─────────────────────────── */

describe('我的食物 · 合计与换算', () => {
  it('sumMacros 累加热量（取整）与三大营养素（两位）', () => {
    const t = sumMacros([
      { calories: 116, protein_g: 2.6, carb_g: 25.9, fat_g: 0.3 },
      { calories: 165, protein_g: 31, carb_g: 0, fat_g: 3.6 },
    ])
    expect(t).toEqual({ kcal: 281, protein: 33.6, fat: 3.9, carb: 25.9 })
  })

  it('sumMacros 忽略 NaN 字段而不污染合计', () => {
    const t = sumMacros([{ calories: NaN, protein_g: 2.6, carb_g: NaN, fat_g: 0.3 }])
    expect(t).toEqual({ kcal: 0, protein: 2.6, fat: 0.3, carb: 0 })
  })

  it('内置食物 100g → 套餐条目：原样带入并带克数文案', () => {
    const it0 = comboItemFromFood(RICE, 100)
    expect(it0).toEqual({
      food_name: '米饭', quantity_text: '100 克', grams: 100,
      calories: 116, protein_g: 2.6, carb_g: 25.9, fat_g: 0.3, sodium_mg: 2, fiber_g: 0.3,
    })
  })

  it('内置食物 200g → 营养等比翻倍', () => {
    const it0 = comboItemFromFood(RICE, 200)
    expect([it0.calories, it0.protein_g, it0.carb_g, it0.fat_g, it0.sodium_mg, it0.fiber_g]).toEqual([232, 5.2, 51.8, 0.6, 4, 0.6])
  })

  it('收藏快照缺失可选字段时钠/纤维为 null，不伪造 0', () => {
    const fav = favoriteFromFood({ name: '苹果', kcal: 53, protein: 0.4, carb: 13.7, fat: 0.2 })
    expect([fav.sodium, fav.fiber]).toEqual([null, null])
  })

  it('收藏快照默认份量 100g、分类缺省为其他', () => {
    const fav = favoriteFromFood({ name: '苹果', kcal: 53, protein: 0.4, carb: 13.7, fat: 0.2 })
    expect([fav.portionG, fav.category]).toEqual([100, '其他'])
  })

  it('套餐食材改克数：100g → 200g 时热量与营养素等比缩放', () => {
    const r = resizeComboItem(comboItemFromFood(RICE, 100), 200)
    expect([r.grams, r.calories, r.protein_g, r.carb_g, r.fat_g, r.sodium_mg, r.fiber_g]).toEqual([200, 232, 5.2, 51.8, 0.6, 4, 0.6])
  })

  it('套餐食材改克数：克数文案同步重写', () => {
    const r = resizeComboItem(comboItemFromFood(RICE, 100), 150)
    expect([r.quantity_text, r.grams]).toEqual(['150 克', 150])
  })
})

describe('我的食物 · 表单校验', () => {
  it('套餐：名称为空 → 请填写名称', () => {
    expect(validateCombo('  ', 2)).toBe(MY_FOOD_ERR_NAME)
  })

  it('套餐：没有食材 → 至少添加一样', () => {
    expect(validateCombo('减脂餐', 0)).toBe(MY_FOOD_ERR_COMBO_ITEMS)
  })

  it('套餐：合法输入通过（空串）', () => {
    expect(validateCombo('减脂餐', 2)).toBe('')
  })

  it('自定义食物：名称为空 → 请填写名称', () => {
    expect(validateCustomFood({ name: '', amount: 1, kcal: 100 })).toBe(MY_FOOD_ERR_NAME)
  })

  it('自定义食物：数量非正 → 数量需大于 0', () => {
    expect(validateCustomFood({ name: '沙拉', amount: 0, kcal: 100 })).toBe(MY_FOOD_ERR_CUSTOM_AMOUNT)
  })

  it('自定义食物：热量非法 → 请填写正确的热量', () => {
    expect(validateCustomFood({ name: '沙拉', amount: 1, kcal: NaN })).toBe(MY_FOOD_ERR_CUSTOM_KCAL)
  })

  it('自定义食物：合法输入通过（空串）', () => {
    expect(validateCustomFood({ name: '沙拉', amount: '1', kcal: 120 })).toBe('')
  })

  it('菜肴：名称为空 → 请填写名称', () => {
    expect(validateDish(' ', 1)).toBe(MY_FOOD_ERR_NAME)
  })

  it('菜肴：没有食材 → 至少添加一样', () => {
    expect(validateDish('番茄炒蛋', 0)).toBe(MY_FOOD_ERR_DISH_ITEMS)
  })

  it('菜肴：合法输入通过（空串）', () => {
    expect(validateDish('番茄炒蛋', 2)).toBe('')
  })

  it('包装食品：名称为空 → 请填写名称', () => {
    expect(validatePackaged({ barcode: '6901234567892', name: '', photos: ['a', 'b', 'c', 'd'] })).toBe(MY_FOOD_ERR_NAME)
  })

  it('包装食品：条形码不足 8 位 → 条码错误', () => {
    expect(validatePackaged({ barcode: '6901234', name: '牛奶', photos: ['a', 'b', 'c', 'd'] })).toBe(MY_FOOD_ERR_BARCODE)
  })

  it('包装食品：条形码含非数字 → 条码错误', () => {
    expect(validatePackaged({ barcode: '69012345abc', name: '牛奶', photos: ['a', 'b', 'c', 'd'] })).toBe(MY_FOOD_ERR_BARCODE)
  })

  it('包装食品：四张照片缺一张 → 请上传全部四张', () => {
    expect(validatePackaged({ barcode: '6901234567892', name: '牛奶', photos: ['a', 'b', '', 'd'] })).toBe(MY_FOOD_ERR_PACKAGED_PHOTOS)
  })

  it('包装食品：合法输入通过（空串）', () => {
    expect(validatePackaged({ barcode: '6901234567892', name: '牛奶', photos: ['a', 'b', 'c', 'd'] })).toBe('')
  })
})

describe('我的食物 · payload 归一化', () => {
  it('jsonb 以字符串返回时也能解析为对象', () => {
    const row = normalizeMyFoodRow({ id: '7', kind: 'custom', name: ' 沙拉 ', payload: '{"kcal":120,"unit":"份"}' })
    expect(row && row.payload).toEqual({ kcal: 120, unit: '份' })
  })

  it('行 id 字符串会转成数字、名称去首尾空格', () => {
    const row = normalizeMyFoodRow({ id: '7', kind: 'custom', name: ' 沙拉 ', payload: {} })
    expect([row?.id, row?.name]).toEqual([7, '沙拉'])
  })

  it('未知 kind 的行被丢弃（不信任库里脏数据）', () => {
    expect(normalizeMyFoodRow({ id: 1, kind: 'hack', name: 'x', payload: {} })).toBe(null)
  })

  it('名称为空的行被丢弃', () => {
    expect(normalizeMyFoodRow({ id: 1, kind: 'dish', name: '   ', payload: {} })).toBe(null)
  })

  it('菜肴食材缺失名称的条目被过滤，克数至少为 1', () => {
    const p = asDishPayload('{"ingredients":[{"food_name":" 米饭 ","grams":150,"calories":174},{"food_name":"  "}]}')
    expect(p.ingredients).toEqual([{ food_name: '米饭', grams: 150, calories: 174, protein_g: 0, carb_g: 0, fat_g: 0 }])
  })

  it('菜肴食材克数非法时兜底为 1（不让 NaN 落库）', () => {
    const p = asDishPayload({ ingredients: [{ food_name: '米饭', grams: 'abc' }] })
    expect(p.ingredients[0].grams).toBe(1)
  })
})

/* ── 三、落库草稿与列表副标题 ─────────────────────────────────── */

describe('我的食物 · 记一餐草稿', () => {
  it('自定义食物按整份 amount×unit 记一餐（热量原样取整）', () => {
    const m = customFoodToMeal('沙拉', { amount: 2, unit: '盘', kcal: 180.4, protein_g: 5.2, fat_g: 8.1, carb_g: 20.3, fiber_g: null, sodium_mg: 320, photo: '' })
    expect([m.quantity_text, m.calories, m.protein_g, m.fiber_g, m.sodium_mg]).toEqual(['2 盘', 180, 5.2, null, 320])
  })

  it('菜肴按食材逐条生成草稿', () => {
    const ms = dishToMeals(asDishPayload({ ingredients: [{ food_name: '米饭', grams: 100, calories: 116 }, { food_name: '鸡蛋', grams: 50, calories: 72 }] }))
    expect(ms.map((m) => [m.food_name, m.quantity_text, m.calories])).toEqual([['米饭', '100 克', 116], ['鸡蛋', '50 克', 72]])
  })

  it('收藏按默认份量缩放（portionG=50 → 热量减半）', () => {
    const m = favoriteToMeal('米饭', favoriteFromFood(RICE))
    expect([m.quantity_text, m.grams, m.calories, m.protein_g]).toEqual(['50 克', 50, 58, 1.3])
  })

  it('套餐列表副标题：项数 + 取整热量', () => {
    expect(comboLine(3, 512.6)).toBe('3 项食物 · 513 kcal')
  })

  it('菜肴列表副标题：食材种数 + 取整热量', () => {
    expect(dishLine(2, 186.4)).toBe('2 种食材 · 186 kcal')
  })

  it('收藏列表副标题带每 100g 口径与份量标签', () => {
    expect(favoriteLine(favoriteFromFood(RICE))).toBe('每 100g · 116 千卡 · 小碗')
  })

  it('包装食品列表副标题显示条形码', () => {
    expect(packagedLine('6901234567892')).toBe('条形码 6901234567892')
  })
})

/* ── 四、文案单一真源（两端页面零裸中文） ─────────────────────── */

describe('我的食物 · 文案同源', () => {
  it('主端页面剥离注释后不含裸中文（文案全部来自 shared）', () => {
    expect(/[\u4e00-\u9fa5]/.test(stripComments(WEB()))).toBe(false)
  })

  it('小程序端页面剥离注释后不含裸中文（文案全部来自 shared）', () => {
    expect(/[\u4e00-\u9fa5]/.test(stripComments(MINI()))).toBe(false)
  })

  it('两端页面都从 @dbee/shared 取文案与纯函数', () => {
    expect([WEB(), MINI()].every((x) => x.includes("from '@dbee/shared'"))).toBe(true)
  })

  it('公开开关文案诚实降级：只保存选择、不宣称已展示给他人', () => {
    expect(MY_FOOD_PUBLIC_HINT.includes('不会展示给其他人')).toBe(true)
  })

  it('包装食品上传文案诚实降级：当前仅自己可见', () => {
    expect(MY_FOOD_PACKAGED_BANNER.includes('仅自己可见')).toBe(true)
  })

  it('自定义食物提示创建后不可修改', () => {
    expect(MY_FOOD_CUSTOM_IMMUTABLE_HINT.includes('不可以修改')).toBe(true)
  })

  it('选择器计数文案来自 shared（已选 N 项）', () => {
    expect(MY_FOOD_PICKER_SELECTED(3)).toBe('已选 3 项')
  })
})

/* ── 五、页面结构与数据层锚点 ─────────────────────────────────── */

describe('我的食物 · 结构对齐', () => {
  it('hub 五行顺序与参考图一致：收藏 / 套餐 / 自定义 / 包装 / 菜肴', () => {
    expect(MY_FOOD_HUB.map((h) => h.key)).toEqual(['favorite', 'combo', 'custom', 'packaged', 'dish'])
  })

  it('hub 右侧胶囊只给自定义/包装/菜肴（收藏与套餐无胶囊）', () => {
    expect(MY_FOOD_HUB.map((h) => h.action)).toEqual(['', '', '添加', '上传', '添加'])
  })

  it('两端都渲染 MY_FOOD_HUB.map 五行入口', () => {
    expect([WEB(), MINI()].every((x) => x.includes('MY_FOOD_HUB.map'))).toBe(true)
  })

  it('两端都同时加载套餐（listRecipes）与 my_foods（listMyFoods）', () => {
    expect([WEB(), MINI()].every((x) => x.includes('listRecipes') && x.includes('listMyFoods'))).toBe(true)
  })

  it('两端保存：套餐走 saveRecipe，其余四类走 saveMyFood', () => {
    expect([WEB(), MINI()].every((x) => x.includes('saveRecipe(') && x.includes('saveMyFood('))).toBe(true)
  })

  it('两端删除：套餐走 deleteRecipe，my_foods 记录走 deleteMyFood', () => {
    expect([WEB(), MINI()].every((x) => x.includes('deleteRecipe(') && x.includes('deleteMyFood('))).toBe(true)
  })

  it('两端四类表单校验全部走 shared validate*', () => {
    expect([WEB(), MINI()].every((x) => ['validateCombo(', 'validateCustomFood(', 'validateDish(', 'validatePackaged('].every((k) => x.includes(k)))).toBe(true)
  })

  it('两端能量环与单位切换走 shared 纯函数', () => {
    expect([WEB(), MINI()].every((x) => ['energyShare(', 'energyToKcal(', 'convertEnergyValue('].every((k) => x.includes(k)))).toBe(true)
  })

  it('主端拍照走 takePhoto + compressImage', () => {
    expect(WEB().includes('takePhoto(') && WEB().includes('compressImage(')).toBe(true)
  })

  it('主端扫码复用 Scanner 组件', () => {
    expect(WEB().includes('<Scanner')).toBe(true)
  })

  it('小程序端拍照走 Taro.chooseImage + compressImage', () => {
    expect(MINI().includes('Taro.chooseImage(') && MINI().includes('compressImage(')).toBe(true)
  })

  it('小程序端扫码走 Taro.scanCode 且限定条码类型', () => {
    expect(MINI().includes("Taro.scanCode({ scanType: ['barCode'] })")).toBe(true)
  })

  it('两端页面不手写 toFixed（数值口径统一走 roundTo）', () => {
    expect([stripComments(WEB()), stripComments(MINI())].every((x) => !x.includes('.toFixed('))).toBe(true)
  })

  it('选择器点「添加」必须可见反馈：两端都显示提示与已选计数，不在 picker 隐藏', () => {
    expect([stripComments(WEB()), stripComments(MINI())].every((x) =>
      x.includes('MY_FOOD_PICKER_SELECTED(') && x.includes('MY_FOOD_ADDED_ITEM(') && !x.includes("view !== 'picker'"))).toBe(true)
  })

  it('公开开关已下线：两端不再渲染切换控件与「是否公开」文案（字段保留供未来公开广场）', () => {
    expect([stripComments(WEB()), stripComments(MINI())].every((x) => !x.includes('mf-switch') && !x.includes('isPublic') && !x.includes('MY_FOOD_LABEL_PUBLIC'))).toBe(true)
  })

  it('主端加载失败提供重试按钮（闭环，不留死路）', () => {
    expect(WEB().includes('{MY_FOOD_ACTION_RETRY}') && WEB().includes('setReloadKey((k) => k + 1)')).toBe(true)
  })
})

describe('我的食物 · 数据层与迁移 0075', () => {
  it('两端 api 的 db 表白名单都含 my_foods', () => {
    expect([WEB_API(), MINI_API()].every((x) => x.includes("'my_foods'"))).toBe(true)
  })

  it('两端 api 都导出 listMyFoods / saveMyFood / deleteMyFood', () => {
    expect([WEB_API(), MINI_API()].every((x) => ['export async function listMyFoods', 'export async function saveMyFood', 'export async function deleteMyFood'].every((k) => x.includes(k)))).toBe(true)
  })

  it('两端 saveRecipe 支持套餐扩展字段 note/cover/is_public', () => {
    expect([WEB_API(), MINI_API()].every((x) => x.includes('saveRecipe(') && x.includes('is_public?: boolean'))).toBe(true)
  })

  it('迁移 0075 文件存在', () => {
    expect(existsSync(join(ROOT, 'db/migrations/0075-my-foods.sql'))).toBe(true)
  })

  it('迁移 0075 新建 my_foods 并按 kind 约束四类', () => {
    expect(MIG().includes('CREATE TABLE IF NOT EXISTS public.my_foods') && MIG().includes("kind IN ('favorite', 'custom', 'packaged', 'dish')")).toBe(true)
  })

  it('迁移 0075 四条 owner-only 策略齐全且启用 RLS', () => {
    expect(['my_foods_select_own', 'my_foods_insert_own', 'my_foods_update_own', 'my_foods_delete_own'].every((n) => MIG().includes(`CREATE POLICY ${n}`)) && MIG().includes('ENABLE ROW LEVEL SECURITY')).toBe(true)
  })

  it('迁移 0075 对 PUBLIC/anon 收回权限、只授予 authenticated', () => {
    expect(MIG().includes('REVOKE ALL ON public.my_foods FROM PUBLIC, anon') && MIG().includes('GRANT SELECT, INSERT, UPDATE, DELETE ON public.my_foods TO authenticated')).toBe(true)
  })

  it('迁移 0075 覆盖 delete_own_account 并把 my_foods 加入注销清单', () => {
    expect(MIG().includes('CREATE OR REPLACE FUNCTION public.delete_own_account(p_confirm text)') && MIG().includes("'my_foods'")).toBe(true)
  })

  it('迁移 0075 登记 schema_migrations 并通知 PostgREST 重载', () => {
    expect(MIG().includes("'0075', 'my-foods'") && MIG().includes("NOTIFY pgrst, 'reload schema'")).toBe(true)
  })
})

/* ── 六、小程序端 UI/逻辑对齐主端（2026-12-17 重写 mini 后钉住） ───────── */

const MINI_CSS = () => rd('mini/src/components/MyPageSheets.scss')
const WEB_CSS = () => rd('src/styles.css')

/** 从 className 字符串/模板（去掉 ${...} 动态段）提取 mf- 开头的类名。 */
function mfClasses(src: string): string[] {
  const out = new Set<string>()
  for (const m of src.matchAll(/className=(?:'([^']*)'|"([^"]*)"|\{`([^`]*)`\})/g)) {
    const raw = m[1] ?? m[2] ?? m[3] ?? ''
    for (const t of raw.replace(/\$\{[^}]*\}/g, ' ').split(/\s+/)) if (t.startsWith('mf-')) out.add(t)
  }
  return [...out]
}

describe('我的食物 · 小程序端 UI/逻辑对齐主端', () => {
  it('两端表单/摘要/列表共用同一批 mf-* 结构锚点（35 类）', () => {
    const shared = [
      'mf-hub-row', 'mf-hub-main', 'mf-hub-title', 'mf-hub-sub', 'mf-pill', 'mf-top-actions',
      'mf-item', 'mf-item-main', 'mf-item-name', 'mf-item-sub', 'mf-thumb', 'mf-empty-title',
      'mf-cover-actions', 'mf-field', 'mf-field-label', 'mf-input', 'mf-unit-text', 'mf-textarea',
      'mf-seg', 'mf-section-head', 'mf-section-label', 'mf-macros', 'mf-macro', 'mf-macro-name',
      'mf-macro-pct', 'mf-macro-g', 'mf-dot', 'mf-grams', 'mf-summary', 'mf-ring', 'mf-ring-center',
      'mf-ring-kcal', 'mf-ring-unit', 'mf-photo-side', 'mf-req',
    ]
    expect([stripComments(WEB()), stripComments(MINI())].every((x) => shared.every((k) => x.includes(k)))).toBe(true)
  })

  it('小程序端用到的每个 mf-* 类名都在自身样式表有定义（不悬空）', () => {
    const css = MINI_CSS()
    expect(mfClasses(MINI()).filter((c) => !css.includes('.' + c))).toEqual([])
  })

  it('小程序端样式表不再残留旧版废弃类（mf-switch / mf-banner / mf-pad0）', () => {
    expect([MINI(), MINI_CSS()].every((x) => !x.includes('mf-switch') && !x.includes('mf-banner') && !x.includes('mf-pad0'))).toBe(true)
  })

  it('小程序端能量环改三段 SVG data URI（旋转 -90°，与主端内联 svg 同构）', () => {
    const m = MINI()
    expect(m.includes('macroRingUri(') && m.includes('rotate(-90 50 50)') && m.includes('<circle') && m.includes('stroke-dasharray') && m.includes('mf-ring-img')).toBe(true)
    expect(WEB().includes('<svg') && WEB_CSS().includes('rotate(-90deg)')).toBe(true)
  })

  it('两端加载失败都提供可见重试（重试按钮 + reloadKey 重拉）', () => {
    const need = ['MY_FOOD_ACTION_RETRY', 'setReloadKey((k) => k + 1)', 'reloadKey']
    expect([WEB(), MINI()].every((x) => need.every((k) => x.includes(k)))).toBe(true)
  })

  it('两端视图/提示/重载变化后回到顶部（主端 scrollTop=0 / 小程序双锚点 scrollIntoView）', () => {
    expect(WEB().includes("closest('.sheet-body')") && /scrollTop\s*=\s*0/.test(WEB())).toBe(true)
    expect(MINI().includes('scrollIntoView={anchor}') && MINI().includes("id='mf-top-a'") && MINI().includes("id='mf-top-b'")).toBe(true)
  })

  it('两端选图失败提示 MY_FOOD_ERR_PHOTO，小程序端取消选图静默不报错', () => {
    expect([WEB(), MINI()].every((x) => x.includes('MY_FOOD_ERR_PHOTO'))).toBe(true)
    expect(/if \(!\/cancel\/i\.test\(text\)\) setMsg\(\{ kind: 'err', text: MY_FOOD_ERR_PHOTO \}\)/.test(MINI())).toBe(true)
  })

  it('小程序端三张表单 CTA 与主端同构：校验不通过置灰且点击不提交', () => {
    const m = MINI()
    expect(m.includes('canSubmitCombo') && m.includes('canSubmitDish') && m.includes('canSubmitPackaged')).toBe(true)
    expect(m.includes('if (canSubmitCombo) void submitCombo()') && m.includes('if (canSubmitDish) void submitDish()') && m.includes('if (canSubmitPackaged) void submitPackaged()')).toBe(true)
  })

  it('小程序端占位符色与必填星号对齐主端（PH_STYLE #757067 / mf-req 红号）', () => {
    const m = MINI()
    expect(m.includes("const PH_STYLE = 'color:#757067'")).toBe(true)
    expect((m.match(/placeholderStyle=\{PH_STYLE\}/g) || []).length).toBeGreaterThanOrEqual(10)
    expect(MINI_CSS().includes('.mf-req') && MINI_CSS().includes('color: #d05c4e')).toBe(true)
  })

  it('小程序端样式按主端 ×2 对齐（圆角/摘要环/CTA 禁用/照片位）', () => {
    const css = MINI_CSS()
    for (const k of ['.mf-sheet', '.mf-card.list', '.mf-ring-img', '.mf-cta.disabled', '.mf-photo-side', '.mf-empty-state', '.mf-top-anchor']) {
      expect(css).toContain(k)
    }
    expect(css.includes('opacity: 0.45') && css.includes('height: 100px') && css.includes('width: 184px')).toBe(true)
  })
})
