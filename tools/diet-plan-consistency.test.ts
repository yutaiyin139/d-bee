import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { HEALTH_PLAN_CHANGE_WONT } from '@dbee/shared'
import {
  DIET_PLAN_FEATURED_IDS, DIET_PLAN_FILTERS, buildCustomDietPlan, customDietFoodIds, dietDayTotals, dietEditorStops,
  dietEditorToServeQty, dietEditorUnits, dietFoodById, dietFoodPortion, dietFoods, dietLine, dietPlanById,
  dietPlanCanStart, dietPlanDayIndex, dietPlanFoodDaily, dietPlanGallery, dietPlanIsSame, dietPlanMatches, dietPlanPauseDayIndex, dietPlanProfileBudgetNote,
  dietPlanResumeStartOn, dietPlanTemplates, dietServeMeasure, rescaleDietPlanToBudget,
  dietServeQtyToShown,
} from '@dbee/shared'

describe('饮食计划目录', () => {
  it('模板正好 84 份，且每份都有依据', () => {
    const plans = dietPlanTemplates()
    expect(plans.length).toBe(84)
    expect(plans.every((plan) => plan.evidence.trim().length > 0 && plan.meals.length === plan.days)).toBe(true)
  })

  it('每项食材都能在食物库里找到', () => {
    const missing = dietPlanTemplates().flatMap((plan) => plan.meals.flatMap((day) =>
      ['breakfast', 'lunch', 'dinner', 'snack'].flatMap((slot) => {
        const items = day[slot as 'breakfast'] ?? []
        return items.filter((item) => !dietFoodById(item.food)).map((item) => `${plan.id}:${item.food}`)
      }),
    ))
    expect(missing).toEqual([])
  })

  it('推荐位都在目录里', () => {
    expect(DIET_PLAN_FEATURED_IDS.every((id) => dietPlanById(id))).toBe(true)
  })

  it('「经典」能匹配经典饮食法', () => {
    expect(dietPlanTemplates().filter((plan) => dietPlanMatches(plan, '经典')).every((plan) => plan.cat.includes('经典'))).toBe(true)
  })

  it('分类筛选包含推荐位，身材管理只有 breast 一份也能点出来', () => {
    // 🔴 2026-12-22（#31/C2 第五轮）：原分类名「丰胸」是疗效声称（2.3.14 无法验证的产品声明），
    //    且该计划原 title「拒绝“飞机场”· 丰胸食谱」含身材羞辱词，已改为「胸部训练 · 均衡食谱」
    //    并移出 featured 精选位（不再出现在计划页首屏「为你推荐」）。分类语义等价迁移到「身材管理」
    //    （apple7/pear7/fruit7 的 tag 早已标注「身材管理 · 7天」，该词是既有分类词）。
    //    断言结构不变：单份分类仍必须能被点出来（筛选条是 cat.includes 子串匹配）。
    const plans = dietPlanTemplates()
    const shape = dietPlanGallery(plans, DIET_PLAN_FEATURED_IDS, '身材管理')
    expect(plans.filter((plan) => plan.cat === '身材管理').map((plan) => plan.id)).toEqual(['breast'])
    expect(shape.featured).toEqual([])
    expect(shape.more.map((plan) => plan.id)).toEqual(['breast'])
    const muscle = dietPlanGallery(plans, DIET_PLAN_FEATURED_IDS, '增肌')
    expect(muscle.more.map((plan) => plan.id).sort()).toEqual(['muscle-fit', 'muscle-hi', 'muscle-std', 'muscle30', 'shape7'])
    const all = dietPlanGallery(plans, DIET_PLAN_FEATURED_IDS, '全部')
    expect(all.featured.map((plan) => plan.id)).toEqual([...DIET_PLAN_FEATURED_IDS])
    expect(all.more.some((plan) => DIET_PLAN_FEATURED_IDS.includes(plan.id as typeof DIET_PLAN_FEATURED_IDS[number]))).toBe(false)
    expect(all.featured.length + all.more.length).toBe(plans.length)
  })

  it('分类词和整改后的口径一致，不含疗效或急救暗示', () => {
    // 🔴 「丰胸」（疗效声称）与「短期急救」（医疗紧急处置暗示）已分别改为
    //    「身材管理」与「短期调整」。这两个词被打进 iOS bundle 的筛选条并在两端计划页渲染，
    //    属审核员可见内容，不得回退。
    expect([...DIET_PLAN_FILTERS]).toEqual(['全部', '减脂', '增肌', '身材管理', '明星同款', '轻断食', '经典', '场景跟吃', '短期调整', '调理养护'])
  })

  it('推荐位不含疗效或身材羞辱导向的计划', () => {
    // 精选位渲染在计划页首屏「为你推荐」，是审核员打开 App 第一眼看到的内容。
    // breast（原「丰胸食谱」）已移出；此断言防止它或同类计划被重新加入。
    const plans = dietPlanTemplates()
    const RISKY = /丰胸|飞机场|暴瘦|速瘦|急速瘦|极速|掉秤|瘦出|骨感|急救|美白|祛痘|祛湿|痛经|脱发|糖友|稳糖|清肠|排毒|刮油|补血气/
    const bad = DIET_PLAN_FEATURED_IDS
      .map((id) => plans.find((p) => p.id === id))
      .filter((p) => p && RISKY.test([p.title, p.desc, p.tag, p.cat].filter(Boolean).join(' ')))
      .map((p) => `${p!.id}「${p!.title}」`)
    expect(bad).toEqual([])
    expect(DIET_PLAN_FEATURED_IDS).not.toContain('breast')
  })

  it('鳕鱼 1 克按 100 克参考量折算，份数最多 12、克数到 500', () => {
    const cod = dietFoods().find((food) => food.name === '鳕鱼')
    expect(cod?.serve).toBe('100克')
    expect(dietEditorUnits(cod!)).toEqual(['份', '克'])
    expect(dietEditorStops('份').at(-1)).toBe(12)
    expect(dietEditorStops('克')).toHaveLength(501)
    expect(dietEditorToServeQty(cod!, 1, '克')).toBeCloseTo(0.01)
    expect(Math.round(cod!.kcal * dietEditorToServeQty(cod!, 1, '克'))).toBe(Math.round(cod!.kcal / 100))
    expect(dietEditorToServeQty(cod!, 1, '份')).toBe(1)
    expect(dietServeQtyToShown(cod!, 1, '克')).toBe(100)
    expect(Math.round(cod!.protein * 0.01 * 10) / 10).toBe(0.2)
    expect(dietFoodPortion(cod!, 1)).toBe('100 克')
    expect(dietFoodPortion(cod!, 0.01)).toBe('1 克')
    const rice = dietFoods().find((food) => food.name === '米饭')
    expect(dietEditorUnits(rice!)).toEqual(['碗'])
    expect(dietEditorToServeQty(rice!, 2, '碗')).toBe(2)
    expect(dietFoodPortion(rice!, 2)).toBe('2 碗')
    const egg = dietFoods().find((food) => food.name === '鸡蛋')
    expect(dietEditorUnits(egg!)).toEqual(['小', '中', '大'])
    expect(dietEditorToServeQty(egg!, 1, '小')).toBe(0.5)
    expect(dietEditorToServeQty(egg!, 1, '中')).toBe(1)
    expect(dietEditorToServeQty(egg!, 1, '大')).toBe(1.5)
    expect(Math.round(egg!.kcal * dietEditorToServeQty(egg!, 1, '小'))).toBe(34)
    expect(Math.round(egg!.kcal * dietEditorToServeQty(egg!, 1, '大'))).toBe(102)
    expect(dietServeQtyToShown(egg!, 1.5, '大')).toBe(1)
    const dates = dietFoods().find((food) => food.name === '红枣')
    expect(dietEditorUnits(dates!)).toEqual(['份', '颗'])
    expect(dietEditorToServeQty(dates!, 1, '份')).toBe(1)
    expect(dietEditorToServeQty(dates!, 1, '颗')).toBeCloseTo(1 / 3)
    expect(dietServeQtyToShown(dates!, 1, '颗')).toBe(3)
    expect(dietFoodPortion(dates!, 1)).toBe('3 颗')
    const avocado = dietFoods().find((food) => food.name === '牛油果')
    expect(dietEditorUnits(avocado!)).toEqual(['份', '个'])
    expect(dietEditorToServeQty(avocado!, 1, '个')).toBe(2)
    expect(dietFoodPortion(avocado!, 1)).toBe('0.5 个')
    const nuts = dietFoods().find((food) => food.name === '混合坚果')
    expect(dietEditorUnits(nuts!)).toEqual(['小把'])
    expect(dietEditorToServeQty(nuts!, 1, '小把')).toBe(1)
  })

  it('没有克数参考的食物不提供克，有克数参考的 1 份等于参考克数', () => {
    for (const food of dietFoods()) {
      const units = dietEditorUnits(food)
      const serve = dietServeMeasure(food.serve)
      expect(units.includes('毫升')).toBe(false)
      if (!serve.unit.includes('克')) expect(units.includes('克')).toBe(false)
      expect(dietEditorStops(units[0]).at(-1)).toBe(units[0] === '克' ? 500 : 12)
      if (serve.unit.includes('克')) {
        expect(units).toEqual(['份', '克'])
        expect(dietEditorStops('克').at(-1)).toBe(500)
        expect(dietServeQtyToShown(food, 1, '克')).toBe(serve.amount)
        expect(dietEditorToServeQty(food, serve.amount, '克')).toBeCloseTo(1)
        expect(dietFoodPortion(food, 1)).toBe(`${serve.amount} 克`)
      } else if (units.includes('份')) {
        expect(dietEditorToServeQty(food, 1, '份')).toBe(1)
        expect(dietEditorToServeQty(food, serve.amount, serve.unit)).toBeCloseTo(1)
      } else {
        expect(dietEditorToServeQty(food, 1, units.includes('中') ? '中' : serve.unit)).toBe(1)
      }
      if (units.includes('小') && units.includes('大')) {
        expect(dietEditorToServeQty(food, 1, '小')).toBeLessThan(dietEditorToServeQty(food, 1, '中'))
        expect(dietEditorToServeQty(food, 1, '中')).toBeLessThan(dietEditorToServeQty(food, 1, '大'))
      }
      for (const unit of units) {
        const qty = dietEditorToServeQty(food, 1, unit)
        expect(qty).toBeGreaterThan(0)
        const shown = dietServeQtyToShown(food, qty, unit)
        expect(dietEditorToServeQty(food, shown, unit)).toBeCloseTo(qty)
      }
      if (units.length > 1) {
        const distinct = new Set(units.map((unit) => dietEditorToServeQty(food, 1, unit)))
        expect(distinct.size).toBe(units.length)
      }
    }
  })

  it('食材日均等于各天合计的平均，不改写模板标注', () => {
    const plan = dietPlanById('fat-light')
    expect(plan).toBeTruthy()
    const mean = Math.round(plan!.meals.reduce((sum, day) => sum + dietDayTotals(day).kcal, 0) / plan!.meals.length)
    expect(dietPlanFoodDaily(plan!)).toBe(mean)
    expect(plan!.daily).toBe(1180)
  })

  it('参考食谱用传入的预算，不写公斤数', () => {
    const plan = buildCustomDietPlan({ days: 8, goalLabel: '减脂', dailyBudget: 1600 })
    expect(plan?.daily).toBe(1600)
    expect(plan?.expected).toBe('')
    expect(plan?.days).toBe(8)
    expect(dietLine(plan!.meals[0].breakfast[0])?.name).toBe('豆浆')
    expect(Math.abs(dietDayTotals(plan!.meals[0]).kcal - 1600)).toBeLessThanOrEqual(15)
  })

  it('没有预算时不生成参考食谱', () => {
    expect(buildCustomDietPlan({ days: 7, goalLabel: '减脂', dailyBudget: null })).toBeNull()
    expect(buildCustomDietPlan({ days: 7, goalLabel: '减脂', dailyBudget: 0 })).toBeNull()
  })

  it('参考食谱的封面和三日食材可以提前取出', () => {
    const ids = customDietFoodIds()
    expect(ids.length).toBeGreaterThan(0)
    expect(ids.every((id) => dietFoodById(id))).toBe(true)
    expect(buildCustomDietPlan({ days: 7, goalLabel: '减脂', dailyBudget: 1500 })?.image).toBe('/plan-covers/custom.jpg')
  })

  it('参考食谱按三日轮换排满，食材都能在食物库里对上', () => {
    const plan = buildCustomDietPlan({ days: 6, goalLabel: '减脂', dailyBudget: 1800 })
    expect(plan?.days).toBe(7)
    expect(plan?.expected).toBe('')
    expect(plan?.meals.length).toBe(7)
    expect(plan?.meals[3].breakfast.map((item) => item.food)).toEqual(plan?.meals[0].breakfast.map((item) => item.food))
    expect(plan?.meals[3].breakfast.map((item) => item.qty)).toEqual(plan?.meals[0].breakfast.map((item) => item.qty))
    expect(plan?.meals[4].lunch.map((item) => item.food)).toEqual(plan?.meals[1].lunch.map((item) => item.food))
    const ids = plan!.meals.flatMap((day) => ['breakfast', 'lunch', 'dinner'].flatMap((slot) => (day[slot as 'breakfast'] ?? []).map((item) => item.food)))
    expect(ids.every((id) => dietFoodById(id))).toBe(true)
    expect(plan!.meals.every((day) => Math.abs(dietDayTotals(day).kcal - 1800) <= 15)).toBe(true)
    const chicken = dietLine(plan!.meals[0].lunch[1])
    expect(chicken?.name).toBe('鸡胸肉')
    expect(chicken?.grams).toBeGreaterThan(0)
    const long = buildCustomDietPlan({ days: 200, goalLabel: '保持', dailyBudget: 2000 })
    expect(long?.days).toBe(90)
  })

  it('执行日按开始日计算，超出后停在最后一天', () => {
    expect(dietPlanDayIndex('2026-11-01', '2026-11-03', 7)).toEqual({ index: 2, state: 'active' })
    expect(dietPlanDayIndex('2026-11-01', '2026-11-20', 7)?.state).toBe('after')
    expect(dietPlanDayIndex('2026-11-01', '2026-10-30', 7)?.state).toBe('before')
  })

  it('暂停记下当天的 0-based 天序号', () => {
    expect(dietPlanPauseDayIndex('2026-11-01', '2026-11-03', 7)).toBe(2)
  })

  it('暂停第 1 天记下 0', () => {
    expect(dietPlanPauseDayIndex('2026-11-01', '2026-11-01', 7)).toBe(0)
  })

  it('到期后不暂停返回 null', () => {
    expect(dietPlanPauseDayIndex('2026-11-01', '2026-11-20', 7)).toBeNull()
  })

  it('恢复把开始日平移到恢复当天仍是第 N 天', () => {
    expect(dietPlanResumeStartOn('2026-12-20', 2)).toBe('2026-12-18')
  })

  it('恢复第 1 天时开始日就是当天', () => {
    expect(dietPlanResumeStartOn('2026-12-20', 0)).toBe('2026-12-20')
  })

  it('平移跨月也正确', () => {
    expect(dietPlanResumeStartOn('2026-12-03', 5)).toBe('2026-11-28')
  })

  it('非法暂停天数返回 null', () => {
    expect(dietPlanResumeStartOn('2026-12-20', -1)).toBeNull()
    expect(dietPlanResumeStartOn('2026-12-20', 1.5)).toBeNull()
  })

  it('食谱热量和体重方案差得开才提示，30 千卡以内视为同一档', () => {
    expect(dietPlanProfileBudgetNote(1600, 2000)).toContain('2000')
    expect(dietPlanProfileBudgetNote(1600, 1620)).toBeNull()
    expect(dietPlanProfileBudgetNote(1600, null)).toBeNull()
    expect(dietPlanProfileBudgetNote(1600, 0)).toBeNull()
  })

  it('按新预算重排每一天，原来的食谱份量不动', () => {
    const plan = buildCustomDietPlan({ days: 7, goalLabel: '减脂', dailyBudget: 1600 })
    expect(plan).not.toBeNull()
    const before = plan!.meals[0].lunch.map((item) => item.qty)
    const next = rescaleDietPlanToBudget(plan!, 2000)
    expect(next.daily).toBe(2000)
    expect(next.meals.every((day) => Math.abs(dietDayTotals(day).kcal - 2000) <= 15)).toBe(true)
    expect(plan!.daily).toBe(1600)
    expect(plan!.meals[0].lunch.map((item) => item.qty)).toEqual(before)
    expect(rescaleDietPlanToBudget(plan!, 0).daily).toBe(1600)
  })

  it('两端都在执行中的食谱上标出差额，自定义食谱可以重排', () => {
    const pages = [
      'src/pages/PlanScreen.tsx',
      'mini/src/pages/plan/plan.tsx',
      'src/components/TodayPlanCard.tsx',
      'mini/src/components/TodayPlanCard.tsx',
    ].map((path) => readFileSync(path, 'utf8'))
    expect(pages.every((text) => text.includes('dietPlanProfileBudgetNote'))).toBe(true)
    expect(pages.slice(0, 2).every((text) => text.includes('按新预算重排') && text.includes('rescaleDietPlanToBudget'))).toBe(true)
    expect(pages.slice(2).every((text) => text.includes('打开计划后可以按新预算重排'))).toBe(true)
    expect(pages.slice(2).every((text) => text.includes('useState(true)') && text.includes('checkup-toggle') && text.includes('展开'))).toBe(true)
    expect(pages[3].includes('plan-today-line') && pages[3].includes("collapsed ? '展开' : '收起'")).toBe(true)
    expect(pages[2].includes('onOpenPlan(placed.index)')).toBe(true)
    expect(pages[3].includes('stageOpenPlanDay(openIndex)')).toBe(true)
    expect(pages.slice(0, 2).every((text) => text.includes('执行中：第 ') && text.includes('plan-day-today') && text.includes('今天'))).toBe(true)
    expect(pages[0].includes('focusDay') && pages[1].includes('takeOpenPlanDay')).toBe(true)
    expect(HEALTH_PLAN_CHANGE_WONT).toContain('正在执行的参考食谱')
  })
})

