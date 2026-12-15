import { useEffect, useRef, useState } from 'react'
import { Image, Input, ScrollView, Text, View } from '@tarojs/components'
import Taro, { useDidShow } from '@tarojs/taro'
import {
  DIET_FOOD_PHOTOS, DIET_MEAL_SLOTS, DIET_PLAN_FILTERS,
  buildCustomDietPlan, cloneDietPlan, dietDayTotals, dietLine, dietMacroSplit, dietPlanAddFood,
  dietPlanCalorieGapNote, dietPlanCanStart, dietPlanDayIndex, dietPlanIsSame, dietPlanProfileBudgetNote, rescaleDietPlanToBudget,
  dietEditorHint, dietEditorStops, dietEditorToServeQty, dietEditorUnits, dietPieceSize, dietPlanFoodDaily, dietPlanGallery,
  dietPlanRemoveFood, dietPlanReplaceFood, dietServeQtyToShown,
  dietSearchFoods, dietSlotItems, roundTo,
  type DietFood, type DietMealSlot, type DietPlan, type DietPlanRun,
} from '@dbee/shared'
import { getProfile, type Profile } from '../../lib/api'
import { dietAssetUrl, dietFoodPhotoUrl } from '../../lib/dietAsset'
import { endDietRun, fetchActiveDietRun, fetchDietCatalog, fetchPausedRuns, pauseDietRun, resumeDietRun, saveDietRunSnapshot, startDietRun } from '../../lib/dietPlanRemote'
import { peekOpenPlanDay, takeOpenPlanDay } from '../../lib/openPlanDay'
import { GOAL_LABELS, todayKey } from '../../lib/nutrition'
import { AppTabBar } from '../../components/AppTabBar'
import './plan.scss'

type ViewName = 'gallery' | 'detail' | 'search'

interface FoodContext {
  slot: DietMealSlot
  index: number | null
}

const FRACTIONS = [
  { label: '—', value: 0 },
  { label: '1/8', value: 1 / 8 },
  { label: '1/4', value: 1 / 4 },
  { label: '1/3', value: 1 / 3 },
  { label: '1/2', value: 1 / 2 },
  { label: '2/3', value: 2 / 3 },
  { label: '3/4', value: 3 / 4 },
]

function editorUnits(food: DietFood): string[] {
  return dietEditorUnits(food)
}

function normalizeEditorUnit(food: DietFood, unit: string): string {
  const list = editorUnits(food)
  if (list.includes(unit)) return unit
  if ((unit === '个' || unit === '') && list.includes('中')) return '中'
  return list[0] || '份'
}

function splitAmount(qty: number): { count: number; fraction: number } {
  const max = dietEditorStops('份').length - 1
  const safe = Math.max(0, qty)
  let count = Math.min(max, Math.floor(safe + 1e-6))
  const rest = safe - count
  let fraction = 0
  let gap = Number.POSITIVE_INFINITY
  for (const item of FRACTIONS) {
    const next = Math.abs(item.value - rest)
    if (next < gap) {
      gap = next
      fraction = item.value
    }
  }
  if (1 - rest + 1e-6 < gap && count < max) {
    count += 1
    fraction = 0
  }
  return { count, fraction }
}

function formatTotal(value: number): string {
  const rounded = roundTo(value, 2)
  return Number.isInteger(rounded) ? String(rounded) : String(rounded)
}

function wheelRowPx(): number {
  const width = Taro.getSystemInfoSync().windowWidth || 375
  return (88 * width) / 750
}

