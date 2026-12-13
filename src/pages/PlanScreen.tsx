import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  DIET_MEAL_SLOTS, DIET_PLAN_FILTERS,
  CUSTOM_DIET_COVER, buildCustomDietPlan, cloneDietPlan, customDietFoodIds, dietDayTotals, dietLine, dietMacroSplit, dietPlanAddFood,
  dietPlanCalorieGapNote, dietPlanCanStart, dietPlanDayIndex, dietPlanIsSame, dietPlanProfileBudgetNote, rescaleDietPlanToBudget,
  dietEditorHint, dietEditorStops, dietEditorToServeQty, dietEditorUnits, dietPieceSize, dietPlanFoodDaily, dietPlanGallery,
  dietPlanRemoveFood, dietPlanReplaceFood, dietServeQtyToShown,
  dietSearchFoods, dietSlotItems, roundTo,
  type DietFood, type DietMealSlot, type DietPlan, type DietPlanRun,
} from '@dbee/shared'
import { DIET_FOOD_PHOTOS } from '../lib/dietPhotoMatch'
import { endDietRun, fetchActiveDietRun, fetchDietCatalog, fetchPausedRuns, pauseDietRun, resumeDietRun, saveDietRunSnapshot, startDietRun } from '../lib/dietPlanRemote'
import { GOAL_LABELS, todayKey } from '../lib/nutrition'
import type { Profile } from '../types'

type View = 'gallery' | 'detail' | 'search'

interface FoodContext {
  slot: DietMealSlot
  index: number | null
}