describe('计划数量上限（同时最多 2 份未结束）', () => {
  it('暂停模式：已有 2 份时禁止开始（会挤成 3 份）', () => {
    expect(dietPlanCanStart(0, 'pause')).toBe(true)
    expect(dietPlanCanStart(1, 'pause')).toBe(true)
    expect(dietPlanCanStart(2, 'pause')).toBe(false)
    expect(dietPlanCanStart(3, 'pause')).toBe(false)
  })

  it('结束模式：结束旧 active 释放名额，已有 2 份仍可开始（持平），3 份才禁止', () => {
    expect(dietPlanCanStart(0, 'end')).toBe(true)
    expect(dietPlanCanStart(1, 'end')).toBe(true)
    expect(dietPlanCanStart(2, 'end')).toBe(true)
    expect(dietPlanCanStart(3, 'end')).toBe(false)
  })

  it('上限常量是 2，两端数据层都走同一纯函数判断', () => {
    const remote = [
      'src/lib/dietPlanRemote.ts',
      'mini/src/lib/dietPlanRemote.ts',
    ].map((path) => readFileSync(path, 'utf8'))
    expect(remote.every((text) => text.includes('dietPlanCanStart') && text.includes('countOpenRuns'))).toBe(true)
    expect(remote.every((text) => text.includes('同时最多保留 2 份计划'))).toBe(true)
  })
})