export default function PlanPage() {
  const [profile, setProfile] = useState<Profile | null>(null)
  const [filter, setFilter] = useState('全部')
  const [customDays, setCustomDays] = useState(7)
  const [view, setView] = useState<ViewName>('gallery')
  const [draft, setDraft] = useState<DietPlan | null>(null)
  const [dayIndex, setDayIndex] = useState(0)
  const [context, setContext] = useState<FoodContext | null>(null)
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState<DietFood | null>(null)
  const [qty, setQty] = useState(1)
  const [unit, setUnit] = useState('份')
  const [message, setMessage] = useState('')
  // 拦截提示（固定贴在 CTA 按钮上方）：CTA 是 fixed 悬浮，普通 message 在页面流末尾看不见
  const [blockToast, setBlockToast] = useState('')
  const blockToastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [foods, setFoods] = useState<DietFood[]>([])
  const [templates, setTemplates] = useState<DietPlan[] | null>(null)
  const [featuredIds, setFeaturedIds] = useState<string[]>([])
  const [run, setRun] = useState<DietPlanRun | null>(null)
  const [pausedRuns, setPausedRuns] = useState<DietPlanRun[]>([])
  const [startConfirm, setStartConfirm] = useState<DietPlan | null>(null)
  const [followsRun, setFollowsRun] = useState(false)
  const [loading, setLoading] = useState(true)
  const startingRef = useRef(false)
  const [openingFocused, setOpeningFocused] = useState(() => peekOpenPlanDay() != null)
  const openingRef = useRef(openingFocused)
  const viewRef = useRef<ViewName>('gallery')
  viewRef.current = view
  if (view === 'detail') openingRef.current = false

  useDidShow(() => {
    void (async () => {
      try {
        const [catalog, active, nextProfile] = await Promise.all([
          fetchDietCatalog(),
          fetchActiveDietRun(),
          getProfile().catch(() => null),
        ])
        setFoods(catalog.foods)
        setTemplates(catalog.plans)
        setFeaturedIds(catalog.featuredIds)
        setProfile(nextProfile)
        const pending = viewRef.current === 'gallery' ? takeOpenPlanDay() : null
        if (pending != null) openingRef.current = true
        if (viewRef.current === 'gallery') {
          setRun(active)
          setMessage('')
          void fetchPausedRuns().then((rows) => setPausedRuns(rows)).catch(() => {})
          if (pending != null && active) {
            openPlan(active.plan, pending, active, catalog.plans)
          } else if (pending != null || !openingRef.current) {
            openingRef.current = false
            setOpeningFocused(false)
          }
        }
      } catch (e) {
        if (viewRef.current === 'gallery') {
          setMessage(e instanceof Error ? e.message : '读取计划目录失败')
          setTemplates((current) => current ?? [])
        }
        openingRef.current = false
        setOpeningFocused(false)
      } finally {
        setLoading(false)
      }
    })()
  })

  const { featured, more } = dietPlanGallery(templates ?? [], featuredIds, filter)
  const showFeatured = filter === '全部'

  function openPlan(plan: DietPlan, dayIndexOverride?: number, activeRun: DietPlanRun | null = run, planList: DietPlan[] | null = templates) {
    const active = Boolean(activeRun && activeRun.plan.id === plan.id)
    const source = active && activeRun ? activeRun.plan : plan
    const cover = source.image || planList?.find((item) => item.id === source.id)?.image || ''
    setDraft(cloneDietPlan(cover === source.image ? source : { ...source, image: cover }))
    setFollowsRun(active)
    const placed = active && activeRun ? dietPlanDayIndex(activeRun.startedOn, todayKey(), source.days) : null
    const last = Math.max(0, source.meals.length - 1)
    const nextIndex = dayIndexOverride != null && Number.isInteger(dayIndexOverride)
      ? Math.min(Math.max(0, dayIndexOverride), last)
      : (placed?.state === 'active' ? placed.index : 0)
    setDayIndex(nextIndex)
    setMessage('')
    setBlockToast('')
    setOpeningFocused(false)
    setView('detail')
  }

  function openCustom() {
    const goalKey = profile?.goal === 'keep' || profile?.goal === 'gain' || profile?.goal === 'lose' ? profile.goal : 'lose'
    const plan = buildCustomDietPlan({
      days: customDays,
      goalLabel: GOAL_LABELS[goalKey],
      dailyBudget: profile?.daily_calorie_target ?? null,
    })
    if (!plan) {
      setMessage('还没有每日热量预算。先在「我的」里完善身体数据，再生成参考食谱。')
      return
    }
    setMessage('')
    setBlockToast('')
    setDraft(cloneDietPlan(plan))
    setFollowsRun(false)
    setDayIndex(0)
    setView('detail')
  }

  function remember(next: DietPlan) {
    setDraft(next)
    if (followsRun && run && run.plan.id === next.id) {
      const saved = { ...run, plan: next }
      setRun(saved)
      void saveDietRunSnapshot(next).catch(() => setMessage('修改还没保存到账号，请稍后重试'))
    }
  }

  useEffect(() => () => {
    if (blockToastTimer.current) clearTimeout(blockToastTimer.current)
  }, [])

  function flashBlockToast(hint: string) {
    setBlockToast(hint)
    if (blockToastTimer.current) clearTimeout(blockToastTimer.current)
    blockToastTimer.current = setTimeout(() => setBlockToast(''), 3600)
  }

  function startPlan() {
    if (!draft) return
    // 🔴 同一份计划不允许同时存在两份（执行中 + 已暂停各一份）。
    //    典型误操作：计划被暂停后再次打开点「开始执行」→ 重新插一条 active，
    //    与原来的 paused 记录并存，列表出现两份一模一样的计划。
    if (run && dietPlanIsSame(run.plan, draft)) {
      flashBlockToast(`「${draft.title}」正在执行中，无需重复开始。`)
      return
    }
    if (pausedRuns.some((row) => dietPlanIsSame(row.plan, draft))) {
      flashBlockToast(`「${draft.title}」已经在「已暂停」里了。返回列表点「恢复」继续，不要重复开始。`)
      return
    }
    // 🔴 计划数量上限：同时最多 2 份未结束计划（执行中 + 已暂停）。
    const openCount = (run ? 1 : 0) + pausedRuns.length
    if (!dietPlanCanStart(openCount, 'pause')) {
      flashBlockToast('同时最多保留 2 份计划。请先返回列表，结束一份（执行中或已暂停），再开始新的。')
      return
    }
    if (run) {
      setStartConfirm(draft)
      return
    }
    void doStart(draft, 'pause')
  }

  // 从后端重拉 run + pausedRuns，保证前端状态与权威数据一致
  async function refreshRuns() {
    try {
      const [active, paused] = await Promise.all([fetchActiveDietRun(), fetchPausedRuns()])
      setRun(active)
      setPausedRuns(paused)
    } catch {
      // 拉取失败时保留现有状态，不打断用户操作
    }
  }

  function doStart(plan: DietPlan, mode: 'pause' | 'end') {
    if (startingRef.current) return
    startingRef.current = true
    void startDietRun(plan, mode).then(async (saved) => {
      startingRef.current = false
      setDraft(cloneDietPlan(saved.plan))
      // 先落地接口返回的权威记录，详情页立即切到「执行中」；refreshRuns 只做校正
      setRun(saved)
      setFollowsRun(true)
      setStartConfirm(null)
      setMessage('已开始执行。今日页可以按这一天的食材记入，记入后才算吃过。')
      // 开始完成后主动退回列表（上一个页面），不必再点一次返回（2026-12-13 用户反馈）
      setView('gallery')
      await refreshRuns()
    }).catch((e) => {
      startingRef.current = false
      setMessage(e instanceof Error ? e.message : '开始计划失败')
    })
  }

  function stopPlan() {
    const id = run?.id
    void endDietRun(id).then(() => {
      setRun(null)
      setFollowsRun(false)
      // 结束后主动退回列表：已结束的计划不该停留在详情页（2026-12-13 用户反馈）
      setView('gallery')
      setMessage('已结束这份计划。今天已经记入的饮食还在。')
    }).catch((e) => setMessage(e instanceof Error ? e.message : '结束计划失败'))
  }

  function pausePlan() {
    if (!run) return
    void pauseDietRun(run.id).then(() => {
      setRun(null)
      setFollowsRun(false)
      setPausedRuns((rows) => [run, ...rows.filter((row) => row.id !== run.id)])
      setMessage('已暂停这份计划。恢复时从今天继续，不跳天。')
    }).catch((e) => setMessage(e instanceof Error ? e.message : '暂停计划失败'))
  }

  function resumePlan(id: number) {
    if (startingRef.current) return
    startingRef.current = true
    void resumeDietRun(id).then(async (saved) => {
      startingRef.current = false
      setDraft(cloneDietPlan(saved.plan))
      setRun(saved)
      setFollowsRun(true)
      setMessage('已恢复这份计划。')
      await refreshRuns()
    }).catch((e) => {
      startingRef.current = false
      setMessage(e instanceof Error ? e.message : '恢复计划失败')
    })
  }

  function openSearch(slot: DietMealSlot, index: number | null) {
    setContext({ slot, index })
    setQuery('')
    setPicked(null)
    setQty(1)
    setUnit('份')
    setView('search')
  }

  function confirmFood() {
    if (!draft || !context || !picked || qty <= 0) return
    const item = { food: picked.id, qty, unit: unit || picked.units[0] || '份' }
    const next = context.index == null
      ? dietPlanAddFood(draft, dayIndex, context.slot, item)
      : dietPlanReplaceFood(draft, dayIndex, context.slot, context.index, item)
    remember(next)
    setView('detail')
  }

  // 🔴 开始新计划的三选一弹层必须能在「计划详情」页渲染。
  //    此前只写在 gallery 分支，详情页点「开始执行」会 setStartConfirm 有值却没有 UI，
  //    必须返回列表才看到弹层（2026-12-12 用户反馈，Web 端同构修复）。
  const startConfirmSheet = startConfirm ? (
    <View className='sheet-mask'>
      <View className='sheet plan-confirm'>
        <Text className='plan-food-name'>开始新的计划</Text>
        <Text className='hint'>你正在执行「{run?.plan.title}」。开始新计划前，这份计划怎么处理？</Text>
        <View className='btn' onClick={() => doStart(startConfirm, 'pause')}>暂停当前并开始（推荐）</View>
        <View className='btn btn-ghost' onClick={() => doStart(startConfirm, 'end')}>结束当前并开始</View>
        <Text className='plan-kicker' onClick={() => setStartConfirm(null)}>取消</Text>
      </View>
    </View>
  ) : null

  if (view === 'search' && draft && context) {
    const matches = dietSearchFoods(query, foods)
    const slotName = DIET_MEAL_SLOTS.find((slot) => slot.id === context.slot)?.name ?? '这一餐'
    return (
      <View className='page plan-page plan-search-page'>
        <View className='plan-top'>
          <View className='plan-back plain' onClick={() => { setPicked(null); setView('detail') }}>‹</View>
          <Text className='plan-top-title'>搜索食物</Text>
          <View className='plan-back plain' />
        </View>
        <View className='plan-search-bar'>
          <Input value={query} placeholder={`搜索食物，添加${slotName}`} onInput={(e) => setQuery(e.detail.value)} />
        </View>
        <View className='plan-search-list'>
          {matches.length === 0 ? <Text className='hint'>没有找到。试试「鸡蛋」或「米饭」。</Text> : null}
          {matches.map((food) => (
            <View className='plan-search-row' key={food.id}>
              <FoodThumb food={food} round />
              <View className='plan-food-copy'>
                <Text className='plan-food-name'>{food.name}</Text>
                <Text className='hint'>{food.kcal} 千卡 · {food.serve}</Text>
              </View>
              <View className='plan-add' onClick={() => { setPicked(food); setQty(1); setUnit(dietEditorUnits(food)[0] || '份') }}>+</View>
            </View>
          ))}
        </View>
        {picked ? (
          <FoodEditor
            key={picked.id}
            food={picked}
            qty={qty}
            unit={unit}
            confirmLabel={context.index == null ? '加入这一餐' : '替换这项'}
            onQty={setQty}
            onUnit={setUnit}
            onClose={() => setPicked(null)}
            onConfirm={confirmFood}
          />
        ) : null}
        <View className='bottom-space' />
        <AppTabBar active='plan' />
      </View>
    )
  }

  if (view === 'detail' && draft) {
    const day = draft.meals[Math.min(dayIndex, draft.meals.length - 1)]
    const totals = day ? dietDayTotals(day, foods) : { kcal: 0, protein: 0, carbs: 0, fat: 0 }
    const split = day ? dietMacroSplit(day, foods) : { kcal: 0, proteinPct: 0, carbPct: 0, fatPct: 0 }
    const foodDaily = dietPlanFoodDaily(draft, foods)
    const calorieGap = dietPlanCalorieGapNote(draft.daily, foodDaily)
    const budgetNote = dietPlanProfileBudgetNote(draft.daily, profile?.daily_calorie_target)
    const running = followsRun && run != null
    const todayPlaced = running && run ? dietPlanDayIndex(run.startedOn, todayKey(), draft.days) : null
    const todayIndex = todayPlaced?.state === 'active' ? todayPlaced.index : null
    const cover = draft.image ? dietAssetUrl(draft.image) : ''
    return (
      <View className='page plan-detail-page'>
        <View className='plan-detail-cover' style={cover ? { backgroundImage: `url(${cover})` } : undefined}>
          <View className='plan-back' onClick={() => { setMessage(''); setView('gallery') }}>‹</View>
          <View className='plan-detail-tags'>
            <Text>{draft.cat}</Text>
            {draft.tag ? <Text>{draft.tag}</Text> : null}
          </View>
          <Text className='plan-cover-title'>{draft.title}</Text>
        </View>
        <Text className='plan-detail-desc'>{draft.desc}</Text>
        <View className='plan-stat-row'>
          <Text>{draft.days} 天</Text>
          <Text>食材日均 {foodDaily} 千卡</Text>
          {draft.expected ? <Text className='is-gain'>预计 {draft.expected}</Text> : <Text>每日预算 {draft.daily} 千卡</Text>}
        </View>
        <View className='card plan-evidence'>
          <Text className='plan-food-name'>食谱依据</Text>
          <Text className='hint'>{draft.evidence}</Text>
          {calorieGap ? <Text className='hint'>{calorieGap}</Text> : null}
          {budgetNote ? <Text className='hint'>{budgetNote}</Text> : null}
          {draft.id === 'custom' && budgetNote ? (
            <Text className='plan-kicker' onClick={() => {
              remember(rescaleDietPlanToBudget(draft, profile?.daily_calorie_target ?? draft.daily))
              setMessage('已按体重方案的热量重排份量。已经记入的饮食不变。')
            }}>按新预算重排</Text>
          ) : null}
        </View>
        {todayIndex != null ? <Text className='plan-run-day'>执行中：第 {todayIndex + 1} / {draft.days} 天</Text> : null}
        <ScrollView scrollX className='plan-days' scrollIntoView={`plan-day-${dayIndex}`} scrollWithAnimation>
          {draft.meals.map((_, index) => {
            const mark = draft.marks.length ? draft.marks[index % draft.marks.length] : null
            return (
              <View id={`plan-day-${index}`} key={index} className={dayIndex === index ? 'plan-day is-on' : 'plan-day'} onClick={() => setDayIndex(index)}>
                <Text>Day</Text>
                <Text className='plan-day-num'>{index + 1}</Text>
                {index === todayIndex ? <Text className='plan-day-today'>今天</Text> : null}
                {mark ? <Text className='plan-day-mark'>{mark}</Text> : null}
              </View>
            )
          })}
        </ScrollView>
        <View className='card plan-macro'>
          <View className='plan-macro-head'>
            <Text className='plan-food-name'>这一天的食材合计</Text>
            <Text>{totals.kcal} 千卡</Text>
          </View>
          <View className='plan-track'>
            <View style={{ width: `${split.proteinPct}%` }} />
            <View style={{ width: `${split.carbPct}%` }} />
            <View style={{ width: `${split.fatPct}%` }} />
          </View>
          <Text className='hint'>蛋白 {split.proteinPct}% · {totals.protein} 克　碳水 {split.carbPct}% · {totals.carbs} 克　脂肪 {split.fatPct}% · {totals.fat} 克</Text>
        </View>
        {day && DIET_MEAL_SLOTS.map((slot) => {
          const items = dietSlotItems(day, slot.id)
          if (slot.id === 'snack' && items.length === 0) return null
          return (
            <View className='plan-meal-block' key={slot.id}>
              <View className='plan-meal-head'>
                <View>
                  <Text className='plan-food-name'>{slot.name}</Text>
                  <Text className='hint'>{slot.time}</Text>
                </View>
                <View className='plan-add' onClick={() => openSearch(slot.id, null)}>+</View>
              </View>
              <View className='plan-food-list'>
                {items.length === 0 ? <Text className='hint'>这一餐没有食材。</Text> : null}
                {items.map((item, index) => {
                  const line = dietLine(item, foods)
                  const food = foods.find((row) => row.id === item.food)
                  if (!line || !food) return <Text className='hint' key={index}>这项食材不在食物库里</Text>
                  return (
                    <View className='plan-food-row' key={`${item.food}-${index}`}>
                      <View className='plan-food-main' onClick={() => openSearch(slot.id, index)}>
                        <FoodThumb food={food} />
                        <View className='plan-food-copy'>
                          <Text className='plan-food-name'>{line.name}</Text>
                          <Text className='hint'>{line.kcal} 千卡，{line.amount}</Text>
                        </View>
                      </View>
                      <View className='plan-food-actions'>
                        <View onClick={() => openSearch(slot.id, index)}>换</View>
                        <View className='is-danger' onClick={() => remember(dietPlanRemoveFood(draft, dayIndex, slot.id, index))}>删</View>
                      </View>
                    </View>
                  )
                })}
              </View>
            </View>
          )
        })}
        {message ? <Text className='hint plan-message'>{message}</Text> : null}
        <View className='plan-cta-space' />
        {running ? (
          <View className='plan-cta-row'>
            <View className='plan-cta' onClick={pausePlan}><Text>暂停这份计划</Text></View>
            <View className='plan-cta is-secondary' onClick={stopPlan}><Text>结束这份计划</Text></View>
          </View>
        ) : (
          <View className='plan-cta' onClick={startPlan}><Text>开始执行</Text></View>
        )}
        {startConfirmSheet}
        {blockToast ? <View className='plan-block-toast'><Text>{blockToast}</Text></View> : null}
        <AppTabBar active='plan' />
      </View>
    )
  }

  const runBudgetNote = run ? dietPlanProfileBudgetNote(run.plan.daily, profile?.daily_calorie_target) : null
  if (openingFocused) {
    return (
      <View className='page plan-page'>
        <Text className='hint'>正在打开这一天…</Text>
        <AppTabBar active='plan' />
      </View>
    )
  }
  return (
    <View className='page plan-page'>
      <Text className='plan-title'>计划</Text>
      <Text className='hint'>{loading ? '正在从账号读取计划目录…' : `数据库里 ${templates?.length ?? 0} 份食谱。热量按食物库逐项相加。`}</Text>
      {run ? (
        <View className='card plan-running'>
          <View className='plan-running-main' onClick={() => openPlan(run.plan)}>
            <Text className='plan-kicker'>正在执行</Text>
            <Text className='plan-card-title'>{run.plan.title}</Text>
            <Text className='hint'>从 {run.startedOn} 开始 · 查看这一份</Text>
            {runBudgetNote ? <Text className='hint'>{runBudgetNote}</Text> : null}
          </View>
          <View className='plan-action' onClick={pausePlan}><Text>暂停</Text></View>
        </View>
      ) : null}
      {pausedRuns.length > 0 ? (
        <View>
          <Text className='plan-kicker'>已暂停 · {pausedRuns.length} 份计划</Text>
          {pausedRuns.map((paused) => {
            const placed = dietPlanDayIndex(paused.startedOn, todayKey(), paused.plan.days)
            const dayLabel = placed && placed.state === 'active' ? placed.index + 1 : (paused.pausedDayIndex ?? 0) + 1
            return (
              <View className='card plan-paused' key={paused.id}>
                <View className='plan-paused-main'>
                  <Text className='plan-kicker'>已暂停</Text>
                  <Text className='plan-card-title'>{paused.plan.title}</Text>
                  <Text className='hint'>已到第 {dayLabel} / {paused.plan.days} 天 · 恢复后从这天继续</Text>
                </View>
                <View className='plan-action' onClick={() => resumePlan(paused.id)}><Text>恢复</Text></View>
              </View>
            )
          })}
        </View>
      ) : null}
      <View className='card plan-custom'>
        <Text className='plan-kicker'>按你的热量预算</Text>
        <Text className='plan-card-title'>生成参考食谱</Text>
        <Text className='hint'>食材按三天轮换，每一天的份量调到档案里的 {profile?.daily_calorie_target ?? '—'} 千卡附近。周期只决定执行几天，到期后自动结束。</Text>
        <View className='plan-duration'>
          <Text>计划周期</Text>
          <View onClick={() => setCustomDays((n) => Math.max(7, n - 1))}>−</View>
          <Text className='plan-food-name'>{customDays} 天</Text>
          <View onClick={() => setCustomDays((n) => Math.min(90, n + 1))}>+</View>
        </View>
        <View className='btn plan-generate' onClick={openCustom}>生成参考食谱</View>
      </View>
      {message ? <Text className='hint'>{message}</Text> : null}
      <ScrollView scrollX className='plan-filters'>
        {DIET_PLAN_FILTERS.map((item) => (
          <View key={item} className={filter === item ? 'plan-filter is-on' : 'plan-filter'} onClick={() => setFilter(item)}>{item}</View>
        ))}
      </ScrollView>
      {showFeatured ? (
        <View>
          <Text className='plan-kicker'>为你推荐 · {featured.length + more.length} 个计划</Text>
          {featured.map((plan) => <PlanCard key={plan.id} plan={plan} foods={foods} onOpen={() => openPlan(plan)} />)}
        </View>
      ) : null}
      <Text className='plan-kicker'>{showFeatured ? '更多计划' : '匹配的计划'} · {templates == null ? '…' : `${more.length} 个计划`}</Text>
      {templates != null && more.length === 0 ? <Text className='hint'>这个分类下没有计划。</Text> : null}
      {more.map((plan) => <PlanCard key={plan.id} plan={plan} foods={foods} onOpen={() => openPlan(plan)} />)}
      {startConfirmSheet}
      {blockToast ? <View className='plan-block-toast'><Text>{blockToast}</Text></View> : null}
      <View className='bottom-space' />
      <AppTabBar active='plan' />
    </View>
  )
}

