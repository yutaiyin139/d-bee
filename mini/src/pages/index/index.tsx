import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { View, Text, Button, Input } from '@tarojs/components'
import Taro, { useDidShow, useLoad, useRouter, useShareAppMessage, useShareTimeline } from '@tarojs/taro'
import {
  IconDrop, IconFire, IconFork, IconPea, IconPlus, IconRun, IconWater,
} from '../../components/Icons'
import { AppTabBar } from '../../components/AppTabBar'
import { TodayPlanCard } from '../../components/TodayPlanCard'
import { fetchActiveDietRun, fetchDietCatalog } from '../../lib/dietPlanRemote'
import { Ring } from '../../components/Ring'
import { WeekStrip } from '../../components/WeekStrip'
import { MonthPicker } from '../../components/MonthPicker'
import {
  listMealsByDate, listLoggedMeals, listRecentMeals, listRecipes, listReportMeals, listWaterByDate, listExerciseByDate,
  deleteExercise, deleteMeal, listMealTrash, restoreMeal,
  rememberCorrectedFood, updateMealEntry, undoLastWater,
  getProfile, grantHoney, refundCheckinHoney, refundCheckinWater, refundCheckinExercise,
  settleInviteCheckin, unlockBadge, grantPhotoBonus, getMyInviteCode,
  getEntitlement,
  getHoneyBalance,
  getPhotoQuota,
  type MealEntry, type MealSlim, type WaterLog, type ExerciseLog, type Profile, type Recipe,
} from '../../lib/api'
import { LogSheet } from '../../components/LogSheet'
import { HealthPlanSheet } from '../../components/HealthPlanSheet'
import { HEALTH_PLAN_INTRO_FLAG_KEY } from '../../lib/healthPlan'
import { AiLabel, AI_SERVICE_NOTICE } from '../../components/AiLabel'
import { LegalLinks } from '../../components/LegalLinks'
import {
  EXERCISES, exerciseKcal, formatDateShort, guessMealType, shiftDate,
  todayKey, waterTargetMl,
} from '../../lib/nutrition'
import { computeStreak, MILESTONES } from '../../lib/streak'
import {
  LEVEL_LABELS, levelOfScore, nextMealAdvice, summarizeEntries, categoryOf,
} from '../../lib/foodInsight'
import {
  CHECKIN_MEAL, CHECKIN_WATER, CHECKIN_EXERCISE,
  dailyCheckinHoney,
} from '../../lib/invite'
import { STREAK_BADGES } from '../../lib/badge'
import { isSignedIn } from '../../lib/auth'
import {
  syncFromHealth, isHealthConnected, isUsableHealthStatus, healthStatusHint,
  estimateActivityKcal, getHealthVendor, HEALTH_SYNC_INTERVAL_MS,
  type HealthSyncData,
} from '../../lib/health'
import {
  consumePendingInvite, getPendingInvite, readInviteFromEnterOptions,
  readInviteFromParams, setPendingInvite,
} from '../../lib/inviteLink'
import { STREAK_BONUS_AMOUNT, fmtNum, isPro, isLifetime, ACTIVITY_EATBACK_RATIO, DEFAULT_STEP_GOAL, MEAL_PAYWALL_REASON, HONEY_PRICE, freePhotoQuotaLine, proDaysLeft, streakHoneyDue, dayMineralLine, memberExpiryNote, personalFoodsFromRecipes, rankDinnerFoods, suggestDinner, DINNER_CONFIRM, DINNER_TITLE, type DinnerFood, type DietFood, type DietPlanRun, type Entitlement } from '@dbee/shared'
import { explainMeal, LlmFeatureError, type DetectedFood } from '../../lib/ai'
import { openPaywall } from '../../lib/upsell'
import { AiConsent } from '../../components/AiConsent'
import { grantAiConsent, hasAiConsent } from '../../lib/aiConsent'
import { MealEditForm } from '../../components/MealEditForm'
import { calendarWeekKind, calendarWeekRange, calendarWeekSentence, correctionShouldRemember, manualCopyFrom, mealEditDraftFrom, mealEditPatch, mealSourceLabel, mealSourceNote, personalItemFromMeal, sameAsYesterdayRows, summarizeCalendarWeek, pendingExercise, pendingMeals, pendingWaterMl, markOutboxReminded, staleOutboxNote, OUTBOX_PENDING_LABEL, SAME_AS_YESTERDAY, TRASH_HINT, CHECKIN_RESTORE_NOTE, type MealEditDraft, type OutboxItem } from '@dbee/shared'
import { flushOutbox, readOutbox, removeOutbox, replaceOutbox, saveExerciseOrKeep, saveMealsOrKeep, saveWaterOrKeep } from '../../lib/outboxQueue'
import './index.scss'

const MEAL_LABELS = { breakfast: '早餐', lunch: '午餐', dinner: '晚餐', snack: '加餐' } as const
const MEAL_ORDER = ['breakfast', 'lunch', 'dinner', 'snack'] as const
type MealType = (typeof MEAL_ORDER)[number]

// 记录饮食的全部逻辑（最近吃过聚合、草稿、判重、冲突保存）已下沉到
// components/LogSheet.tsx，与主工程 src/pages/LogSheet.tsx 同源。

const MACRO_META = [
  { key: 'protein_g', label: '蛋白质', color: '#3f9463', icon: IconPea },
  { key: 'carb_g', label: '碳水化合物', color: '#f2a93b', icon: IconDrop },
  { key: 'fat_g', label: '脂肪', color: '#e8c93e', icon: IconDrop },
] as const

const STREAK_WINDOW_DAYS = 185