export function PlanScreen({ profile, focusDay = null }: { profile: Profile; focusDay?: number | null }) {
  const [filter, setFilter] = useState<string>('全部')
  const [customDays, setCustomDays] = useState(7)
  const [view, setView] = useState<View>('gallery')
  const [draft, setDraft] = useState<DietPlan | null>(null)
  const [dayIndex, setDayIndex] = useState(0)
  const [awaitingFocus, setAwaitingFocus] = useState(focusDay != null)
  const focusRef = useRef(focusDay)
  const dayStripRef = useRef<HTMLDivElement>(null)
  const [context, setContext] = useState<FoodContext | null>(null)
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState<DietFood | null>(null)
  const [qty, setQty] = useState(1)
  const [unit, setUnit] = useState('份')
  const [message, setMessage] = useState('')
  // 「开始执行」被拦截时的提示专用：CTA 按钮是 position:fixed 悬浮在屏幕底部，
  // 而普通 message 落在页面流末尾（打开详情默认在顶部，用户根本看不见），
  // 所以拦截反馈必须固定显示在按钮上方（2026-12-13 用户反馈「没给出提示」）。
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

  useEffect(() => {
    const urls = [CUSTOM_DIET_COVER, ...customDietFoodIds().map((id) => `/food-covers/thumbs/${id}.jpg`)]
    for (const url of urls) {
      const img = new Image()
      img.decoding = 'async'
      img.src = url
    }
  }, [])

  useEffect(() => {
    let alive = true
    void (async () => {
      try {
        // 🔴 性能优化：目录与正在执行计划并行拉取，消除串行往返。
        const [catalog, active] = await Promise.all([fetchDietCatalog(), fetchActiveDietRun()])
        if (!alive) return
        setFoods(catalog.foods)
        setTemplates(catalog.plans)
        setFeaturedIds(catalog.featuredIds)
        setRun(active)
        setMessage('')
        void fetchPausedRuns().then((rows) => { if (alive) setPausedRuns(rows) }).catch(() => {})
        const day = focusRef.current
        focusRef.current = null
        if (day != null && active) {
          const source = active.plan
          const cover = source.image || catalog.plans.find((item) => item.id === source.id)?.image || ''
          setDraft(cloneDietPlan(cover === source.image ? source : { ...source, image: cover }))
          setFollowsRun(true)
          const last = Math.max(0, source.meals.length - 1)
          setDayIndex(Math.min(Math.max(0, day), last))
          setView('detail')
        }
        setAwaitingFocus(false)
      } catch (e) {
        if (!alive) return
        setMessage(e instanceof Error ? e.message : '读取计划目录失败')
        setTemplates([])
        setAwaitingFocus(false)
      } finally {
        if (alive) setLoading(false)
      }
    })()
    return () => { alive = false }
  }, [])

  const { featured, more } = dietPlanGallery(templates ?? [], featuredIds, filter)
  const showFeatured = filter === '全部'

  useLayoutEffect(() => {
    if (view !== 'detail') return
    const strip = dayStripRef.current
    const selected = strip?.querySelector<HTMLElement>('[aria-selected="true"]')
    if (!strip || !selected) return
    const left = selected.offsetLeft - strip.clientWidth / 2 + selected.clientWidth / 2
    strip.scrollLeft = Math.max(0, left)
  }, [view, dayIndex])

  function openPlan(plan: DietPlan) {
    const active = Boolean(run && run.plan.id === plan.id)
    const source = active && run ? run.plan : plan
    const cover = source.image || templates?.find((item) => item.id === source.id)?.image || ''
    setDraft(cloneDietPlan(cover === source.image ? source : { ...source, image: cover }))
    setFollowsRun(active)
    const placed = active && run ? dietPlanDayIndex(run.startedOn, todayKey(), source.days) : null
    setDayIndex(placed?.state === 'active' ? placed.index : 0)
    setMessage('')
    setBlockToast('')
    setView('detail')
  }

  function openTemplate(id: string) {
    const plan = templates?.find((item) => item.id === id)
    if (plan) openPlan(plan)
  }

  function openCustom() {
    const goal = GOAL_LABELS[profile.goal ?? 'lose']
    const plan = buildCustomDietPlan({
      days: customDays,
      goalLabel: goal,
      dailyBudget: profile.daily_calorie_target,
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

  // 拦截提示自动消失（3.6s）；组件卸载时清计时器，避免卸载后 setState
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
    //    典型误操作：计划被暂停后，再次打开它点「开始执行」→ 会重新插一条 active，
    //    与原来的 paused 记录并存，列表里出现两份一模一样的计划。
    //    这里提前拦住并给出可操作提示，而不是让用户走到「报错/出现重复」。
    if (run && dietPlanIsSame(run.plan, draft)) {
      flashBlockToast(`「${draft.title}」正在执行中，无需重复开始。`)
      return
    }
    if (pausedRuns.some((row) => dietPlanIsSame(row.plan, draft))) {
      flashBlockToast(`「${draft.title}」已经在「已暂停」里了。返回列表点「恢复」继续，不要重复开始。`)
      return
    }
    // 🔴 计划数量上限：同时最多 2 份未结束计划（执行中 + 已暂停）。
    //    已满时提前提示，引导先结束一份，而不是点了三选一才报错。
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
      // 先落地接口返回的权威记录，详情页立即切到「执行中」；
      // 随后 refreshRuns 只做校正（旧 active 被挤成 paused 时需要补全列表）。
      setRun(saved)
      setFollowsRun(true)
      setStartConfirm(null)
      setMessage('已开始执行。今日页可以按这一天的食材记入，记入后才算吃过。')
      // 开始完成后主动退回列表（本页的「上一个页面」）：列表会显示「正在执行」卡片，
      // 用户不必再点一次返回才能看到结果（2026-12-13 用户反馈）。
      setView('gallery')
      // 开始执行可能把旧 active 挤成 paused，从后端重拉权威状态，避免前端漏同步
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
      // 结束后主动退回列表：已结束的计划不该停留在详情页，
      // 否则用户还要再点一次返回才回到列表（2026-12-13 用户反馈）。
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
      // 恢复会把当前 active 挤成 paused，需从后端重拉权威状态，避免前端漏同步被挤下的计划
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

  function openEditor(food: DietFood) {
    setPicked(food)
    setQty(1)
    setUnit(dietEditorUnits(food)[0] || '份')
  }

  function confirmFood() {
    if (!draft || !context || !picked) return
    const item = { food: picked.id, qty, unit: unit || picked.units[0] || '份' }
    const next = context.index == null
      ? dietPlanAddFood(draft, dayIndex, context.slot, item)
      : dietPlanReplaceFood(draft, dayIndex, context.slot, context.index, item)
    remember(next)
    setView('detail')
  }

  // 🔴 开始新计划的三选一弹层必须能在「计划详情」页渲染。
  //    此前它只写在 gallery 分支里，导致在详情页点「开始执行」时 setStartConfirm 有值但没有 UI，
  //    用户必须返回到列表才看到弹层（2026-12-12 用户反馈）。
  const startConfirmSheet = startConfirm ? (
    <div className="plan-confirm-mask" role="dialog" aria-modal="true" aria-label="开始新计划">
      <div className="plan-confirm">
        <h2>开始新的计划</h2>
        <p className="hint">你正在执行「{run?.plan.title}」。开始新计划前，这份计划怎么处理？</p>
        <button type="button" className="btn" onClick={() => doStart(startConfirm, 'pause')}>暂停当前并开始（推荐）</button>
        <button type="button" className="btn btn-ghost" onClick={() => doStart(startConfirm, 'end')}>结束当前并开始</button>
        <button type="button" className="btn-text" onClick={() => setStartConfirm(null)}>取消</button>
      </div>
    </div>
  ) : null

  if (view === 'search' && draft && context) {
    const matches = dietSearchFoods(query, foods)
    const slotName = DIET_MEAL_SLOTS.find((slot) => slot.id === context.slot)?.name ?? '这一餐'
    return (
      <div className="page plan-search-page">
        <div className="page-top" />
        <header className="plan-top">
          <button type="button" className="plan-back plain" onClick={() => { setPicked(null); setView('detail') }} aria-label="返回计划">‹</button>
          <h1>搜索食物</h1>
          <span />
        </header>
        <label className="plan-search-bar">
          <SearchIcon />
          <input value={query} placeholder={`搜索食物，添加${slotName}`} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <div className="plan-search-list">
          {matches.length === 0 && <div className="hint">没有找到。试试「鸡蛋」或「米饭」。</div>}
          {matches.map((food) => (
            <div className="plan-search-row" key={food.id}>
              <FoodThumb food={food} round />
              <div className="plan-food-copy">
                <strong>{food.name}</strong>
                <span>{food.kcal} 千卡 · {food.serve}</span>
              </div>
              <button type="button" className="plan-add" aria-label={`添加${food.name}`} onClick={() => openEditor(food)}>+</button>
            </div>
          ))}
        </div>
        {picked && (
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
        )}
      </div>
    )
  }

  if (view === 'detail' && draft) {
    const day = draft.meals[Math.min(dayIndex, draft.meals.length - 1)]
    const totals = day ? dietDayTotals(day, foods) : { kcal: 0, protein: 0, carbs: 0, fat: 0 }
    const split = day ? dietMacroSplit(day, foods) : { kcal: 0, proteinPct: 0, carbPct: 0, fatPct: 0 }
    const foodDaily = dietPlanFoodDaily(draft, foods)
    const calorieGap = dietPlanCalorieGapNote(draft.daily, foodDaily)
    const budgetNote = dietPlanProfileBudgetNote(draft.daily, profile.daily_calorie_target)
    const running = followsRun && run != null
    const todayPlaced = running && run ? dietPlanDayIndex(run.startedOn, todayKey(), draft.days) : null
    const todayIndex = todayPlaced?.state === 'active' ? todayPlaced.index : null
    return (
      <div className="page plan-detail-page">
        <div className="plan-detail-cover">
          {draft.image ? <img className="plan-detail-photo" src={draft.image} alt="" width={960} height={540} decoding="async" fetchPriority="high" /> : null}
          <button type="button" className="plan-back" onClick={() => { setMessage(''); setView('gallery') }} aria-label="返回计划">‹</button>
          <div className="plan-detail-tags">
            <span>{draft.cat}</span>
            {draft.tag ? <span>{draft.tag}</span> : null}
          </div>
          <h1>{draft.title}</h1>
        </div>
        <p className="plan-detail-desc">{draft.desc}</p>
        <div className="plan-stat-row">
          <span>{draft.days} 天</span>
          <span>食材日均 {foodDaily} 千卡</span>
          {draft.expected ? <span className="is-gain">预计 {draft.expected}</span> : <span>每日预算 {draft.daily} 千卡</span>}
        </div>
        <div className="card plan-evidence">
          <strong>食谱依据</strong>
          <p>{draft.evidence}</p>
          {calorieGap && <p>{calorieGap}</p>}
          {budgetNote && <p>{budgetNote}</p>}
          {draft.id === 'custom' && budgetNote && (
            <button
              type="button"
              className="btn-text"
              onClick={() => {
                remember(rescaleDietPlanToBudget(draft, profile.daily_calorie_target ?? draft.daily))
                setMessage('已按体重方案的热量重排份量。已经记入的饮食不变。')
              }}
            >
              按新预算重排
            </button>
          )}
        </div>
        {todayIndex != null && <p className="plan-run-day">执行中：第 {todayIndex + 1} / {draft.days} 天</p>}
        <div className="plan-days" role="tablist" ref={dayStripRef}>
          {draft.meals.map((_, index) => {
            const mark = draft.marks.length ? draft.marks[index % draft.marks.length] : null
            return (
              <button type="button" role="tab" aria-selected={dayIndex === index} className={dayIndex === index ? 'is-on' : ''} key={index} onClick={() => setDayIndex(index)}>
                <span>Day</span>
                <strong>{index + 1}</strong>
                {index === todayIndex ? <em className="plan-day-today">今天</em> : null}
                {mark ? <em>{mark}</em> : null}
              </button>
            )
          })}
        </div>
        <div className="card plan-macro">
          <div className="plan-macro-head"><strong>这一天的食材合计</strong><span>{totals.kcal} 千卡</span></div>
          <div className="plan-track">
            <i style={{ width: `${split.proteinPct}%` }} />
            <i style={{ width: `${split.carbPct}%` }} />
            <i style={{ width: `${split.fatPct}%` }} />
          </div>
          <div className="plan-legend">
            <span>蛋白 {split.proteinPct}% · {totals.protein} 克</span>
            <span>碳水 {split.carbPct}% · {totals.carbs} 克</span>
            <span>脂肪 {split.fatPct}% · {totals.fat} 克</span>
          </div>
        </div>
        {day && DIET_MEAL_SLOTS.map((slot) => {
          const items = dietSlotItems(day, slot.id)
          if (slot.id === 'snack' && items.length === 0) return null
          return (
            <section className="plan-meal-block" key={slot.id}>
              <div className="plan-meal-head">
                <div><strong>{slot.name}</strong><small>{slot.time}</small></div>
                <button type="button" className="plan-add" aria-label={`添加${slot.name}`} onClick={() => openSearch(slot.id, null)}>+</button>
              </div>
              <div className="plan-food-list">
                {items.length === 0 && <div className="hint">这一餐没有食材。</div>}
                {items.map((item, index) => {
                  const line = dietLine(item, foods)
                  const food = foods.find((row) => row.id === item.food)
                  if (!line || !food) return <div className="hint" key={index}>这项食材不在食物库里</div>
                  return (
                    <div className="plan-food-row" key={`${item.food}-${index}`}>
                      <button type="button" className="plan-food-main" onClick={() => openSearch(slot.id, index)}>
                        <FoodThumb food={food} />
                        <span className="plan-food-copy">
                          <strong>{line.name}</strong>
                          <span>{line.kcal} 千卡，{line.amount}</span>
                        </span>
                      </button>
                      <div className="plan-food-actions">
                        <button type="button" aria-label={`替换${line.name}`} onClick={() => openSearch(slot.id, index)}><RefreshIcon /></button>
                        <button type="button" className="is-danger" aria-label={`删除${line.name}`} onClick={() => remember(dietPlanRemoveFood(draft, dayIndex, slot.id, index))}><TrashIcon /></button>
                      </div>
                    </div>
                  )
                })}
              </div>
            </section>
          )
        })}
        {message && <div className="notice info">{message}</div>}
        <div className="plan-cta-space" />
        {running ? (
          <div className="plan-cta-row">
            <button type="button" className="plan-cta" onClick={pausePlan}>暂停这份计划</button>
            <button type="button" className="plan-cta is-secondary" onClick={stopPlan}>结束这份计划</button>
          </div>
        ) : (
          <button type="button" className="plan-cta" onClick={startPlan}>开始执行</button>
        )}
        {startConfirmSheet}
        {blockToast && <div className="plan-block-toast" role="alert">{blockToast}</div>}
      </div>
    )
  }

  const runBudgetNote = run ? dietPlanProfileBudgetNote(run.plan.daily, profile.daily_calorie_target) : null
  if (awaitingFocus) {
    return (
      <div className="page plan-page">
        <div className="page-top" />
        <p className="hint">正在打开这一天…</p>
      </div>
    )
  }
  return (
    <div className="page plan-page">
      <div className="page-top" />
      <div className="hero">
        <h1>计划</h1>
        <p>{loading ? '正在从账号读取计划目录…' : `数据库里 ${templates?.length ?? 0} 份食谱。热量按食物库逐项相加。`}</p>
      </div>
      {run && (
        <div className="card plan-running">
          <button type="button" className="plan-running-main" onClick={() => openPlan(run.plan)}>
            <span className="plan-kicker">正在执行</span>
            <strong>{run.plan.title}</strong>
            <span className="hint">从 {run.startedOn} 开始 · 查看这一份</span>
            {runBudgetNote && <span className="hint">{runBudgetNote}</span>}
          </button>
          <button type="button" className="btn-text" onClick={pausePlan}>暂停</button>
        </div>
      )}
      {pausedRuns.length > 0 && (
        <>
          <div className="section-title">已暂停<span className="hint">{pausedRuns.length} 份计划</span></div>
          {pausedRuns.map((paused) => {
            const placed = dietPlanDayIndex(paused.startedOn, todayKey(), paused.plan.days)
            const dayLabel = placed && placed.state === 'active' ? placed.index + 1 : (paused.pausedDayIndex ?? 0) + 1
            return (
              <div className="card plan-paused" key={paused.id}>
                <div className="plan-paused-main">
                  <span className="plan-kicker">已暂停</span>
                  <strong>{paused.plan.title}</strong>
                  <span className="hint">已到第 {dayLabel} / {paused.plan.days} 天 · 恢复后从这天继续</span>
                </div>
                <button type="button" className="btn-text" onClick={() => resumePlan(paused.id)}>恢复</button>
              </div>
            )
          })}
        </>
      )}
      <div className="card plan-custom">
        <span className="plan-kicker">按你的热量预算</span>
        <h2>生成参考食谱</h2>
        <p>食材按三天轮换，每一天的份量调到档案里的 {profile.daily_calorie_target ?? '—'} 千卡附近。周期只决定执行几天，到期后自动结束。</p>
        <div className="plan-duration">
          <span>计划周期</span>
          <button type="button" aria-label="减少周期" onClick={() => setCustomDays((n) => Math.max(7, n - 1))}>−</button>
          <strong>{customDays} 天</strong>
          <button type="button" aria-label="增加周期" onClick={() => setCustomDays((n) => Math.min(90, n + 1))}>+</button>
        </div>
        <button type="button" className="btn" onClick={openCustom}>生成参考食谱</button>
      </div>
      {message && <div className="notice info">{message}</div>}
      <div className="plan-filters">
        {DIET_PLAN_FILTERS.map((item) => (
          <button type="button" className={filter === item ? 'is-on' : ''} key={item} onClick={() => setFilter(item)}>{item}</button>
        ))}
      </div>
      {showFeatured && (
        <>
          <div className="section-title">为你推荐<span className="hint">{featured.length + more.length} 个计划</span></div>
          <div className="plan-list">{featured.map((plan) => <PlanCard key={plan.id} plan={plan} foods={foods} onOpen={() => openTemplate(plan.id)} />)}</div>
        </>
      )}
      <div className="section-title">{showFeatured ? '更多计划' : '匹配的计划'}<span className="hint">{templates == null ? '…' : `${more.length} 个计划`}</span></div>
      <div className="plan-list">
        {templates != null && more.length === 0 && <div className="card hint">这个分类下没有计划。</div>}
        {more.map((plan) => <PlanCard key={plan.id} plan={plan} foods={foods} onOpen={() => openTemplate(plan.id)} />)}
      </div>
      {startConfirmSheet}
      {blockToast && <div className="plan-block-toast" role="alert">{blockToast}</div>}
    </div>
  )
}

function FoodThumb({ food, round = false }: { food: DietFood; round?: boolean }) {
  const [failed, setFailed] = useState(false)
  if (failed || !DIET_FOOD_PHOTOS.has(food.id)) return <span className={`food-thumb ${round ? 'is-round' : ''}`}>{food.name.slice(0, 1)}</span>
  return <img className={`food-thumb ${round ? 'is-round' : ''}`} src={`/food-covers/thumbs/${food.id}.jpg`} alt="" width={36} height={36} loading="eager" decoding="async" onError={() => setFailed(true)} />
}

const WHEEL_ROW = 44
const FRACTIONS = [
  { label: '—', value: 0 },
  { label: '1/8', value: 1 / 8 },
  { label: '1/4', value: 1 / 4 },
  { label: '1/3', value: 1 / 3 },
  { label: '1/2', value: 1 / 2 },
  { label: '2/3', value: 2 / 3 },
  { label: '3/4', value: 3 / 4 },
]

function normalizeEditorUnit(food: DietFood, unit: string): string {
  const list = dietEditorUnits(food)
  if (list.includes(unit)) return unit
  if ((unit === '个' || unit === '') && list.includes('中')) return '中'
  return list[0] || '份'
}

function splitAmount(qty: number): { count: number; fraction: number } {
  const stops = dietEditorStops('份')
  const safe = Math.max(0, qty)
  let count = Math.min(stops[stops.length - 1], Math.floor(safe + 1e-6))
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
  if (1 - rest + 1e-6 < gap && count < stops[stops.length - 1]) {
    count += 1
    fraction = 0
  }
  return { count, fraction }
}

function formatTotal(value: number): string {
  const rounded = roundTo(value, 2)
  return Number.isInteger(rounded) ? String(rounded) : String(rounded)
}

function SnapWheel({ name, items, index, onIndex }: { name: string; items: string[]; index: number; onIndex: (index: number) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const snapped = useRef(index)
  const locking = useRef(true)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    locking.current = true
    snapped.current = index
    el.scrollTo({ top: index * WHEEL_ROW, behavior: 'auto' })
    const release = window.setTimeout(() => { locking.current = false }, 90)
    return () => window.clearTimeout(release)
  }, [name])
  function onScroll() {
    const el = ref.current
    if (!el || locking.current) return
    const next = Math.max(0, Math.min(items.length - 1, Math.round(el.scrollTop / WHEEL_ROW)))
    if (next === snapped.current) return
    snapped.current = next
    onIndex(next)
  }
  return (
    <div className="plan-wheel-scroll" ref={ref} onScroll={onScroll} aria-label={name}>
      <div className="plan-wheel-pad" />
      {items.map((text, itemIndex) => (
        <button
          type="button"
          key={`${text}-${itemIndex}`}
          className={itemIndex === index ? 'plan-wheel-item is-on' : 'plan-wheel-item'}
          style={{ opacity: itemIndex === index ? 1 : Math.abs(itemIndex - index) === 1 ? 0.92 : 0.78 }}
          onClick={() => { onIndex(itemIndex); ref.current?.scrollTo({ top: itemIndex * WHEEL_ROW, behavior: 'smooth' }) }}
        >{text}</button>
      ))}
      <div className="plan-wheel-pad" />
    </div>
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
  const units = dietEditorUnits(food)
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
  const hint = dietEditorHint(food, pickedUnit)

  function pickUnit(index: number) {
    const next = units[index] || units[0] || '份'
    // 小/中/大改的是每一个的大小，左边个数保持不变，热量才会跟着变。
    // 份和克、颗是同一次量的两种写法，左边数字要换算，热量保持不变。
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
    <div className="sheet-mask" onClick={onClose}>
      <div className="sheet plan-editor" onClick={(event) => event.stopPropagation()} role="dialog" aria-label={food.name}>
        <div className="plan-editor-head">
          <span />
          <div className="plan-editor-title">
            <FoodThumb food={food} />
            <h2>{food.name}</h2>
          </div>
          <button type="button" className="plan-editor-close" onClick={onClose} aria-label="关闭">×</button>
        </div>
        <div className="plan-editor-macros">
          <div><strong>{kcal}</strong><span>千卡</span></div>
          <div><strong>{protein} 克</strong><span>蛋白质</span></div>
          <div><strong>{carbs} 克</strong><span>碳水化合物</span></div>
          <div><strong>{fat} 克</strong><span>脂肪</span></div>
        </div>
        <div className="plan-editor-readout">
          <div><strong>{formatTotal(shown)}</strong></div>
          <div><strong>{pickedUnit}</strong><span>{hint}</span></div>
        </div>
        <div className="plan-picker">
          <div className="plan-picker-lens" />
          <SnapWheel name={`个数-${pickedUnit}`} items={stops.map(String)} index={Math.min(countIndex, stops.length - 1)} onIndex={setCountIndex} />
          {pickedUnit !== '克' ? (
            <SnapWheel name="分数" items={FRACTIONS.map((item) => item.label)} index={fractionIndex} onIndex={setFractionIndex} />
          ) : (
            <div className="plan-picker-slot" aria-hidden="true" />
          )}
          <SnapWheel name="单位" items={units} index={unitIndex} onIndex={pickUnit} />
        </div>
        <button type="button" className="plan-cta in-sheet" onClick={onConfirm} disabled={serveQty <= 0}>
          {confirmLabel}
          <small>{kcal} 千卡</small>
        </button>
      </div>
    </div>
  )
}

function SearchIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6" /><path d="M16 16l4 4" /></svg>
  )
}

function RefreshIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.3-5.6" /><path d="M20 5v5h-5" /></svg>
  )
}

function TrashIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14" /><path d="M9 7V5h6v2" /><path d="M8 7l1 12h6l1-12" /></svg>
  )
}

function PlanCard({ plan, foods, onOpen }: { plan: DietPlan; foods: DietFood[]; onOpen: () => void }) {
  const foodDaily = dietPlanFoodDaily(plan, foods)
  return (
    <button type="button" className="card plan-card" onClick={onOpen}>
      {plan.image ? <img className="plan-cover" src={plan.image} alt="" /> : null}
      <span className="plan-kicker">{plan.cat}</span>
      <strong>{plan.title}</strong>
      <p>{plan.desc}</p>
      <p className="plan-source"><span>依据</span>{plan.evidence}</p>
      <div className="plan-badges">
        <span>{plan.days} 天</span>
        <span>食材日均 {foodDaily} 千卡</span>
        {plan.expected ? <span>模板预计 {plan.expected}</span> : null}
      </div>
    </button>
  )
}