function FoodThumb({ food, round = false }: { food: DietFood; round?: boolean }) {
  const [failed, setFailed] = useState(false)
  if (failed || !DIET_FOOD_PHOTOS.has(food.id)) {
    return <View className={round ? 'food-thumb is-round' : 'food-thumb'}><Text>{food.name.slice(0, 1)}</Text></View>
  }
  return <Image className={round ? 'food-thumb is-round' : 'food-thumb'} src={dietFoodPhotoUrl(food.id)} mode='aspectFill' lazyLoad={false} onError={() => setFailed(true)} />
}

function SnapWheel({ name, items, index, onIndex }: { name: string; items: string[]; index: number; onIndex: (index: number) => void }) {
  const row = wheelRowPx()
  const [scrollTop, setScrollTop] = useState(index * row)
  useEffect(() => { setScrollTop(index * row) }, [name])
  return (
    <ScrollView
      scrollY
      className='plan-wheel-scroll'
      scrollTop={scrollTop}
      scrollWithAnimation
      onScroll={(event) => {
        const next = Math.max(0, Math.min(items.length - 1, Math.round(event.detail.scrollTop / row)))
        if (next !== index) onIndex(next)
      }}
    >
      <View className='plan-wheel-pad' />
      {items.map((text, itemIndex) => (
        <View
          key={`${text}-${itemIndex}`}
          className={itemIndex === index ? 'plan-wheel-item is-on' : 'plan-wheel-item'}
          style={{ opacity: itemIndex === index ? 1 : Math.abs(itemIndex - index) === 1 ? 0.92 : 0.78 }}
          onClick={() => { setScrollTop(itemIndex * row); onIndex(itemIndex) }}
        >{text}</View>
      ))}
      <View className='plan-wheel-pad' />
    </ScrollView>
  )
}