export default function Index() {
  const [loggedIn, setLoggedIn] = useState(false)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [logDate, setLogDate] = useState(todayKey())
  const [entries, setEntries] = useState<MealEntry[]>([])
  const [outbox, setOutbox] = useState<OutboxItem[]>([])
  const [staleNote, setStaleNote] = useState<string | null>(null)
  const [yesterdayEntries, setYesterdayEntries] = useState<MealEntry[]>([])
  const [trashNote, setTrashNote] = useState('')
  const [trashOpen, setTrashOpen] = useState(false)
  const [trashItems, setTrashItems] = useState<MealEntry[] | null>(null)
  const [copyingMeal, setCopyingMeal] = useState<MealType | null>(null)
  const [water, setWater] = useState<WaterLog[]>([])
  const [exercise, setExercise] = useState<ExerciseLog[]>([])
  const [recentMeals, setRecentMeals] = useState<MealSlim[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [mealNote, setMealNote] = useState('')
  const [mealBusy, setMealBusy] = useState(false)
  const [mealErr, setMealErr] = useState('')
  const [mealConsentOpen, setMealConsentOpen] = useState(false)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [inviteCode, setInviteCode] = useState('')
  const [homeEntitlement, setHomeEntitlement] = useState<Entitlement | null>(null)
  const [honeyBalance, setHoneyBalance] = useState<number | null>(null)
  const [photoLeft, setPhotoLeft] = useState<number | null>(null)
  const [honeyPromptSeen, setHoneyPromptSeen] = useState(
    () => Taro.getStorageSync('dbee.honey100.seen') === '1',
  )

  // 原位编辑与删除确认
  const [editingId, setEditingId] = useState<number | null>(null)
  const [editDraft, setEditDraft] = useState<MealEditDraft | null>(null)
  const [editSource, setEditSource] = useState<MealEntry | null>(null)
  // 对齐主端 Dashboard 的 savingEdit：防止连点触发多次保存
  const [savingEdit, setSavingEdit] = useState(false)
  const [pendingDeleteId, setPendingDeleteId] = useState<number | null>(null)

  // 运动录入
  const [exName, setExName] = useState(EXERCISES[0].name)
  const [exMinutes, setExMinutes] = useState('30')

  // 健康数据源同步（对齐主端 Dashboard 的 healthSteps / healthActiveKcal / healthSyncHint）
  const [healthSteps, setHealthSteps] = useState(0)
  const [healthActiveKcal, setHealthActiveKcal] = useState(0)
  const [healthSyncHint, setHealthSyncHint] = useState('')

  // 「记一餐」统一录入弹层：对齐主端 Dashboard 的 setSheetMeal + LogSheet。
  // 旧实现把入口拆成「原生 ActionSheet 二选一 + 跳 scan 独立页 + 首页内嵌手录 Sheet」
  // 三块割裂容器，是移植时走平台原生捷径造成的走样，并非平台能力限制。
  const [logSheetMeal, setLogSheetMeal] = useState<MealType | null>(null)
  const [dinnerSeed, setDinnerSeed] = useState<DetectedFood[] | null>(null)
  // 首次完成引导后落地首页自动展示一次方案 Sheet（老用户不写旗标，天然不弹）
  const [introPlan, setIntroPlan] = useState(false)
  const [dietRun, setDietRun] = useState<DietPlanRun | null>(null)
  const [dietFoods, setDietFoods] = useState<DietFood[]>([])

  const today = todayKey()

  /* ── 健康数据源同步 ──────────────────────────────────────────────────
   * 🔴 2026-11-18 改造（用户实测反馈：连接后今日步数不刷新 / 登录不实时）：
   *   旧版把整段同步锁在 useEffect([]) 内，**只在 mount 跑一次**。而首页是 tabBar 页，
   *   从「我的」连完微信运动切回来不会重新 mount → 步数纹丝不动，必须杀掉小程序重进。
   *   现拆成可反复调用的 refreshHealth(live)，并在三个真实时机触发：
   *     ① 登录态确立（useEffect[loggedIn]）② 每次进入首页（useDidShow）③ 60s 轮询
   *   live 参数区分两档：
   *     · live=true  → 静默实时同步，取微信运动**当时**的步数（①②用，零弹框）
   *     · live=false → 只读本地缓存（③用）。微信运动只在用户进入小程序时更新，
   *       轮询做实时同步拿到的仍是同一份快照，却每分钟一次 wx.login + 网关调用，
   *       会撞 jscode2session 频控（errcode 45011）把正常登录链路拖成 503。
   */
  const healthAliveRef = useRef(true)
  useEffect(() => {
    healthAliveRef.current = true
    return () => { healthAliveRef.current = false }
  }, [])

  const healthVendor = useMemo(() => getHealthVendor(), [])

  /** 只有可用状态才写回数值：授权被拒 / 查询报错时返回的 0 会抹掉已有步数 */
  const applyHealthSync = useCallback((data: HealthSyncData) => {
    if (!healthAliveRef.current) return
    if (isUsableHealthStatus(data.status)) {
      setHealthSteps(data.steps)
      setHealthActiveKcal(data.activeKcal)
      setHealthSyncHint('')
    } else {
      setHealthSyncHint(healthStatusHint(data.status, healthVendor.label))
    }
  }, [healthVendor.label])

  /**
   * 拉一次步数。未连接微信运动时直接返回（不发无意义请求）。
   * 任何异常都吞掉并保留旧值 —— 步数展示不该因一次网络抖动变成报错页。
   */
  const refreshHealth = useCallback(async (live: boolean) => {
    if (!healthAliveRef.current) return
    let connected = false
    try {
      connected = await isHealthConnected()
    } catch {
      connected = false
    }
    if (!healthAliveRef.current || !connected) return
    try {
      applyHealthSync(await syncFromHealth({ live }))
    } catch { /* 保留旧值 */ }
  }, [applyHealthSync])

  // 登录态确立 → 立即实时刷新，并挂上轮询（轮询只读缓存，见上方 live 说明）
  useEffect(() => {
    if (!loggedIn) return
    void refreshHealth(true)
    const timer = setInterval(() => { void refreshHealth(false) }, HEALTH_SYNC_INTERVAL_MS)
    return () => clearInterval(timer)
  }, [loggedIn, refreshHealth])

  // 分享卡片落地：从 query 读邀请码（?invite=CODE，兼容旧版 ?inviter=CODE）。
  // router.params 只在冷启动可靠；热启动（后台时点新卡片）只触发 onShow，
  // 故 useDidShow 里另用 getEnterOptionsSync 读「本次进入」的参数。
  const router = useRouter()

  /** 落地读码：本次进入的启动参数优先，页面 query 兜底 */
  function pickLandedInvite(): string {
    return readInviteFromEnterOptions() || readInviteFromParams(router.params as Record<string, unknown> | undefined)
  }

  // 冷启动时 onLoad 与 onShow 会先后各触发一次，两处都做「已登录→消费邀请码」，
  // 而 state（loggedIn）此刻尚未提交，闭包守卫拦不住并发。用一个 ref 记录
  // 「本次已发起消费」，保证 consumePendingInvite 不重复跑（bind_invite 幂等，
  // 但重复调用会白白多打一次 RPC 并可能计入风控）。
  const inviteConsumingRef = useRef(false)
  function ensureInviteConsumed() {
    if (inviteConsumingRef.current) return
    inviteConsumingRef.current = true
    void consumePendingInvite().finally(() => {
      inviteConsumingRef.current = false
    })
  }

  /**
   * 读到落地码则暂存；已登录立即消费（老用户重复点卡片，bind_invite 幂等）。
   *
   * 去重必要性：`getEnterOptionsSync()` 返回的是「**本次进入小程序**」的参数，
   * 同一次进入内恒定不变。而 onShow 在页面间来回时（首页 → 拍照识别 → 返回）
   * 会反复触发。若不去重，每次返回都会把**已消费并清除**的码重新存回 Storage
   * 再绑一次 —— bind_invite 会返回 'already'（幂等，不会重复发积分），
   * 但白白多打一次 RPC，还可能计入 60s/5 次的风控统计。
   * 用 ref 记住「本次进入已处理过的码」：只有读到**不同**的码（= 热启动点了
   * 新卡片）才重新暂存并绑定。
   */
  const handledEnterCodeRef = useRef('')
  function captureLandedInvite(signedIn: boolean) {
    const landed = pickLandedInvite()
    const isNewLanding = landed && landed !== handledEnterCodeRef.current
    if (isNewLanding) {
      handledEnterCodeRef.current = landed
      setPendingInvite(landed)
    }
    // 有新码，或还留着上次未绑成（非终态）的残留码 → 尝试消费
    if (signedIn && (isNewLanding || getPendingInvite())) ensureInviteConsumed()
  }

  useLoad(async () => {
    const ok = await isSignedIn()
    setLoggedIn(ok)
    captureLandedInvite(ok)
  })

  // 从登录页返回时刷新登录态：小程序是 navigateTo 打开登录页，登录成功后
  // 用户返回首页，而首页此时仍是 useLoad 时读到的 loggedIn=false，会一直
  // 卡在 auth gate（必须杀掉小程序重进）。onShow 在返回栈弹出时必触发。
  // 同时这里也是**热启动**的唯一入口：小程序在后台时用户点了新的分享卡片，
  // onLoad 不重跑、router.params 还是旧值，只有 getEnterOptionsSync 能拿到新码。
  // 🔴 跨页返回必须刷新（2026-11-08 生产实证修复）：
  //   scan / recipes / checkin 是独立页面，写库后本页 entries 不会自动更新，
  //   用户点「早餐/午餐/晚餐」拍照后返回首页看不到记录；且 entries.length 不变
  //   会让下面 4 个积分 useEffect 全部漏结算（打卡积分/里程碑/徽章/受邀结算）。
  //   主端 LogSheet 靠 onSaved() → Dashboard.load() 完成同一职责，小程序多页
  //   结构没有回调，只能由 onShow 承担。首次 onShow 由 [loggedIn, logDate] 的
  //   useEffect 负责加载，这里跳过以免双请求。
  const shownOnceRef = useRef(false)

  useDidShow(async () => {
    // 首次引导旗标：onboarding 写入，读到即清，保证只弹一次
    try {
      if (Taro.getStorageSync(HEALTH_PLAN_INTRO_FLAG_KEY) === '1') {
        Taro.removeStorageSync(HEALTH_PLAN_INTRO_FLAG_KEY)
        setIntroPlan(true)
      }
    } catch { /* ignore */ }
    if (!loggedIn) {
      const ok = await isSignedIn()
      if (!ok) return
      setLoggedIn(true)
      // 登录页已绑过码则这里是空操作；若当时会话未就绪（非终态）留了码，
      // 回首页这一刻会话通常已稳定，补一次消费。
      captureLandedInvite(true)
      // 🔴 这里**刻意不调** refreshHealth：setLoggedIn(true) 会让下面
      //   [loggedIn] 的 useEffect 立即跑一次实时刷新（毫秒级，用户无感）。
      //   若两处都调，登录瞬间会打两次 wx.login + 两次网关解密 —— 与轮询
      //   特意降级为读缓存以避免 jscode2session 频控（45011）的设计自相矛盾。
      shownOnceRef.current = true
      return
    }
    // 热启动（从聊天卡片切回）也要补读落地码
    captureLandedInvite(true)
    // 🔴 shownOnceRef 守卫与上面的 load() 同一理由：冷启动 onLoad 与 onShow 会先后
    //   各触发一次，此时 [loggedIn] 的 useEffect 已经负责首刷，这里跳过以免双请求
    //   （双请求 = 两次 wx.login + 两次网关解密，白耗且可能撞 jscode2session 频控）。
    //   非首次 onShow（tab 切回 / 热启动）才实时刷新 —— 这正是用户反馈的
    //   「在『我的』连完微信运动切回首页，步数不更新」的场景：tabBar 页不重新 mount。
    if (shownOnceRef.current) {
      void load()
      void refreshHealth(true)
    }
    shownOnceRef.current = true
  })

  // 删除确认 3 秒自动复位
  useEffect(() => {
    if (pendingDeleteId == null) return
    const t = setTimeout(() => setPendingDeleteId(null), 3000)
    return () => clearTimeout(t)
  }, [pendingDeleteId])

  const target = useMemo(() => {
    const p = profile
    if (!p || !p.daily_calorie_target) {
      return { calories: 1800, protein_g: 90, carb_g: 220, fat_g: 50 }
    }
    return {
      calories: p.daily_calorie_target,
      protein_g: p.protein_target_g ?? 0,
      carb_g: p.carb_target_g ?? 0,
      fat_g: p.fat_target_g ?? 0,
    }
  }, [profile])

  const waterTarget = useMemo(() => waterTargetMl(profile?.current_weight_kg), [profile?.current_weight_kg])

  const load = async () => {
    setLoading(true)
    setError('')
    try {
      await flushOutbox()
      const [m, w, x, recent, yesterday, p, catalog, active] = await Promise.all([
        listMealsByDate(logDate),
        listWaterByDate(logDate),
        listExerciseByDate(logDate),
        listLoggedMeals(shiftDate(today, -STREAK_WINDOW_DAYS), today),
        listMealsByDate(shiftDate(logDate, -1)),
        getProfile(),
        fetchDietCatalog().catch(() => null),
        fetchActiveDietRun().catch(() => null),
      ])
      setEntries(m)
      setYesterdayEntries(yesterday)
      setWater(w)
      setExercise(x)
      setRecentMeals(recent)
      setDietFoods(catalog?.foods ?? [])
      setDietRun(active)
      if (p) setProfile(p)
      // 已登录但尚未完成引导 → 跳转新手引导（对齐主工程 loading→onboarding 阶段流转）
      if (p && !p.onboarded) {
        Taro.reLaunch({ url: '/pages/onboarding/onboarding' })
        return
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : '加载失败')
    } finally {
      setOutbox(await readOutbox())
      setLoading(false)
    }
  }

  useEffect(() => {
    if (loggedIn) void load()
  }, [loggedIn, logDate])

  // 登录后拉取邀请码，供分享卡片带参
  useEffect(() => {
    if (!loggedIn) return
    void getMyInviteCode().then((code) => {
      if (code) setInviteCode(code)
    }).catch(() => {})
  }, [loggedIn])

  const loggedDates = useMemo(
    () => Array.from(new Set(recentMeals.map((r) => r.log_date))),
    [recentMeals],
  )

  const shownMeals = useMemo(() => {
    const pending = pendingMeals(outbox, logDate).map((item) => ({
      pendingKey: item.clientKey,
      log_date: item.logDate,
      meal_type: item.mealType as MealEntry['meal_type'],
      food_name: item.foodName,
      quantity_text: item.quantityText,
      grams: item.grams,
      calories: item.calories,
      protein_g: item.proteinG,
      carb_g: item.carbG,
      fat_g: item.fatG,
      sodium_mg: item.sodiumMg,
      fiber_g: item.fiberG,
      added_sugar_g: item.addedSugarG,
      source: (item.source || 'manual') as MealEntry['source'],
      ai_note: item.aiNote,
    }))
    return [...entries, ...pending]
  }, [entries, outbox, logDate])

  const totals = useMemo(() => shownMeals.reduce(
    (acc, e) => {
      acc.kcal += Number(e.calories) || 0
      acc.p += Number(e.protein_g) || 0
      acc.c += Number(e.carb_g) || 0
      acc.f += Number(e.fat_g) || 0
      acc.na += Number(e.sodium_mg) || 0
      acc.fb += Number(e.fiber_g) || 0
      acc.as += Number(e.added_sugar_g) || 0
      return acc
    },
    { kcal: 0, p: 0, c: 0, f: 0, na: 0, fb: 0, as: 0 },
  ), [shownMeals])

  const serverWaterMl = useMemo(() => water.reduce((s, w) => s + (Number(w.amount_ml) || 0), 0), [water])
  const waterMl = serverWaterMl + pendingWaterMl(outbox, logDate)
  const shownExercise = useMemo(() => [
    ...exercise.map((item) => ({ ...item, pendingKey: undefined as string | undefined })),
    ...pendingExercise(outbox, logDate).map((item) => ({
      id: undefined as number | undefined,
      pendingKey: item.clientKey,
      log_date: item.logDate,
      name: item.name,
      minutes: item.minutes,
      calories: item.calories,
    })),
  ], [exercise, outbox, logDate])
  const burnKcal = useMemo(() => shownExercise.reduce((s, x) => s + (Number(x.calories) || 0), 0), [shownExercise])
  // 对齐主端 Dashboard:108-109 / 265-267：健康数据源是手动运动的有效补充，不是替代。
  // 活动能量已含全天活动（含手动运动），若叠加会重复计 → 二者取较大者，保守不虚高。
  const stepGoal = profile?.step_goal && profile.step_goal > 0 ? profile.step_goal : DEFAULT_STEP_GOAL
  const activityKcal = useMemo(() => {
    if (healthActiveKcal > 0) return healthActiveKcal
    return estimateActivityKcal(healthSteps, profile?.current_weight_kg, profile?.height_cm)
  }, [healthActiveKcal, healthSteps, profile?.current_weight_kg, profile?.height_cm])
  const effectiveBurnKcal = Math.max(burnKcal, activityKcal)
  const netKcal = Math.round(totals.kcal - effectiveBurnKcal * ACTIVITY_EATBACK_RATIO)
  const remain = Math.round(target.calories - netKcal)
  const over = remain < 0
  const isToday = logDate === today
  const lunchLogged = isToday && shownMeals.some((meal) => meal.meal_type === 'lunch')
  const dinnerLogged = isToday && shownMeals.some((meal) => meal.meal_type === 'dinner')
  const [dinnerFoods, setDinnerFoods] = useState<DinnerFood[]>([])
  useEffect(() => {
    if (!loggedIn || !lunchLogged || dinnerLogged) return
    let alive = true
    void Promise.all([
      listRecentMeals(30, 200).catch(() => [] as MealEntry[]),
      listRecipes().catch(() => [] as Recipe[]),
    ]).then(([meals, recipes]) => {
      if (!alive) return
      const personal = personalFoodsFromRecipes(recipes).map((item) => ({
        name: item.food_name,
        grams: item.grams,
        calories: item.calories,
        protein_g: item.protein_g,
        carb_g: item.carb_g,
        fat_g: item.fat_g,
        sodium_mg: item.sodium_mg,
        fiber_g: item.fiber_g,
      }))
      const recent = meals.map((item) => ({
        name: item.food_name,
        grams: Number(item.grams) || 0,
        calories: Number(item.calories) || 0,
        protein_g: Number(item.protein_g) || 0,
        carb_g: Number(item.carb_g) || 0,
        fat_g: Number(item.fat_g) || 0,
        sodium_mg: item.sodium_mg,
        fiber_g: item.fiber_g,
      }))
      setDinnerFoods(rankDinnerFoods(personal, recent))
    })
    return () => { alive = false }
  }, [loggedIn, lunchLogged, dinnerLogged])
  const dinner = useMemo(
    () => suggestDinner(remain, lunchLogged, dinnerLogged, dinnerFoods),
    [remain, lunchLogged, dinnerLogged, dinnerFoods],
  )
  const mineralLine = isToday
    ? dayMineralLine(shownMeals.map((meal) => ({
      calories: Number(meal.calories) || 0,
      sodium_mg: meal.sodium_mg,
      fiber_g: meal.fiber_g,
    })))
    : null
  const nextAction = !isToday || loading
    ? null
    : shownMeals.length === 0
      ? { label: '记一餐', run: () => openLogSheet() }
      : waterMl < waterTarget
        ? { label: waterMl > 0 ? '再记一杯' : '记一杯水', run: () => { void handleWater(250) } }
        : null
  const [sourceNoteId, setSourceNoteId] = useState<number | null>(null)
  const [weekSentence, setWeekSentence] = useState<string | null>(null)
  const weekKind = isToday ? calendarWeekKind(logDate) : null
  useEffect(() => {
    if (!weekKind) {
      setWeekSentence(null)
      return
    }
    const range = calendarWeekRange(logDate, weekKind)
    let alive = true
    void listReportMeals(range.start, range.end)
      .then((meals) => {
        if (!alive) return
        const summary = summarizeCalendarWeek(meals, range.start, range.end)
        setWeekSentence(summary ? calendarWeekSentence(range.title, summary) : null)
      })
      .catch(() => {
        if (alive) setWeekSentence(null)
      })
    return () => {
      alive = false
    }
  }, [logDate, weekKind])

  const streak = useMemo(() => computeStreak(loggedDates, today), [loggedDates, today])

  // 小程序右上角「转发」与「分享到朋友圈」基础适配（P0-4）
  useShareAppMessage(() => {
    const title = streak.current > 0
      ? `我用 D-Bee 记录了今天的饮食，已连续打卡 ${streak.current} 天`
      : '我在用「自律蜜蜂」记录饮食、自律打卡，一起变自律吧！'
    const path = inviteCode ? `/pages/index/index?invite=${encodeURIComponent(inviteCode)}` : '/pages/index/index'
    return { title, path }
  })

  useShareTimeline(() => {
    const title = streak.current > 0
      ? `我用 D-Bee 记录了今天的饮食，已连续打卡 ${streak.current} 天`
      : '我在用「自律蜜蜂」记录饮食、自律打卡，一起变自律吧！'
    const query = inviteCode ? `invite=${encodeURIComponent(inviteCode)}` : ''
    return { title, query }
  })

  // 积分跨过 100 分提示一次；会员到期当天在首页写出月卡和年卡。
  useEffect(() => {
    if (!loggedIn) {
      setPhotoLeft(null)
      return
    }
    let cancelled = false
    void (async () => {
      const [ent, bal, quota] = await Promise.all([
        getEntitlement().catch(() => null),
        getHoneyBalance().catch(() => null),
        getPhotoQuota().catch(() => null),
      ])
      if (cancelled) return
      setHomeEntitlement(ent)
      setPhotoLeft(
        ent && isPro(ent) ? null
          : quota && quota.degraded !== true ? Math.max(0, quota.totalRemaining)
            : null,
      )
      const balance = bal ? bal.balance : null
      setHoneyBalance(balance)
      if (balance != null && balance < HONEY_PRICE.pro1Day) {
        Taro.removeStorageSync('dbee.honey100.seen')
        setHoneyPromptSeen(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [loggedIn, entries.length])

  /* ── 积分与奖励结算引擎（严格对齐主工程 Dashboard，四端逻辑一致）── */

  // 连续打卡每满 7 天 → 自动发放识别次数奖励（7/14/21…各送 2 次识别）。
  // 以「当前连续段满周那天的日期」作 grant_key，每满一周发一次。
  useEffect(() => {
    if (!streak.streak7Date) return
    // 对齐主端 Dashboard:278-281：Pro 会员无限次识别，不再发放识别次数奖励
    void (async () => {
      const ent = await getEntitlement()
      if (isPro(ent)) return
      void grantPhotoBonus('streak7', streak.streak7Date!, STREAK_BONUS_AMOUNT)
    })()
  }, [streak.streak7Date])

  // 每日打卡积分：记餐 +5 / 饮水达标 +2 / 运动 +2（仅「今天」结算，历史补记不发）。
  // 三项独立 reason + ref_id=当日日期，靠 UNIQUE 防重复。
  useEffect(() => {
    if (!isToday || loading) return
    const d = dailyCheckinHoney({
      mealCount: entries.length,
      waterMl: serverWaterMl,
      waterTargetMl: waterTarget,
      exerciseCount: exercise.length,
    })
    const date = today
    if (d.meal > 0) void grantHoney('checkin_meal', date, CHECKIN_MEAL)
    if (d.water > 0) void grantHoney('checkin_water', date, CHECKIN_WATER)
    if (d.exercise > 0) void grantHoney('checkin_exercise', date, CHECKIN_EXERCISE)
  }, [isToday, loading, entries.length, serverWaterMl, waterTarget, exercise.length, today])

  // 当前连续段里每一档都发一次。键是「档位 + 该档那天」，补记跳档时把漏掉的档补上。
  useEffect(() => {
    if (!streak.activeToday) return
    for (const due of streakHoneyDue(loggedDates, today)) {
      void grantHoney('streak_milestone', due.refId, due.amount)
    }
    const badgeKey = STREAK_BADGES[streak.current]
    if (badgeKey) void unlockBadge(badgeKey)
  }, [streak.current, streak.activeToday, today, loggedDates])

  // 受邀人 7 日打卡达标 → 结算双向奖励（新人 +200+7天Pro，邀请人 +250）。幂等。
  useEffect(() => {
    if (!isToday || loading || !profile?.invited_by) return
    if (entries.length > 0) void settleInviteCheckin()
  }, [isToday, loading, profile?.invited_by, entries.length])


  useEffect(() => {
    const note = staleOutboxNote(outbox, Date.now())
    setStaleNote(note)
    if (!note) return
    const next = markOutboxReminded(outbox, Date.now())
    setOutbox(next)
    void replaceOutbox(next)
  }, [outbox])

  const byMeal = useMemo(() => {
    const map: Record<MealType, Array<MealEntry & { pendingKey?: string }>> = { breakfast: [], lunch: [], dinner: [], snack: [] }
    for (const e of shownMeals) {
      const k = (e.meal_type in map ? e.meal_type : 'snack') as MealType
      map[k].push(e)
    }
    return map
  }, [shownMeals])

  const dayInsight = useMemo(() => summarizeEntries(shownMeals, categoryOf), [shownMeals])

  async function explainThisMeal() {
    const ent = await getEntitlement().catch(() => null)
    if (!isPro(ent)) {
      void openPaywall(MEAL_PAYWALL_REASON)
      return
    }
    if (!hasAiConsent(profile)) {
      setMealConsentOpen(true)
      return
    }
    setMealBusy(true)
    setMealErr('')
    try {
      const text = await explainMeal({
        kcal: Math.round(totals.kcal),
        protein: Math.round(totals.p),
        carb: Math.round(totals.c),
        fat: Math.round(totals.f),
        foods: entries.map((e) => e.food_name).filter(Boolean).slice(0, 12),
      })
      setMealNote(text)
    } catch (e) {
      if (e instanceof LlmFeatureError && e.code === 'pro_required') void openPaywall(MEAL_PAYWALL_REASON)
      else if (e instanceof LlmFeatureError && e.code === 'gate_unavailable') setMealErr('AI 服务暂不可用，请稍后重试')
      else setMealErr(e instanceof Error ? e.message : '解读失败，请稍后重试')
    } finally {
      setMealBusy(false)
    }
  }
  const eatenMeals = useMemo(() => new Set<string>(entries.map((e) => e.meal_type)), [entries])
  const advice = useMemo(() => nextMealAdvice(remain, eatenMeals), [remain, eatenMeals])

  const weekBars = useMemo(() => {
    const map = new Map<string, number>()
    for (const m of recentMeals) map.set(m.log_date, (map.get(m.log_date) ?? 0) + (Number(m.calories) || 0))
    return Array.from({ length: 7 }, (_, i) => {
      const d = shiftDate(today, i - 6)
      return { date: d, kcal: Math.round(map.get(d) ?? 0), logged: map.has(d), isToday: d === today }
    })
  }, [recentMeals, today])

  const weekPeak = useMemo(() => Math.max(target.calories, ...weekBars.map((b) => b.kcal), 1), [target.calories, weekBars])

  const checkupLevel = dayInsight.avgScore === null ? null : levelOfScore(dayInsight.avgScore)
  const checkupTone = checkupLevel === 'great' || checkupLevel === 'good' ? 'is-good' : checkupLevel === 'ok' ? 'is-ok' : 'is-warn'

  // 饮食体检折叠状态（对齐主工程：登录后默认收起，可展开详情区）
  const [checkupCollapsed, setCheckupCollapsed] = useState(true)

  // 给你的建议（来自引导时 AI 生成的 plan_summary）
  const planAdvice = useMemo(() => {
    if (!profile?.plan_summary) return []
    try {
      const parsed = JSON.parse(profile.plan_summary) as { summary?: string; advice?: string[] }
      return parsed.advice ?? []
    } catch {
      return []
    }
  }, [profile?.plan_summary])

  const waterPct = Math.min(100, Math.round((waterMl / waterTarget) * 100))

  /* ── 交互 ── */

  async function handleDelete(id?: number) {
    if (!id) return
    if (pendingDeleteId !== id) { setPendingDeleteId(id); return }
    setPendingDeleteId(null)
    setError('')
    // 对齐主端 Dashboard:388-393：以**被删记录自身**的 log_date 为准，
    // 而非页面当前选中日期（补记历史日期时两者不同，用后者会误收/漏收积分）。
    const recordDate = entries.find((e) => e.id === id)?.log_date
    try {
      const removed = await deleteMeal(id)
      if (recordDate && recordDate === today) void refundCheckinHoney(recordDate)
      if (removed === 'trash') setTrashNote(TRASH_HINT)
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : '删除失败')
    }
  }

  function startEdit(e: MealEntry) {
    if (e.id == null) return
    setEditingId(e.id)
    setEditSource(e)
    setEditDraft(mealEditDraftFrom(e))
  }

  async function saveEdit() {
    if (editingId == null || !editDraft || !editSource || savingEdit) return
    const built = mealEditPatch(editDraft, editSource)
    if (!built.ok) {
      setError(built.error)
      Taro.showToast({ title: built.error, icon: 'none' })
      return
    }
    setSavingEdit(true)
    setError('')
    try {
      await updateMealEntry(editingId, built.patch)
      let rememberFailed = ''
      if (correctionShouldRemember(editSource, built.patch)) {
        try {
          await rememberCorrectedFood(personalItemFromMeal(built.patch))
        } catch (rememberError) {
          rememberFailed = rememberError instanceof Error ? rememberError.message : '这一餐已改正。写入我的食物失败，下次搜索还会用食物库里的数字。'
        }
      }
      setEditingId(null)
      setEditDraft(null)
      await load()
      if (rememberFailed) setError(rememberFailed)
    } catch (e) {
      const msg = e instanceof Error ? e.message : '修改失败'
      setError(msg)
      Taro.showToast({ title: msg, icon: 'none', duration: 2500 })
    } finally {
      setSavingEdit(false)
    }
  }

  async function copyYesterday(meal: MealType) {
    const rows = sameAsYesterdayRows(yesterdayEntries, meal, logDate)
    if (rows.length === 0 || copyingMeal) return
    setCopyingMeal(meal)
    setError('')
    try {
      await saveMealsOrKeep(rows.map((row) => manualCopyFrom(row, logDate, meal)))
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : '复记失败')
    } finally {
      setCopyingMeal(null)
    }
  }

  async function toggleTrash() {
    if (trashOpen) {
      setTrashOpen(false)
      return
    }
    setError('')
    try {
      const list = await listMealTrash()
      setTrashItems(list)
      setTrashOpen(true)
    } catch (e) {
      setError(e instanceof Error ? e.message : '读取回收站失败')
    }
  }

  async function handleRestore(id?: number) {
    if (!id) return
    const restoredDate = trashItems?.find((item) => item.id === id)?.log_date
    setError('')
    try {
      await restoreMeal(id)
      if (restoredDate === today) setTrashNote(CHECKIN_RESTORE_NOTE)
      setTrashItems(await listMealTrash())
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : '恢复失败')
    }
  }

  async function handleWater(ml: number) {
    setError('')
    try {
      const kept = await saveWaterOrKeep(logDate, ml)
      if (kept === 'kept') {
        setOutbox(await readOutbox())
        return
      }
      setWater(await listWaterByDate(logDate))
    } catch (e) { setError(e instanceof Error ? e.message : '记录饮水失败') }
  }

  /* ── 手动记一餐（P0-D）── */



  async function handleWaterUndo() {
    setError('')
    try {
      const pending = outbox.filter((row) => row.kind === 'water' && row.logDate === logDate)
      if (pending.length > 0) {
        setOutbox(await removeOutbox(pending[pending.length - 1].clientKey))
        return
      }
      await undoLastWater(logDate)
      // 撤销饮水后收回当日 checkin_water 积分（若总量不再达标，幂等）
      if (logDate === today) void refundCheckinWater(logDate)
      setWater(await listWaterByDate(logDate))
    } catch (e) { setError(e instanceof Error ? e.message : '撤销失败') }
  }

  async function handleAddExercise() {
    setError('')
    const minutes = Math.max(1, Math.round(Number(exMinutes) || 0))
    const kcal = exerciseKcal(exName, minutes, profile?.current_weight_kg)
    try {
      const kept = await saveExerciseOrKeep({ log_date: logDate, name: exName, minutes, calories: kcal })
      if (kept === 'kept') {
        setOutbox(await readOutbox())
        return
      }
      setExercise(await listExerciseByDate(logDate))
    } catch (e) {
      setError(e instanceof Error ? e.message : '记录运动失败')
    }
  }

  async function handleDelExercise(id?: number, pendingKey?: string) {
    setError('')
    try {
      if (pendingKey) {
        setOutbox(await removeOutbox(pendingKey))
        return
      }
      if (!id) return
      setExercise(await deleteExercise(id, logDate))
      // 删除运动后收回当日 checkin_exercise 积分（若当日已无运动，幂等）
      if (logDate === today) void refundCheckinExercise(logDate)
    } catch (e) { setError(e instanceof Error ? e.message : '删除失败') }
  }

  function goLogin() { Taro.navigateTo({ url: '/pages/login/login' }) }

  /**
   * 「记一餐」入口：对齐主端 Dashboard 的 setSheetMeal(m) / guessMealType()。
   * 打开同一个 LogSheet 弹层并传入餐次与日期，弹层内 4 模式共用草稿与保存链路。
   * 不再使用 Taro.showActionSheet + navigateTo，餐次 chip 在弹层内可再切换。
   */
  function openLogSheet(meal?: MealType, seed?: DinnerFood[]) {
    setDinnerSeed(seed && seed.length ? seed.map((food) => ({
      food_name: food.name,
      quantity_text: `${Math.round(food.grams)} 克`,
      grams: Math.round(food.grams),
      calories: Math.round(food.calories),
      protein_g: food.protein_g,
      carb_g: food.carb_g,
      fat_g: food.fat_g,
      sodium_mg: food.sodium_mg == null ? undefined : food.sodium_mg,
      fiber_g: food.fiber_g == null ? undefined : food.fiber_g,
      note: '按今天剩下的热量',
    })) : null)
    setLogSheetMeal(meal ?? guessMealType())
  }
  function goInvite() { Taro.navigateTo({ url: '/pages/invite/invite' }) }
  function goCoach() { Taro.navigateTo({ url: '/pages/coach/coach' }) }
  function goLeaderboard() { Taro.navigateTo({ url: '/pages/leaderboard/leaderboard' }) }

  // 未登录：引导去登录
  if (!loggedIn) {
    return (
      <View className='index dash'>
        <View className='auth-gate'>
          <Text className='auth-title'>自律蜜蜂</Text>
          <Text className='auth-desc'>登录后记录你的每一餐，热量与营养一目了然。</Text>
          <Button className='btn-primary' onClick={goLogin}>登录 / 注册</Button>
          {/*
            🔴 登录前的法律文档入口（合规必修，2026-11-05）。
            此前本页未登录时只有标题 + 描述 + 登录按钮，三份法律文档仅挂在
            「我的 → 关于」下，而「我的」页登录后才可达 → 用户注册前看不到隐私政策，
            违反《个人信息保护法》第十七条「处理前以显著方式告知」。
            主端 AuthScreen.tsx:551 在登录页就渲染 SiteFooter，本次补齐这一覆盖差异。
            文案刻意**不写**「登录即表示你已同意」：那是默示同意声明，PIPL 下对
            个人信息处理存在争议，也与本项目「文案如实化」纪律相悖（P0-C 已清过一批
            虚假承诺）。此处只做中性告知，不替用户宣称其已同意。
          */}
          <LegalLinks footer />
        </View>
      </View>
    )
  }

  const exPreview = exerciseKcal(exName, Math.max(1, Math.round(Number(exMinutes) || 0)), profile?.current_weight_kg)

  return (
    <View className='index dash'>
      {/* 顶部：应用名 + 日期导航 */}
      <View className='dash-head'>
        <Text className='dash-title'>自律蜜蜂</Text>
        <View className='date-nav'>
          <Button className='date-arrow' onClick={() => setLogDate((d) => shiftDate(d, -1))}>‹</Button>
          <Button className='date-label' onClick={() => setPickerOpen((v) => !v)}>
            {isToday ? '今天' : formatDateShort(logDate)} ▾
          </Button>
          <Button className='date-arrow' onClick={() => setLogDate((d) => shiftDate(d, 1))}>›</Button>
        </View>
      </View>

      {/* 周历条：左右滑动翻周，点选任意一天 */}
      <WeekStrip
        date={logDate}
        today={today}
        loggedDates={loggedDates}
        onPick={setLogDate}
        onShiftDays={(days) => setLogDate((d) => shiftDate(d, days))}
      />

      {/* 月历选择器 */}
      {pickerOpen && (
        <MonthPicker
          value={logDate}
          today={today}
          loggedDates={loggedDates}
          onSelect={(d) => { setLogDate(d); setPickerOpen(false) }}
          onClose={() => setPickerOpen(false)}
        />
      )}

      {error ? <View className='notice err'><Text>{error}</Text></View> : null}
      {outbox.length > 0 ? <View className='notice'><Text>有 {outbox.length} 条待上传，联网后会自动再试。</Text></View> : null}
      {staleNote ? <View className='notice'><Text>{staleNote}</Text></View> : null}

      {/* 热量卡 */}
      <View className='ring-card'>
        <View className='ring-row'>
          <View className='side-stat'>
            <View className='side-label'>
              <IconFork color='#b9740d' size={15} />
              <Text>已摄入</Text>
            </View>
            <Text className='side-num'>{Math.round(totals.kcal)}</Text>
          </View>

          <Ring value={Math.min(Math.max(netKcal, 0), target.calories)} max={target.calories} size={148} stroke={13}>
            <Text className={`ring-remain ${over ? 'over' : ''}`}>{Math.abs(remain)}</Text>
            <Text className='ring-sub'>{over ? '超出预算' : '剩余'}</Text>
          </Ring>

          <View className='side-stat'>
            <View className='side-label'>
              <Text>已消耗</Text>
              <IconFire color='#d05c4e' size={15} />
            </View>
            <Text className='side-num'>{Math.round(effectiveBurnKcal)}</Text>
          </View>
        </View>

        <View className='ring-macros'>
          {MACRO_META.map((m) => {
            const goal = target[m.key]
            const got = m.key === 'protein_g' ? totals.p : m.key === 'carb_g' ? totals.c : totals.f
            const ratio = goal > 0 ? Math.min(got / goal, 1) : 0
            const Icon = m.icon
            return (
              <View className='rm-col' key={m.key}>
                <View className='rm-head'>
                  <Icon color={m.color} size={13} />
                  <Text>{m.label}</Text>
                </View>
                <View className='rm-track'>
                  <View className='rm-fill' style={{ width: `${ratio * 100}%`, background: m.color }} />
                </View>
                <Text className='rm-val'>{Math.round(got)} / {goal}克</Text>
              </View>
            )
          })}
        </View>
      </View>

      {/* 饮食体检 */}
      {dayInsight.scanned > 0 && dayInsight.avgScore !== null && checkupLevel && (
        <View className='checkup-wrap'>
          <View className='section-title'>
            <Text>饮食体检</Text>
            <Text className='hint'>共 {dayInsight.scanned} 项 · 友好度 {dayInsight.avgScore}</Text>
          </View>
          <View className='card checkup'>
            <View className='checkup-verdict'>
              <View className={`cu-score ${checkupTone}`}>
                <Text>{dayInsight.avgScore}</Text>
              </View>
              <View className='cu-main'>
                <Text className={`cu-level ${checkupTone}`}>{LEVEL_LABELS[checkupLevel]}</Text>
                <Text className='cu-text'>{dayInsight.verdict}</Text>
              </View>
              <View
                className='checkup-toggle'
                onClick={() => setCheckupCollapsed((v) => !v)}
              >
                <Text className={`toggle-chevron ${checkupCollapsed ? 'is-folded' : ''}`}>▾</Text>
                <Text className='toggle-label'>{checkupCollapsed ? '展开' : '收起'}</Text>
              </View>
            </View>

            <View className={`checkup-detail ${checkupCollapsed ? 'is-folded' : ''}`}>
              {dayInsight.risks.length > 0 && (
                <View className='checkup-group'>
                  <Text className='cg-title risk'>建议留意</Text>
                  {dayInsight.risks.map((t) => (
                    <View className='cg-row' key={t.key}>
                      <Text className='cg-label'>{t.label}</Text>
                      <Text className='cg-badge'>{t.count} 项</Text>
                      <Text className='cg-reason'>{t.reason}</Text>
                      <Text className='cg-items'>
                        {t.items.join('、')}
                        {t.count > t.items.length ? ` 等 ${t.count} 项` : ''}
                      </Text>
                    </View>
                  ))}
                </View>
              )}

              {dayInsight.benefits.length > 0 && (
                <View className='checkup-group'>
                  <Text className='cg-title good'>值得肯定</Text>
                  {dayInsight.benefits.map((t) => (
                    <View className='cg-row' key={t.key}>
                      <Text className='cg-label'>{t.label}</Text>
                      <Text className='cg-badge good'>{t.count} 项</Text>
                      <Text className='cg-reason'>{t.reason}</Text>
                      <Text className='cg-items'>
                        {t.items.join('、')}
                        {t.count > t.items.length ? ` 等 ${t.count} 项` : ''}
                      </Text>
                    </View>
                  ))}
                </View>
              )}

              {(totals.na > 0 || totals.fb > 0) && (
                <View className='microline'>
                  {totals.na > 0 && <Text className='micro-pill'>今日钠 {fmtNum(totals.na, 0)} mg</Text>}
                  {totals.fb > 0 && <Text className='micro-pill'>膳食纤维 {fmtNum(totals.fb, 2)} g</Text>}
                  {totals.as > 0 && <Text className='micro-pill'>添加糖 {fmtNum(totals.as, 2)} g</Text>}
                </View>
              )}

              <Text className='helper'>
                按营养成分与烹调方式本地推算{dayInsight.aiAssisted > 0 ? `，其中 ${dayInsight.aiAssisted} 项参考了 AI 评分` : ''}，不消耗 AI 次数。仅供参考，不构成医疗建议。
              </Text>
              <Button className='btn-text' style={{ marginTop: 8 }} disabled={mealBusy} onClick={() => void explainThisMeal()}>
                {mealBusy ? '正在解读…' : '解读这一餐'}
              </Button>
              {/* 🔴 类名必须用 helper / notice err（对齐主工程 Dashboard:758-759）：
                  index.scss 里 .hint 只有嵌套作用域（.section-title / .cal-title 内），
                  .field-err 只在 profile.scss 定义 → 在本 .checkup-detail 内两者均零规则命中，
                  字号会回落到小程序默认（≈32rpx）而明显大于周围 23px 文字（11-17 用户实测反馈）。 */}
              {mealBusy || mealNote ? (
                <AiLabel inline text='解读可能存在误差，不构成医疗或营养建议。' />
              ) : null}
              {mealNote ? <Text className='helper' style={{ marginTop: 8 }}>模型建议：{mealNote}</Text> : null}
              {mealErr ? <Text className='notice err' style={{ marginTop: 8 }}>{mealErr}</Text> : null}
            </View>
          </View>
        </View>
      )}

      {/* 卡路里追踪 */}
      <View className={`advice-strip ${advice.over ? 'is-over' : ''}`}>
        <Text className='as-tag'>卡路里追踪</Text>
        <Text className='as-text'>{advice.text}</Text>
      </View>
      {mineralLine ? <Text className='helper mineral-line'>{mineralLine}</Text> : null}
      {dinner.status === 'note' ? (
        <View className='card dinner-card'>
          <Text className='wk-title'>{DINNER_TITLE}</Text>
          <Text className='wk-line'>{dinner.message}</Text>
        </View>
      ) : null}
      {dinner.status === 'plate' ? (
        <View className='card dinner-card'>
          <Text className='wk-title'>{dinner.title}</Text>
          <Text className='wk-line'>{dinner.items.map((food) => `${food.name} ${Math.round(food.grams)} 克`).join('、')}</Text>
          <View className='wk-btn' onClick={() => openLogSheet('dinner', dinner.items)}>
            <Text className='wk-btn-text'>{DINNER_CONFIRM}</Text>
          </View>
        </View>
      ) : null}

      {/* 近 7 天热量迷你趋势。近 7 天报告在报告页查看。 */}
      <View className='card card-tight mini-trend'>
        <View className='mt-head'>
          <Text className='mt-title'>近 7 天热量</Text>
          <Text className='mt-sub'>虚线为预算 {target.calories} kcal</Text>
        </View>
        <View className='mt-bars'>
          {weekBars.map((b) => {
            const h = Math.max(b.kcal > 0 ? 6 : 0, Math.round((b.kcal / weekPeak) * 100))
            const overDay = b.logged && b.kcal > target.calories * 1.1
            return (
              <View
                key={b.date}
                className={`mt-col ${b.isToday ? 'is-today' : ''}`}
                onClick={() => setLogDate(b.date)}
              >
                <Text className='mt-val'>{b.logged ? b.kcal : ''}</Text>
                <View className='mt-track'>
                  <View className={`mt-fill ${overDay ? 'is-over' : ''}`} style={{ height: `${h}%` }} />
                </View>
                <Text className='mt-day'>{Number(b.date.slice(-2))}</Text>
              </View>
            )
          })}
        </View>
      </View>

      {/* 连续打卡 */}
      <View className='streak-card'>
        <View className='streak-flame'>
          <IconFire color={streak.current > 0 ? '#b9740d' : '#a39c90'} size={22} />
        </View>
        <View className='streak-main'>
          <Text className='streak-num'>
            {streak.current > 0 ? `连续打卡 ${streak.current} 天` : isToday ? '今天还没记录，记一餐就开始' : '这天没有记录'}
          </Text>
          <Text className='streak-sub'>
            最长 {streak.longest} 天 · 累计 {streak.total} 天
            {streak.nextMilestone ? ` · 再坚持 ${streak.nextMilestone - streak.current} 天到 ${streak.nextMilestone} 天里程碑` : ''}
          </Text>
          {streak.current > 0 && MILESTONES.includes(streak.current) ? (
            <Text className='streak-hit'>🎉 达成 {streak.current} 天里程碑！</Text>
          ) : null}
          {nextAction ? (
            <View className='streak-next' onClick={nextAction.run}>
              <Text className='streak-next-text'>{nextAction.label}</Text>
            </View>
          ) : null}
        </View>
      </View>
      {weekSentence ? (
        <View className='week-summary' onClick={() => { void Taro.navigateTo({ url: '/pages/report/report' }) }}>
          <Text className='week-summary-text'>{weekSentence}</Text>
          <Text className='week-summary-link'>查看 7 天报告</Text>
        </View>
      ) : null}

      {/* 饮水 */}
      <View className='card' id='dash-water'>
        <View className='water-head'>
          <View className='water-title'>
            <IconWater color='#3d7bb8' size={18} />
            <Text>饮水</Text>
          </View>
          <Text className='water-val'>{(waterMl / 1000).toFixed(2)} / {(waterTarget / 1000).toFixed(1)} L</Text>
        </View>
        <View className='macro-track'>
          <View className='macro-fill' style={{ width: `${waterPct}%`, background: '#3d7bb8' }} />
        </View>
        <View className='chip-row'>
          <Button className='chip water-chip' onClick={() => void handleWater(250)}>+250 ml</Button>
          <Button className='chip water-chip' onClick={() => void handleWater(500)}>+500 ml</Button>
          {(water.length > 0 || pendingWaterMl(outbox, logDate) > 0) ? (
            <Button className='btn-text' onClick={() => void handleWaterUndo()}>撤销一杯</Button>
          ) : null}
        </View>
      </View>

      {/* 运动 */}
      <View className='card'>
        <View className='water-head'>
          <View className='water-title'>
            <IconRun color='#3f9463' size={18} />
            <Text>运动</Text>
          </View>
          {exercise.length > 0 ? (
            <Text className='water-val'>消耗 {Math.round(burnKcal)} kcal</Text>
          ) : null}
        </View>

        {/* 健康数据源步数条（对齐主端 Dashboard:870-890）：
            微信运动真同步待类目资质，当前 no_plugin 返回 0 步，不打扰用户。 */}
        <View className='ex-step-row'>
          <View className='ex-step-head'>
            <Text className='ex-step-label'>步数</Text>
            <Text className='water-val'>{fmtNum(healthSteps, 0)} / {fmtNum(stepGoal, 0)}</Text>
          </View>
          <View className='macro-track'>
            <View
              className='macro-fill'
              style={{ width: `${Math.min(100, Math.round((healthSteps / stepGoal) * 100))}%`, background: '#3f9463' }}
            />
          </View>
          {healthSyncHint ? <Text className='ex-step-hint'>{healthSyncHint}</Text> : null}
        </View>

        {shownExercise.length > 0 ? (
          <View className='ex-list'>
            {shownExercise.map((x) => (
              <View key={x.pendingKey ?? x.id} className='ex-row'>
                <Text className='ex-name'>{x.name} {x.minutes} 分钟{x.pendingKey ? ` · ${OUTBOX_PENDING_LABEL}` : ''}</Text>
                <Text className='ex-kcal'>{Math.round(Number(x.calories))} kcal</Text>
                <Button className='entry-del' onClick={() => void handleDelExercise(x.id, x.pendingKey)}>×</Button>
              </View>
            ))}
          </View>
        ) : null}

        <View className='chips'>
          {EXERCISES.map((e) => (
            <Button key={e.name} className={`chip ${exName === e.name ? 'active' : ''}`} onClick={() => setExName(e.name)}>{e.name}</Button>
          ))}
        </View>
        <View className='ex-input-row'>
          <View className='stepper'>
            <Input type='number' value={exMinutes} onInput={(e) => setExMinutes(e.detail.value)} />
            <Text className='unit'>分钟</Text>
            <Text className='ex-est'>≈ {exPreview} kcal</Text>
          </View>
          <Button className='btn btn-ghost' onClick={() => void handleAddExercise()}>
            <IconPlus color='#2a2723' />
            记录
          </Button>
        </View>
      </View>

      {dietRun ? (
        <TodayPlanCard
          run={dietRun}
          foods={dietFoods.length > 0 ? dietFoods : undefined}
          logDate={logDate}
          entries={entries}
          onLogged={() => void load()}
          budgetKcal={profile?.daily_calorie_target}
        />
      ) : null}

      {/* 餐次 */}
      <View className='section-title'>
        <Text>{isToday ? '今日餐次' : '这一天'}</Text>
        <Text className='hint'>{entries.length} 条记录</Text>
      </View>
      {trashNote ? <Text className='meal-empty'>{trashNote}</Text> : null}
      <Text className='meal-trash-link' onClick={() => void toggleTrash()}>回收站</Text>
      {trashOpen && trashItems === null ? <Text className='meal-empty'>这一版还不能恢复，删除仍是永久的。</Text> : null}
      {trashOpen && trashItems && trashItems.length === 0 ? <Text className='meal-empty'>回收站是空的。删掉的记录会在这里保留 7 天。</Text> : null}
      {trashOpen && trashItems && trashItems.length > 0 ? (
        <View className='meal-block'>
          {trashItems.map((e) => (
            <View className='entry' key={e.id ?? `${e.food_name}-${e.log_date}`}>
              <View className='entry-main'>
                <Text className='entry-name'>{e.food_name}</Text>
                <Text className='entry-meta'>{e.log_date} · {MEAL_LABELS[e.meal_type] ?? e.meal_type}</Text>
              </View>
              <Button className='btn-text' onClick={() => void handleRestore(e.id)}>恢复</Button>
            </View>
          ))}
        </View>
      ) : null}

      {loading ? (
        <View className='skeleton' />
      ) : (
        MEAL_ORDER.map((m) => {
          const list = byMeal[m]
          const kcal = Math.round(list.reduce((s, e) => s + (Number(e.calories) || 0), 0))
          return (
            <View className='meal-block' key={m}>
              <View className='meal-head'>
                <View className='left'>
                  <View className='meal-dot' />
                  <Text className='meal-name'>{MEAL_LABELS[m]}</Text>
                </View>
                <View className='meal-right'>
                  <Text className='meal-kcal'>{list.length ? `${kcal} kcal` : ''}</Text>
                  {sameAsYesterdayRows(yesterdayEntries, m, logDate).length > 0 ? (
                    <Button className='meal-same' disabled={copyingMeal === m} onClick={() => void copyYesterday(m)}>
                      {copyingMeal === m ? '记入中' : SAME_AS_YESTERDAY}
                    </Button>
                  ) : null}
                  <Button className='meal-add' onClick={() => openLogSheet(m)}>+</Button>
                </View>
              </View>
              {list.length === 0 ? (
                <Text className='meal-empty'>还没有记录</Text>
              ) : (
                list.map((e) => (
                  <View className='entry' key={e.pendingKey ?? e.id ?? `${e.food_name}-${e.created_at}`}>
                    <View className='entry-main'>
                      <View className='entry-name'>
                        <Text className='entry-name-text'>{e.food_name}</Text>
                        {e.pendingKey ? <Text className='meal-source'>{OUTBOX_PENDING_LABEL}</Text> : null}
                        {mealSourceLabel(e.source) ? (
                          <Text className='meal-source' onClick={() => setSourceNoteId(sourceNoteId === e.id ? null : (e.id ?? null))}>
                            {mealSourceLabel(e.source)}
                          </Text>
                        ) : null}
                      </View>
                      {sourceNoteId === e.id && mealSourceNote(e.source) ? (
                        <Text className='meal-source-note'>{mealSourceNote(e.source)}</Text>
                      ) : null}
                      <Text className='entry-meta'>{e.quantity_text || ''}{e.ai_note ? ` · ${e.ai_note}` : ''}</Text>
                      {editingId === e.id && editDraft && editSource ? (
                        <MealEditForm
                          draft={editDraft}
                          source={editSource}
                          saving={savingEdit}
                          onChange={setEditDraft}
                          onSave={() => void saveEdit()}
                          onCancel={() => { setEditingId(null); setEditDraft(null) }}
                        />
                      ) : e.pendingKey ? null : (
                        <Button className='btn-text edit-link' onClick={() => startEdit(e)}>改正</Button>
                      )}
                    </View>
                    <Text className='entry-kcal'>{Math.round(Number(e.calories))}</Text>
                    <Button
                      className={`entry-del ${pendingDeleteId === e.id ? 'confirming' : ''}`}
                      onClick={() => {
                        if (e.pendingKey) {
                          void removeOutbox(e.pendingKey).then(setOutbox)
                          return
                        }
                        void handleDelete(e.id)
                      }}
                    >
                      {pendingDeleteId === e.id ? '删除?' : '×'}
                    </Button>
                  </View>
                ))
              )}
            </View>
          )
        })
      )}

      {/* 给你的建议（引导时 AI 生成 → 《标识办法》第四条（一）加显式标识，P0-A） */}
      {planAdvice.length > 0 && (
        <View>
          <View className='section-title'>
            <View className='section-title-left'>
              <Text>给你的建议</Text>
              <AiLabel />
            </View>
          </View>
          <View className='card'>
            {planAdvice.map((a, i) => (
              <View key={i} className='plan-row'>
                <Text className='plan-idx'>{i + 1}</Text>
                <Text className='plan-text'>{a}</Text>
              </View>
            ))}
            <AiLabel inline text='建议可能存在误差，不构成医疗或营养建议。' />
          </View>
        </View>
      )}

      {/* 问问小蜜（AI 教练入口，对齐主工程 Dashboard coach-entry） */}
      <Button className='coach-entry' onClick={goCoach}>饮食上有拿不准的？问问小蜜 →</Button>
      <Text className='coach-entry-note'>{AI_SERVICE_NOTICE}</Text>

      {!isPro(homeEntitlement) && photoLeft != null && (
        <Text className='helper'>{freePhotoQuotaLine(photoLeft)}</Text>
      )}

      {!isPro(homeEntitlement) && honeyBalance != null && honeyBalance >= HONEY_PRICE.pro1Day && !honeyPromptSeen && (
        <View
          className='invite-strip'
          onClick={() => {
            Taro.setStorageSync('dbee.honey100.seen', '1')
            setHoneyPromptSeen(true)
            goInvite()
          }}
        >
          <Text className='is-ico'>🍯</Text>
          <View className='is-text'>
            <Text>{`积分已满 ${HONEY_PRICE.pro1Day} 分，可以换 1 天不限次拍照`}</Text>
            <Text className='is-small'>在蜜糖积分里兑换，今天用完后再看月卡和年卡</Text>
          </View>
          <Text className='arrow'>›</Text>
        </View>
      )}

      {isPro(homeEntitlement) && !isLifetime(homeEntitlement) && (() => {
        const daysLeft = proDaysLeft(homeEntitlement?.pro_until)
        if (daysLeft == null || daysLeft > 7) return null
        return (
          <View className='invite-strip' onClick={() => openPaywall('renew')}>
            <Text className='is-ico'>⏳</Text>
            <View className='is-text'>
              <Text>{daysLeft === 0 ? '会员今天到期' : `会员还剩 ${daysLeft} 天到期`}</Text>
              <Text className='is-small'>{memberExpiryNote()}</Text>
            </View>
            <Text className='arrow'>›</Text>
          </View>
        )
      })()}

      {/* 站内轻榜单入口（P2-1，对齐主工程首页直达） */}
      <View className='invite-strip leaderboard-strip' onClick={goLeaderboard}>
        <Text className='is-ico'>🏆</Text>
        <View className='is-text'>
          <Text>自律榜单</Text>
          <Text className='is-small'>看看大家坚持了多久，连续打卡满 3 天即可上榜</Text>
        </View>
        <Text className='arrow'>›</Text>
      </View>

      {/* 邀请好友入口（拉新主入口，对齐主工程首页直达） */}
      <View className='invite-strip' onClick={goInvite}>
        <Text className='is-ico'>🍯</Text>
        <View className='is-text'>
          <Text>邀请好友一起自律</Text>
          <Text className='is-small'>你得蜜糖，好友得 7 天 Pro</Text>
        </View>
        <Text className='arrow'>›</Text>
      </View>

      <View className='bottom-space' />

      {mealConsentOpen ? (
        <AiConsent
          kind='advice'
          onAgree={async () => {
            await grantAiConsent(profile)
            setMealConsentOpen(false)
            void explainThisMeal()
          }}
          onDecline={() => setMealConsentOpen(false)}
        />
      ) : null}
      {/* 统一「记一餐」弹层：单一 bottom sheet，对齐主工程 LogSheet */}
      {logSheetMeal && (
        <LogSheet
          logDate={logDate}
          initialMeal={logSheetMeal}
          initialMode={dinnerSeed ? 'free' : 'photo'}
          seed={dinnerSeed ?? undefined}
          seedSource={dinnerSeed ? 'manual' : 'photo'}
          onClose={() => { setLogSheetMeal(null); setDinnerSeed(null); void load() }}
          onSaved={() => { setLogSheetMeal(null); setDinnerSeed(null); void load() }}
        />
      )}

      {introPlan && profile ? (
        <HealthPlanSheet profile={profile} mode='intro' onClose={() => setIntroPlan(false)} />
      ) : null}

      <LegalLinks footer />

      {/* 主操作「记一餐」吸底悬浮：打开统一录入弹层 */}
      <Button className='btn fab-meal' onClick={() => openLogSheet()}>
        <IconPlus color='#4a3208' />
        <Text>记一餐</Text>
      </Button>

      <AppTabBar active='today' />
    </View>
  )
}