describe('不允许同时存在两份相同计划', () => {
  it('模板计划按 id 判重；自定义计划同 id 但标题不同（天数/目标）判为不同', () => {
    const a = { id: 'carb7', title: '碳水循环 · 7天' }
    const b = { id: 'carb7', title: '碳水循环 · 7天' }
    expect(dietPlanIsSame(a, b)).toBe(true)
    expect(dietPlanIsSame(a, { id: 'carb7', title: '碳水循环 · 14天' })).toBe(false)
    expect(dietPlanIsSame(a, { id: 'keto7', title: '碳水循环 · 7天' })).toBe(false)
    const c1 = { id: 'custom', title: '减脂 · 7天参考食谱' }
    const c2 = { id: 'custom', title: '减脂 · 7天参考食谱' }
    const c3 = { id: 'custom', title: '减脂 · 14天参考食谱' }
    expect(dietPlanIsSame(c1, c2)).toBe(true)
    expect(dietPlanIsSame(c1, c3)).toBe(false)
  })

  it('两端开始计划前都调用 dietPlanIsSame 拦截重复计划', () => {
    const pages = ['src/pages/PlanScreen.tsx', 'mini/src/pages/plan/plan.tsx'].map((path) => readFileSync(path, 'utf8'))
    expect(pages.every((text) => text.includes('dietPlanIsSame') && text.includes('无需重复开始'))).toBe(true)
    expect(pages.every((text) => text.includes('已经在「已暂停」里了'))).toBe(true)
  })

  // 2026-12-13 回归：CTA「开始执行」是 position:fixed 悬浮屏底，拦截提示若走流内
  // message 会落在页面末尾（打开详情默认在顶部）→ 用户「点了没反应」。必须走固定提示条。
  it('两端重复计划拦截提示走 flashBlockToast（共 3 处调用 + 1 处定义 ≥4 次）', () => {
    const pages = ['src/pages/PlanScreen.tsx', 'mini/src/pages/plan/plan.tsx'].map((path) => readFileSync(path, 'utf8'))
    expect(pages.every((text) => (text.match(/flashBlockToast\(/g) || []).length >= 4)).toBe(true)
  })

  it('两端都渲染 plan-block-toast 固定提示容器', () => {
    const pages = ['src/pages/PlanScreen.tsx', 'mini/src/pages/plan/plan.tsx'].map((path) => readFileSync(path, 'utf8'))
    expect(pages.every((text) => text.includes('plan-block-toast'))).toBe(true)
  })
})