function FoodEditor({ food, qty, unit, confirmLabel, onQty, onUnit, onClose, onConfirm }: {
  food: DietFood
  qty: number
  unit: string
  confirmLabel: string
  onQty: (qty: number) => void
  onUnit: (unit: string) => void
  onClose: () => void
  onConfirm: () => void
}) {
  const units = editorUnits(food)
  const initialUnit = normalizeEditorUnit(food, unit)
  const initialShown = dietServeQtyToShown(food, qty, initialUnit)
  const initialSplit = initialUnit === '克'
    ? { count: Math.max(0, Math.min(dietEditorStops('克').length - 1, Math.round(initialShown))), fraction: 0 }
    : splitAmount(initialShown)
  const [countIndex, setCountIndex] = useState(initialSplit.count)
  const [fractionIndex, setFractionIndex] = useState(Math.max(0, FRACTIONS.findIndex((item) => item.value === initialSplit.fraction)))
  const [unitIndex, setUnitIndex] = useState(Math.max(0, units.indexOf(initialUnit)))
  const pickedUnit = units[unitIndex] || units[0] || '份'
  const stops = dietEditorStops(pickedUnit)
  const count = stops[countIndex] ?? 0
  const fraction = pickedUnit === '克' ? 0 : (FRACTIONS[fractionIndex]?.value ?? 0)
  const shown = count + fraction
  const serveQty = dietEditorToServeQty(food, shown, pickedUnit)
  const kcal = Math.round(food.kcal * serveQty)
  const protein = roundTo(food.protein * serveQty, 1)
  const carbs = roundTo(food.carbs * serveQty, 1)
  const fat = roundTo(food.fat * serveQty, 1)

  function pickUnit(index: number) {
    const next = units[index] || units[0] || '份'
    if (dietPieceSize(pickedUnit) == null || dietPieceSize(next) == null) {
      const nextShown = dietServeQtyToShown(food, serveQty, next)
      if (next === '克') {
        setCountIndex(Math.max(0, Math.min(dietEditorStops('克').length - 1, Math.round(nextShown))))
        setFractionIndex(0)
      } else {
        const split = splitAmount(nextShown)
        setCountIndex(split.count)
        setFractionIndex(Math.max(0, FRACTIONS.findIndex((item) => item.value === split.fraction)))
      }
    }
    setUnitIndex(index)
  }

  useEffect(() => {
    if (serveQty <= 0) return
    onQty(serveQty)
    onUnit(pickedUnit)
  }, [serveQty, pickedUnit])

  return (
    <View className='sheet-mask' onClick={onClose}>
      <View className='sheet plan-editor' onClick={(event) => event.stopPropagation()}>
        <View className='plan-editor-head'>
          <View />
          <View className='plan-editor-title'>
            <FoodThumb food={food} />
            <Text className='plan-food-name'>{food.name}</Text>
          </View>
          <View className='plan-editor-close' onClick={onClose}>×</View>
        </View>
        <View className='plan-editor-macros'>
          <View><Text className='plan-macro-num'>{kcal}</Text><Text className='hint'>千卡</Text></View>
          <View><Text className='plan-macro-num'>{protein} 克</Text><Text className='hint'>蛋白质</Text></View>
          <View><Text className='plan-macro-num'>{carbs} 克</Text><Text className='hint'>碳水化合物</Text></View>
          <View><Text className='plan-macro-num'>{fat} 克</Text><Text className='hint'>脂肪</Text></View>
        </View>
        <View className='plan-editor-readout'>
          <View><Text className='plan-readout-num'>{formatTotal(shown)}</Text></View>
          <View><Text className='plan-readout-num'>{pickedUnit}</Text><Text className='hint'>{dietEditorHint(food, pickedUnit)}</Text></View>
        </View>
        <View className='plan-picker'>
          <View className='plan-picker-lens' />
          <SnapWheel name={`${food.id}-count-${pickedUnit}`} items={stops.map(String)} index={Math.min(countIndex, stops.length - 1)} onIndex={setCountIndex} />
          {pickedUnit !== '克' ? <SnapWheel name={`${food.id}-fraction`} items={FRACTIONS.map((item) => item.label)} index={fractionIndex} onIndex={setFractionIndex} /> : <View className='plan-wheel-scroll' />}
          <SnapWheel name={`${food.id}-unit`} items={units} index={unitIndex} onIndex={pickUnit} />
        </View>
        <View className={serveQty <= 0 ? 'plan-cta in-sheet is-off' : 'plan-cta in-sheet'} onClick={() => { if (serveQty > 0) onConfirm() }}>
          <Text>{confirmLabel}</Text>
          <Text className='plan-cta-sub'>{kcal} 千卡</Text>
        </View>
      </View>
    </View>
  )
}

function PlanCard({ plan, foods, onOpen }: { plan: DietPlan; foods: DietFood[]; onOpen: () => void }) {
  const foodDaily = dietPlanFoodDaily(plan, foods)
  const cover = plan.image ? dietAssetUrl(plan.image) : ''
  return (
    <View className='card plan-card' onClick={onOpen}>
      {cover ? <Image className='plan-cover' src={cover} mode='aspectFill' /> : null}
      <Text className='plan-kicker'>{plan.cat}</Text>
      <Text className='plan-card-title'>{plan.title}</Text>
      <Text className='hint'>{plan.desc}</Text>
      <Text className='plan-source'>依据 {plan.evidence}</Text>
      <View className='plan-badges'>
        <Text>{plan.days} 天</Text>
        <Text>食材日均 {foodDaily} 千卡</Text>
        {plan.expected ? <Text>模板预计 {plan.expected}</Text> : null}
      </View>
    </View>
  )
}
