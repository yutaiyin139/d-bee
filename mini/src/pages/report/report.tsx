/**
 * 健康洞察页（对齐主工程 src/pages/ReportScreen.tsx 一期重构）。
 *
 * 差异点（小程序端能力诚实降级）：
 *  - 图表：主工程用内联 SVG，小程序端经 Charts.tsx 序列化为 data URI 的 Image
 *  - 日历热力：用 View 网格实现（无需 SVG）
 *  - 会员门控：Pro / 终身（兑换码或积分兑换获得）可看 30 天，免费 7 天（对齐主工程 pro 门控）
 *
 * 一期改动（与主端同构）：
 *  - 标题「饮食报告」→「健康洞察」；六张卡：BMI / 体重 / 摄入 / 饮水 / 运动时长 / 营养素
 *  - 按卡独立判空：没记饮食不再短路整页；某一路接口失败只该卡显示重试
 *  - 顶部统计归入摄入卡头，进度预测并入体重卡
 *  - 点 ⤢ 进入同页聚焦视图（放大图 + 每日明细表），不加路由
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { View, Text, Button, Input } from '@tarojs/components'
import Taro, { useDidShow } from '@tarojs/taro'
import { BarChart, LineChart, RatioBar, BmiBand, C_HONEY, C_BLUE, C_GREEN } from '../../components/Charts'
import { ReportMetricCard } from '../../components/ReportMetricCard'
import { IconLock, IconWeight } from '../../components/Icons'
import { generateReportInsight, LlmFeatureError } from '../../lib/ai'
import { AiLabel, AI_SERVICE_NOTICE } from '../../components/AiLabel'
import { AiConsent } from '../../components/AiConsent'
import { grantAiConsent, hasAiConsent } from '../../lib/aiConsent'
import {
  getProfile, listLoggedMeals, listReportMeals, listWeightLogs, listWeightLogsBetween, listWaterBetween, listExerciseBetween, getEntitlement, saveProfile,
  type MealEntry, type MealSlim, type Profile, type ReportMealRow, type WeightLog, type WaterLog, type ExerciseLog,
} from '../../lib/api'
import { saveWeightOrKeep } from '../../lib/outboxQueue'
import { ACTIVITY_FACTORS, calcTarget, shiftDate, todayKey, monthGrid, waterTargetMl } from '../../lib/nutrition'
import { currentDataVersion, useDataVersion } from '../../state/dataVersion'
import {
  computeReport, forecastGoal, kcalByDate, monthCompareFromMeals, weightTrendTone, rangeDays, waterByDate, exerciseByDate,
  dayTone, type DayTone, type Forecast, type MonthCompare, type ReportData,
} from '../../lib/report'
import { WEIGHT_LIMIT, checkNumber, clampNumeric, rangeText, sanitizeNumeric } from '../../lib/validate'
import { FREE_REPORT_DAYS, PRO_REPORT_DAYS, isPro, INSIGHT_PAYWALL_REASON, REPORT_PAYWALL_NO_EXPORT, buildMonthPoster, calcBmiCore, HEALTH_RECORD_DISCLAIMER, dayOverCalorieTarget, dayWithinCalorieTarget, scaleMacroTargets, suggestWeekCalories, WEEK_KCAL_APPLY, WEEK_KCAL_NEED_PROFILE, WEEK_KCAL_PAYWALL_REASON, WEEK_KCAL_RESTORED, WEEK_KCAL_RESTORE, WEEK_KCAL_SAVED, WEEK_KCAL_UNAVAILABLE } from '@dbee/shared'
import { shareMonthPoster } from '../../lib/monthPosterImage'
import { openPaywall } from '../../lib/upsell'
import { errText } from '../../lib/errmsg'
import { AppTabBar } from '../../components/AppTabBar'
import './report.scss'

const RANGES = [
  { days: 7, label: '近 7 天' },
  { days: 30, label: '近 30 天' },
]

const STREAK_WINDOW_DAYS = 185
const FOCUS_CHART_HEIGHT = 220

const WEEKS = ['一', '二', '三', '四', '五', '六', '日']

type FocusMetric = 'weight' | 'intake' | 'water' | 'exercise'

type MiniReportCache = {
  today: string
  version: number
  meals: ReportMealRow[]
  mealSpan: number
  weights: WeightLog[]
  water: WaterLog[]
  exercise: ExerciseLog[]
  logged: MealSlim[] | null
  latest: number | null
}

/** 与主工程 reportCache 同一条规则：同一天且版本号没变才复用，写库 bump 之后必须重拉。 */
let reportCache: MiniReportCache | null = null

function rememberReport(patch: Partial<MiniReportCache> & { today: string }) {
  const same = reportCache?.today === patch.today
  const prev = same ? reportCache : null
  reportCache = {
    today: patch.today,
    version: currentDataVersion(),
    meals: patch.meals ?? prev?.meals ?? [],
    mealSpan: patch.mealSpan ?? prev?.mealSpan ?? 0,
    weights: patch.weights ?? prev?.weights ?? [],
    water: patch.water ?? prev?.water ?? [],
    exercise: patch.exercise ?? prev?.exercise ?? [],
    logged: patch.logged !== undefined ? patch.logged : prev?.logged ?? null,
    latest: patch.latest !== undefined ? patch.latest : prev?.latest ?? null,
  }
}

const TONE_BG: Record<DayTone, string> = {
  empty: '#f4efe4',
  under: '#fbe6c2',
  on: '#f2a93b',
  over: '#d05c4e',
}

function shortDate(key: string) {
  const [, m, d] = key.split('-').map(Number)
  return `${m}/${d}`
}

function fmtForecastDate(key: string) {
  const [y, m, d] = key.split('-').map(Number)
  return `${y} 年 ${m} 月 ${d} 日`
}

/** 进度预测并入体重卡：只出一段文案，不再单独占一张卡 */
function forecastText(forecast: Forecast, targetWeight: number | null): string {
  if (forecast.state === 'insufficient') return '体重记录还太少（至少 3 次、跨 5 天），暂时算不出趋势。每天称一称，记录越多预测越准。'
  if (forecast.state === 'wrong_direction') {
    return `按目前的体重趋势，方向和目标相反（每周约 ${forecast.slopePerWeek! > 0 ? '+' : ''}${forecast.slopePerWeek} kg）。先回到热量缺口，再来看预测。`
  }
  if (forecast.state === 'reached') return '已经到达目标体重附近，接下来把保持当成新目标就好。'
  return `按当前节奏（每周 ${forecast.slopePerWeek! > 0 ? '+' : ''}${forecast.slopePerWeek} kg），预计 ${forecast.weeks} 周、约在 ${fmtForecastDate(
    forecast.date!,
  )} 达到目标体重 ${targetWeight} kg。基于现有记录的线性推算，体重波动很正常，仅供参考，不是承诺。`
}

function activityOf(value: string | null | undefined): keyof typeof ACTIVITY_FACTORS | null {
  if (value && Object.prototype.hasOwnProperty.call(ACTIVITY_FACTORS, value)) {
    return value as keyof typeof ACTIVITY_FACTORS
  }
  return null
}

function formulaTarget(profile: Profile) {
  const activity = activityOf(profile.activity_level)
  if (!profile.gender || !profile.age || !profile.height_cm || !profile.current_weight_kg || !profile.goal || !activity) return null
  return calcTarget({
    gender: profile.gender,
    age: profile.age,
    heightCm: profile.height_cm,
    weightKg: profile.current_weight_kg,
    activity,
    goal: profile.goal,
    weeklyRateKg: profile.weekly_rate_kg ?? 0,
  })
}

export default function ReportPage() {
  const [profile, setProfile] = useState<Profile | null>(null)
  const [days, setDays] = useState(7)
  const [recentMeals, setRecentMeals] = useState<ReportMealRow[]>([])
  const [loggedMeals, setLoggedMeals] = useState<MealSlim[]>([])
  const [weights, setWeights] = useState<WeightLog[]>([])
  const [latestWeight, setLatestWeight] = useState<number | null>(null)
  const [waterLogs, setWaterLogs] = useState<WaterLog[]>([])
  const [exerciseLogs, setExerciseLogs] = useState<ExerciseLog[]>([])
  const [loadedSpan, setLoadedSpan] = useState(0)
  const [loading, setLoading] = useState(true)
  const [rangeLoading, setRangeLoading] = useState(false)
  const [error, setError] = useState('')
  const [mealError, setMealError] = useState('')
  const [weightError, setWeightError] = useState('')
  const [waterError, setWaterError] = useState('')
  const [exerciseError, setExerciseError] = useState('')
  const [focusMetric, setFocusMetric] = useState<FocusMetric | null>(null)

  const [insight, setInsight] = useState<{ summary: string; points: string[] } | null>(null)
  const [insightBusy, setInsightBusy] = useState(false)
  const [aiConsentOpen, setAiConsentOpen] = useState(false)
  const [insightError, setInsightError] = useState('')

  const [weightDraft, setWeightDraft] = useState('')
  const [savingWeight, setSavingWeight] = useState(false)
  const [posterMsg, setPosterMsg] = useState('')
  const [posterBusy, setPosterBusy] = useState(false)

  const [calCursor, setCalCursor] = useState(() => {
    const n = new Date()
    return { y: n.getFullYear(), m: n.getMonth() }
  })

  const today = todayKey()
  const [weekMeals, setWeekMeals] = useState<{ date: string; calories: number }[]>([])
  const [weekWeights, setWeekWeights] = useState<{ date: string; kg: number }[]>([])
  const [weekReady, setWeekReady] = useState(false)
  const [weekBusy, setWeekBusy] = useState(false)
  const [weekMsg, setWeekMsg] = useState('')

  async function applyWeek(calories: number) {
    if (!profile) return
    setWeekBusy(true)
    setWeekMsg('')
    try {
      const next = scaleMacroTargets(
        profile.daily_calorie_target ?? calories,
        profile.protein_target_g ?? 0,
        profile.carb_target_g ?? 0,
        profile.fat_target_g ?? 0,
        calories,
      )
      const saved = await saveProfile({
        daily_calorie_target: next.calories,
        protein_target_g: next.protein_g,
        carb_target_g: next.carb_g,
        fat_target_g: next.fat_g,
      })
      setProfile(saved)
      setWeekMsg(WEEK_KCAL_SAVED)
    } catch (e) {
      setWeekMsg(errText(e, '没有写入每日目标'))
    } finally {
      setWeekBusy(false)
    }
  }

  async function restoreWeek() {
    if (!profile) return
    const next = formulaTarget(profile)
    if (!next) {
      setWeekMsg(WEEK_KCAL_NEED_PROFILE)
      return
    }
    setWeekBusy(true)
    setWeekMsg('')
    try {
      const saved = await saveProfile({
        daily_calorie_target: next.calories,
        protein_target_g: next.protein_g,
        carb_target_g: next.carb_g,
        fat_target_g: next.fat_g,
      })
      setProfile(saved)
      setWeekMsg(WEEK_KCAL_RESTORED)
    } catch (e) {
      setWeekMsg(errText(e, '没有恢复公式目标'))
    } finally {
      setWeekBusy(false)
    }
  }

  // 会员状态：Pro / 终身可看 30 天报告（对齐主工程 ReportScreen 的 pro 门控）
  const [pro, setPro] = useState(false)
  const refreshEnt = useCallback(async () => {
    try { setPro(isPro(await getEntitlement())) } catch { /* ignore */ }
  }, [])
  useEffect(() => { void refreshEnt() }, [refreshEnt])

  const dataVersion = useDataVersion()

  useEffect(() => {
    if (days !== 7 || !pro) {
      setWeekReady(false)
      return
    }
    let alive = true
    const start = shiftDate(today, -13)
    setWeekMsg('')
    void Promise.all([listReportMeals(start, today), listWeightLogsBetween(start, today)])
      .then(([meals, weights]) => {
        if (!alive) return
        setWeekMeals(meals.map((row) => ({ date: row.log_date, calories: Number(row.calories) || 0 })))
        setWeekWeights(weights.map((row) => ({ date: row.log_date, kg: Number(row.weight_kg) || 0 })))
        setWeekReady(true)
      })
      .catch(() => {
        if (!alive) return
        setWeekReady(false)
        setWeekMsg(WEEK_KCAL_UNAVAILABLE)
      })
    return () => { alive = false }
  }, [days, pro, today, dataVersion])

  const weekSuggestion = useMemo(() => {
    if (days !== 7 || !pro || !weekReady || !profile) return null
    return suggestWeekCalories({
      today,
      gender: profile.gender,
      goal: profile.goal,
      weeklyRateKg: profile.weekly_rate_kg,
      currentTarget: profile.daily_calorie_target,
      meals: weekMeals,
      weights: weekWeights,
    })
  }, [days, pro, weekReady, today, profile, weekMeals, weekWeights])

  /**
   * 四路区间数据并行拉取，各路独立结算：
   * 任何一路失败只让对应指标卡显示重试，不会把整页报告短路。
   */
  const loadSeq = useRef(0)
  const loadSpan = useCallback(async (span: number) => {
    const seq = ++loadSeq.current
    const started = currentDataVersion()
    const start = shiftDate(today, -(span - 1))
    const [mealsRes, weightsRes, waterRes, exerciseRes, profileRes] = await Promise.allSettled([
      listReportMeals(start, today),
      listWeightLogsBetween(start, today),
      listWaterBetween(start, today),
      listExerciseBetween(start, today),
      getProfile(),
    ])
    if (seq !== loadSeq.current) return

    const patch: Partial<MiniReportCache> & { today: string } = { today }
    if (mealsRes.status === 'fulfilled') {
      setRecentMeals(mealsRes.value)
      setLoadedSpan(span)
      setMealError('')
      patch.meals = mealsRes.value
      patch.mealSpan = span
    } else {
      setMealError('读取饮食记录失败')
    }

    if (weightsRes.status === 'fulfilled') {
      setWeights(weightsRes.value)
      setWeightError('')
      patch.weights = weightsRes.value
    } else {
      setWeightError('读取体重记录失败')
    }

    if (waterRes.status === 'fulfilled') {
      setWaterLogs(waterRes.value)
      setWaterError('')
      patch.water = waterRes.value
    } else {
      setWaterError('读取饮水记录失败')
    }

    if (exerciseRes.status === 'fulfilled') {
      setExerciseLogs(exerciseRes.value)
      setExerciseError('')
      patch.exercise = exerciseRes.value
    } else {
      setExerciseError('读取运动记录失败')
    }

    if (profileRes.status === 'fulfilled' && profileRes.value) setProfile(profileRes.value)
    if (
      currentDataVersion() === started &&
      (patch.meals || patch.weights || patch.water || patch.exercise)
    ) rememberReport(patch)
  }, [today])

  const load = useCallback(async () => {
    const version = currentDataVersion()
    const cached = reportCache && reportCache.today === today && reportCache.version === version ? reportCache : null
    if (cached) {
      setRecentMeals(cached.meals)
      setLoadedSpan(cached.mealSpan)
      setWeights(cached.weights)
      setWaterLogs(cached.water)
      setExerciseLogs(cached.exercise)
      if (cached.logged) setLoggedMeals(cached.logged)
      setLatestWeight(cached.latest)
      setLoading(false)
      setError('')
      setMealError('')
      setWeightError('')
      setWaterError('')
      setExerciseError('')
      return
    }
    setLoading(true)
    setError('')
    setMealError('')
    setWeightError('')
    setWaterError('')
    setExerciseError('')
    try {
      await loadSpan(FREE_REPORT_DAYS)
    } catch (e) {
      setError(e instanceof Error ? e.message : '加载报告失败')
    } finally {
      setLoading(false)
    }
    const seq = loadSeq.current
    const started = currentDataVersion()
    void listLoggedMeals(shiftDate(today, -STREAK_WINDOW_DAYS), today)
      .then((rows) => {
        if (seq !== loadSeq.current) return
        setLoggedMeals(rows)
        if (currentDataVersion() === started) rememberReport({ today, logged: rows })
      })
      .catch(() => { /* 日历失败时，近 7 天的数字仍然留下 */ })
    void listWeightLogs(1)
      .then((rows) => {
        if (seq !== loadSeq.current) return
        const kg = rows[0] ? Number(rows[0].weight_kg) : NaN
        const latest = Number.isFinite(kg) ? kg : null
        setLatestWeight(latest)
        if (currentDataVersion() === started) rememberReport({ today, latest })
      })
      .catch(() => {})
  }, [loadSpan, today])

  const loadRef = useRef(load)
  loadRef.current = load

  useEffect(() => {
    void loadRef.current()
  }, [dataVersion, today])

  // 切走再回来时页面实例还在，effect 不会重跑。每次显示都按版本号决定复用还是重拉。
  useDidShow(() => {
    void refreshEnt()
    void loadRef.current()
  })

  useEffect(() => {
    setInsight(null)
    setInsightError('')
    setFocusMetric(null)
  }, [days])

  const report: ReportData = useMemo(
    () => computeReport(recentMeals, weights, profile, days),
    [recentMeals, weights, profile, days],
  )

  // 所有指标卡共享同一条连续日期轴，无数据日保留空位
  const dates = useMemo(() => rangeDays(days), [days])
  const waterMap = useMemo(() => waterByDate(waterLogs, dates), [waterLogs, dates])
  const exerciseMap = useMemo(() => exerciseByDate(exerciseLogs, dates), [exerciseLogs, dates])

  const kcalMap = useMemo(() => kcalByDate(loggedMeals as unknown as MealEntry[]), [loggedMeals])
  const monthCmp: MonthCompare = useMemo(
    () => monthCompareFromMeals(loggedMeals as unknown as MealEntry[], today),
    [loggedMeals, today],
  )

  const tone = weightTrendTone(report.weightChange, profile?.goal ?? 'keep')
  const todayWeight = weights.find((w) => w.log_date === today)?.weight_kg

  async function handleMonthPoster() {
    setPosterBusy(true)
    setPosterMsg('')
    try {
      const [meals, monthWeights] = await Promise.all([
        listLoggedMeals(shiftDate(today, -STREAK_WINDOW_DAYS), today),
        listWeightLogsBetween(shiftDate(today, -(PRO_REPORT_DAYS - 1)), today),
      ])
      const poster = buildMonthPoster({
        today,
        targetKcal: report.targetKcal,
        meals,
        weights: monthWeights,
      })
      setPosterMsg(await shareMonthPoster(poster))
    } catch (e) {
      setPosterMsg(e instanceof Error ? e.message : '生成月报失败')
    } finally {
      setPosterBusy(false)
    }
  }

  const bars = useMemo(
    () =>
      report.daily.map((d) => ({
        label: shortDate(d.date),
        value: Math.round(d.kcal),
        tone: d.kcal > report.targetKcal * 1.1 ? ('over' as const) : ('normal' as const),
        logged: d.count > 0,
      })),
    [report.daily, report.targetKcal],
  )

  const currentWeight = latestWeight ?? profile?.current_weight_kg ?? null
  const waterTarget = waterTargetMl(currentWeight)
  const waterBars = useMemo(
    () =>
      dates.map((d) => {
        const day = waterMap.get(d)!
        return { label: shortDate(d), value: day.ml, logged: day.entries > 0 }
      }),
    [dates, waterMap],
  )
  const exerciseBars = useMemo(
    () =>
      dates.map((d) => {
        const day = exerciseMap.get(d)!
        return { label: shortDate(d), value: day.minutes, logged: day.count > 0 }
      }),
    [dates, exerciseMap],
  )

  const waterLoggedDays = waterBars.filter((b) => b.logged)
  const exerciseLoggedDays = exerciseBars.filter((b) => b.logged)
  const waterAvg = Math.round(waterLoggedDays.reduce((s, b) => s + b.value, 0) / Math.max(waterLoggedDays.length, 1))
  const waterOnTarget = waterLoggedDays.filter((b) => b.value >= waterTarget).length
  const exerciseMinutes = Math.round(exerciseLoggedDays.reduce((s, b) => s + b.value, 0))

  const weightPoints = useMemo(
    () => report.weightSeries.map((w) => ({ label: shortDate(w.date), value: w.weight })),
    [report.weightSeries],
  )

  const forecast = useMemo(
    () => forecastGoal(report.weightSeries, profile?.goal ?? 'keep', profile?.target_weight_kg ?? null),
    [report.weightSeries, profile?.goal, profile?.target_weight_kg],
  )

  // 当前体重取全部称重里的最新一条。曲线仍只用所选天数。没有称重时用档案。
  const bmiWeight = currentWeight
  const bmi = calcBmiCore(profile?.height_cm ?? null, bmiWeight)

  // 全部时间窗指标都为空时才给一张总引导卡；其余情况各卡独立判空
  const allEmpty =
    report.loggedDays === 0 &&
    weightPoints.length === 0 &&
    waterLoggedDays.length === 0 &&
    exerciseLoggedDays.length === 0

  const calCells = useMemo(() => monthGrid(calCursor.y, calCursor.m), [calCursor])

  /** 聚焦明细：数据全部来自已拉取的区间结果，零新增请求 */
  const detail = useMemo<Record<FocusMetric, { title: string; columns: string[]; rows: string[][] }>>(
    () => ({
      intake: {
        title: `卡路里摄入 · 近 ${days} 天`,
        columns: ['日期', '摄入', '餐数', '状态'],
        rows: report.daily.map((d) => [
          shortDate(d.date),
          d.count > 0 ? `${Math.round(d.kcal)} kcal` : '—',
          d.count > 0 ? `${d.count} 餐` : '—',
          d.count === 0 ? '未记录' : dayOverCalorieTarget(d.kcal, report.targetKcal) ? '超出预算' : dayWithinCalorieTarget(d.kcal, report.targetKcal) ? '接近预算' : '低于预算',
        ]),
      },
      water: {
        title: `饮水量 · 近 ${days} 天`,
        columns: ['日期', '饮水', '杯数', '状态'],
        rows: dates.map((d) => {
          const day = waterMap.get(d)!
          return [
            shortDate(d),
            day.entries > 0 ? `${day.ml} ml` : '—',
            day.entries > 0 ? `${day.entries} 次` : '—',
            day.entries === 0 ? '未记录' : day.ml >= waterTarget ? '达标' : '未达目标',
          ]
        }),
      },
      exercise: {
        title: `运动时长 · 近 ${days} 天`,
        columns: ['日期', '时长', '次数'],
        rows: dates.map((d) => {
          const day = exerciseMap.get(d)!
          return [shortDate(d), day.count > 0 ? `${day.minutes} 分钟` : '—', day.count > 0 ? `${day.count} 次` : '—']
        }),
      },
      weight: {
        title: `体重 · 近 ${days} 天`,
        columns: ['日期', '体重'],
        rows: report.weightSeries.map((w) => [shortDate(w.date), `${w.weight} kg`]),
      },
    }),
    [days, report.daily, report.targetKcal, report.weightSeries, dates, waterMap, exerciseMap, waterTarget],
  )

  function pickRange(next: number) {
    if (!pro && next > FREE_REPORT_DAYS) {
      // 对齐主端 ReportScreen.tsx：免费档点 30 天要拉起付费墙并带出原因
      void openPaywall(REPORT_PAYWALL_NO_EXPORT)
      return
    }
    if (next === days || rangeLoading) return
    if (next <= loadedSpan) {
      setDays(next)
      return
    }
    setRangeLoading(true)
    void loadSpan(next)
      .then(() => setDays(next))
      .catch((e) => setError(e instanceof Error ? e.message : '加载报告失败'))
      .finally(() => setRangeLoading(false))
  }

  async function handleSaveWeight() {
    const chk = checkNumber(weightDraft, WEIGHT_LIMIT)
    if (!chk.ok || chk.value == null) {
      setError(chk.error || `请输入 ${rangeText(WEIGHT_LIMIT)} 之间的体重`)
      return
    }
    const v = chk.value
    setSavingWeight(true)
    setError('')
    try {
      const kept = await saveWeightOrKeep(today, v)
      if (kept === 'kept') {
        setError('已留在这台设备上，联网后自动上传。')
        return
      }
      const saved = await getProfile()
      setLatestWeight(v)
      if (saved) setProfile(saved)
      setWeightDraft('')
      setWeights((current) => {
        const rest = current.filter((row) => row.log_date !== today)
        return [...rest, { log_date: today, weight_kg: v }].sort((a, b) => a.log_date.localeCompare(b.log_date))
      })
    } catch (e) {
      setError(e instanceof Error ? e.message : '保存体重失败')
    } finally {
      setSavingWeight(false)
    }
  }

  async function handleInsight() {
    // 长文本 AI 复盘（本期解读）为会员专属（对齐主工程 ReportScreen 的 pro 门控）
    if (!pro) {
      void openPaywall(INSIGHT_PAYWALL_REASON)
      return
    }
    if (!hasAiConsent(profile)) {
      setAiConsentOpen(true)
      return
    }
    setInsightBusy(true)
    setInsightError('')
    try {
      const res = await generateReportInsight({
        days: report.days,
        loggedDays: report.loggedDays,
        avgKcal: report.avgKcal,
        targetKcal: report.targetKcal,
        onTargetDays: report.onTargetDays,
        overDays: report.overDays,
        avgProtein: report.avgProtein,
        proteinTarget: report.proteinTarget,
        proteinRatio: report.proteinRatio,
        carbRatio: report.carbRatio,
        fatRatio: report.fatRatio,
        mealSplit: report.mealSplit,
        topFoods: report.topFoods,
        weightChange: report.weightChange,
        goal: profile?.goal ?? 'keep',
      })
      setInsight(res)
    } catch (e) {
      if (e instanceof LlmFeatureError && e.code === 'pro_required') void openPaywall(INSIGHT_PAYWALL_REASON)
      else if (e instanceof LlmFeatureError && e.code === 'gate_unavailable') setInsightError('AI 服务暂不可用，请稍后重试')
      else setInsightError(e instanceof Error ? e.message : '生成解读失败，请重试')
    } finally {
      setInsightBusy(false)
    }
  }

  function shiftCalMonth(delta: number) {
    setCalCursor((c) => {
      const d = new Date(c.y, c.m + delta, 1)
      return { y: d.getFullYear(), m: d.getMonth() }
    })
  }

  function retryLoad() {
    void loadSpan(loadedSpan || FREE_REPORT_DAYS).catch(() => {})
  }

  // 聚焦视图：同页切换，不加路由；其他卡不渲染
  if (focusMetric) {
    const d = detail[focusMetric]
    return (
      <View className='page report'>
        <View className='focus-head'>
          <Button className='btn-text focus-back' onClick={() => setFocusMetric(null)}>‹ 返回</Button>
          <Text className='focus-title'>{d.title}</Text>
        </View>
        <View className='card'>
          {focusMetric === 'intake' && (
            <BarChart
              bars={bars}
              target={report.targetKcal}
              height={FOCUS_CHART_HEIGHT}
              targetLabel='预算'
              unit='kcal'
              emptyText='这段时间还没有饮食记录'
            />
          )}
          {focusMetric === 'water' && (
            <BarChart
              bars={waterBars}
              target={waterTarget}
              height={FOCUS_CHART_HEIGHT}
              color={C_BLUE}
              targetLabel='目标'
              unit='ml'
              emptyText='这段时间还没记饮水'
            />
          )}
          {focusMetric === 'exercise' && (
            <BarChart
              bars={exerciseBars}
              height={FOCUS_CHART_HEIGHT}
              color={C_GREEN}
              unit='分钟'
              emptyText='这段时间还没有运动记录'
            />
          )}
          {focusMetric === 'weight' && (
            <LineChart
              points={weightPoints}
              target={profile?.target_weight_kg ?? null}
              targetLabel='目标'
              unit='kg'
              height={FOCUS_CHART_HEIGHT}
              emptyText='这段时间还没记录体重'
            />
          )}
        </View>
        <View className='section-title'><Text>每日明细</Text></View>
        <View className='card detail-card'>
          <View className='detail-table'>
            <View className='detail-row detail-head'>
              {d.columns.map((c) => <Text key={c} className='detail-cell detail-th'>{c}</Text>)}
            </View>
            {d.rows.map((row, i) => (
              <View className='detail-row' key={i}>
                {row.map((cell, j) => <Text key={j} className='detail-cell'>{cell}</Text>)}
              </View>
            ))}
          </View>
        </View>
        <View className='bottom-space' />
        <AppTabBar active='report' />
      </View>
    )
  }

  return (
    <View className='page report'>
      <View className='hero'>
        <Text className='hero-title'>健康洞察</Text>
        <Text className='hero-sub'>
          {shortDate(report.rangeStart)} – {shortDate(report.rangeEnd)} · 共 {report.loggedDays} 天有饮食记录
        </Text>
      </View>

      {/* 区间切换 */}
      <View className='segment'>
        {RANGES.map((r) => (
          <Button
            key={r.days}
            className={`seg-btn ${days === r.days ? 'active' : ''}`}
            onClick={() => pickRange(r.days)}
          >
            {rangeLoading && r.days !== days ? '打开中…' : r.label}
            {/* 对齐主端：Pro / 终身已解锁，不得再显示锁 */}
            {!pro && r.days > FREE_REPORT_DAYS ? <IconLock color='#a39c90' size={11} /> : null}
          </Button>
        ))}
      </View>

      {days === 7 ? (
        <View className='card week-kcal'>
          {!pro ? (
            <>
              <Text className='wk-line'>{WEEK_KCAL_PAYWALL_REASON}</Text>
              <View className='wk-btn' onClick={() => void openPaywall(WEEK_KCAL_PAYWALL_REASON)}>
                <Text className='wk-btn-text'>查看</Text>
              </View>
            </>
          ) : weekSuggestion?.status === 'ready' ? (
            <>
              <Text className='wk-num'>{weekSuggestion.calories} 千卡</Text>
              <Text className='wk-line'>{weekSuggestion.sentence}</Text>
              <View className='wk-actions'>
                <View className='wk-btn' onClick={() => { if (!weekBusy) void applyWeek(weekSuggestion.calories) }}>
                  <Text className='wk-btn-text'>{WEEK_KCAL_APPLY}</Text>
                </View>
                <View className='wk-ghost' onClick={() => { if (!weekBusy) void restoreWeek() }}>
                  <Text className='wk-ghost-text'>{WEEK_KCAL_RESTORE}</Text>
                </View>
              </View>
              {weekMsg ? <Text className='helper'>{weekMsg}</Text> : null}
            </>
          ) : (
            <Text className='wk-line'>{weekMsg || weekSuggestion?.sentence || '正在看近两周的记录。'}</Text>
          )}
        </View>
      ) : null}

      {error ? <View className='notice err'><Text>{error}</Text></View> : null}

      {loading ? (
        <>
          <View className='skeleton' style={{ height: 180 }} />
          <View className='skeleton' style={{ height: 120 }} />
        </>
      ) : (
        <>
          {allEmpty && (
            <View className='card'>
              <View className='empty-state'>
                <Text>这段时间还没有记录。</Text>
                <Text>去「今日」记一餐、称一次体重或加一杯水，报告就有内容了。</Text>
              </View>
            </View>
          )}

          {/* ① 当前 BMI：当前状态，不进时间窗 */}
          <ReportMetricCard title='当前 BMI' hint={HEALTH_RECORD_DISCLAIMER}>
            {bmi == null ? (
              <View className='chart-empty'><Text>补全身高与体重后，这里会显示 BMI 参考位置</Text></View>
            ) : (
              <>
                <BmiBand bmi={bmi} />
                <Text className='helper'>基于身高 {profile?.height_cm} cm 与最近一次体重 {bmiWeight} kg 计算，仅供参考</Text>
              </>
            )}
          </ReportMetricCard>

          {/* ② 体重：进度预测并入本卡，记录入口贴着数据展示 */}
          <ReportMetricCard
            title='体重'
            summary={report.weightChange !== null ? `${report.weightChange > 0 ? '+' : ''}${report.weightChange} kg` : undefined}
            summaryTone={tone}
            onFocus={() => setFocusMetric('weight')}
            error={weightError}
            onRetry={retryLoad}
            footer={
              <>
                <View className='weight-row'>
                  <View className='weight-input-wrap'>
                    <IconWeight color='#6b655c' size={18} />
                    <Input
                      type='digit'
                      value={weightDraft}
                      onInput={(e) => setWeightDraft(sanitizeNumeric(e.detail.value, { decimals: WEIGHT_LIMIT.decimals }))}
                      onBlur={(e) => setWeightDraft(clampNumeric(e.detail.value, WEIGHT_LIMIT))}
                      className='weight-input'
                      placeholder={todayWeight ? String(todayWeight) : '今日体重'}
                    />
                    <Text className='unit'>kg</Text>
                  </View>
                  <Button className='btn btn-ghost' disabled={savingWeight || !weightDraft} onClick={() => void handleSaveWeight()}>
                    {savingWeight ? '记录中…' : '记录'}
                  </Button>
                </View>
                {profile?.target_weight_kg != null ? (
                  <Text className='helper'>
                    目标体重 {profile.target_weight_kg} kg
                    {bmiWeight != null ? ` · 当前 ${bmiWeight} kg` : ''}
                  </Text>
                ) : null}
                {profile?.goal !== 'keep' && profile?.target_weight_kg != null ? (
                  <Text className={`forecast-line ${forecast.state === 'wrong_direction' ? 'warn' : forecast.state === 'reached' ? 'good' : ''}`}>
                    {forecastText(forecast, profile.target_weight_kg)}
                  </Text>
                ) : null}
              </>
            }
          >
            <LineChart
              points={weightPoints}
              target={profile?.target_weight_kg ?? null}
              targetLabel='目标'
              unit='kg'
              color={C_HONEY}
              emptyText='这段时间还没记录体重，去下方记一次'
            />
          </ReportMetricCard>

          {/* ③ 卡路里摄入：原「每日热量」+ 顶部统计归位 */}
          <ReportMetricCard
            title='卡路里摄入'
            summary={`日均 ${report.avgKcal} kcal · 达标 ${report.onTargetDays} / 超标 ${report.overDays}`}
            hint={`虚线为每日预算 ${report.targetKcal} kcal`}
            onFocus={() => setFocusMetric('intake')}
            error={mealError}
            onRetry={retryLoad}
          >
            <BarChart
              bars={bars}
              target={report.targetKcal}
              targetLabel='预算'
              unit='kcal'
              emptyText='这段时间还没有饮食记录，去「今日」记一餐'
            />
          </ReportMetricCard>

          {/* ④ 饮水量 */}
          <ReportMetricCard
            title='饮水量'
            summary={`日均 ${waterAvg} ml · 达标 ${waterOnTarget} 天`}
            hint={`虚线为每日目标 ${waterTarget} ml`}
            onFocus={() => setFocusMetric('water')}
            error={waterError}
            onRetry={retryLoad}
          >
            <BarChart
              bars={waterBars}
              target={waterTarget}
              targetLabel='目标'
              unit='ml'
              color={C_BLUE}
              emptyText='这段时间还没记饮水，去「今日」加一杯'
            />
          </ReportMetricCard>

          {/* ⑤ 运动时长：不给目标线，也不画消耗（与首页口径冲突） */}
          <ReportMetricCard
            title='运动时长'
            summary={`累计 ${exerciseMinutes} 分钟`}
            onFocus={() => setFocusMetric('exercise')}
            error={exerciseError}
            onRetry={retryLoad}
          >
            <BarChart
              bars={exerciseBars}
              unit='分钟'
              color={C_GREEN}
              emptyText='这段时间还没有运动记录'
            />
          </ReportMetricCard>

          {/* ⑥ 营养素供能比 */}
          <ReportMetricCard title='营养素供能比'>
            <RatioBar
              segments={[
                { label: '蛋白质', value: report.proteinRatio, color: C_HONEY },
                { label: '碳水', value: report.carbRatio, color: C_BLUE },
                { label: '脂肪', value: report.fatRatio, color: C_GREEN },
              ]}
            />
            <Text className='helper'>
              日均 蛋 {report.avgProtein} g（目标 {report.proteinTarget} g）· 碳 {report.avgCarb} g · 脂 {report.avgFat} g
            </Text>
          </ReportMetricCard>

          {/* ⑦ 打卡日历 → 本月 vs 上月 → 月报长图 */}
          <View className='section-title'>
            <Text>打卡日历</Text>
            <Text className='hint'>按当日摄入相对预算着色</Text>
          </View>
          <View className='card'>
            <View className='cal-head'>
              <Button className='cal-nav' onClick={() => shiftCalMonth(-1)}>‹</Button>
              <Text className='cal-title'>{calCursor.y} 年 {calCursor.m + 1} 月</Text>
              <Button className='cal-nav' onClick={() => shiftCalMonth(1)}>›</Button>
            </View>
            <View className='cal-grid'>
              {WEEKS.map((w) => <Text key={w} className='cal-week'>{w}</Text>)}
              {calCells.map((date, i) => {
                if (date === null) return <View key={`e${i}`} className='cal-empty-cell' />
                const kcal = kcalMap.get(date)
                const logged = kcal !== undefined
                const t = dayTone(kcal ?? 0, logged, report.targetKcal)
                const isToday = date === today
                return (
                  <View
                    key={date}
                    className={`cal-day ${isToday ? 'cal-today' : ''}`}
                    style={{ background: TONE_BG[t] }}
                  >
                    <Text className='cal-day-num' style={{ color: t === 'empty' ? '#a39c90' : t === 'over' ? '#fff' : '#2a2723' }}>
                      {Number(date.slice(-2))}
                    </Text>
                  </View>
                )
              })}
            </View>
            <View className='cal-legend'>
              <View className='lg-item'><View className='lg-dot' style={{ background: TONE_BG.on }} /><Text>达标</Text></View>
              <View className='lg-item'><View className='lg-dot' style={{ background: TONE_BG.under }} /><Text>偏少</Text></View>
              <View className='lg-item'><View className='lg-dot' style={{ background: TONE_BG.over }} /><Text>超标</Text></View>
              <View className='lg-item'><View className='lg-dot' style={{ background: TONE_BG.empty }} /><Text>未记录</Text></View>
            </View>
          </View>

          {monthCmp.thisMonthAvg != null && monthCmp.deltaPct != null ? (
            <View className='month-cmp'>
              <Text>
                {monthCmp.deltaPct === 0
                  ? '本月日均摄入与上月持平。'
                  : monthCmp.deltaPct > 0
                    ? `本月日均 ${monthCmp.thisMonthAvg} kcal，比上月多 ${monthCmp.deltaPct}%。`
                    : `本月日均 ${monthCmp.thisMonthAvg} kcal，比上月少 ${Math.abs(monthCmp.deltaPct)}%。`}
              </Text>
            </View>
          ) : null}
          <Button className='btn btn-ghost month-poster' disabled={posterBusy} onClick={() => void handleMonthPoster()}>
            {posterBusy ? '正在生成…' : '生成月报长图'}
          </Button>
          {posterMsg ? <Text className='month-poster-msg'>{posterMsg}</Text> : null}

          {/* ⑧ 常吃的食物 */}
          {report.topFoods.length > 0 ? (
            <>
              <View className='section-title'>
                <Text>常吃的食物</Text>
                <Text className='hint'>Top {report.topFoods.length}</Text>
              </View>
              <View className='card'>
                {report.topFoods.map((f) => (
                  <View className='food-row' key={f.name}>
                    <View className='food-main'>
                      <Text className='food-name'>{f.name}</Text>
                      <Text className='food-sub'>平均单次 {f.kcal} kcal</Text>
                    </View>
                    <Text className='food-count'>{f.count} 次</Text>
                  </View>
                ))}
              </View>
            </>
          ) : null}

          {/* ⑨ 本期解读（《标识办法》第四条（一）：标题徽章 + 底部整行提示，对齐主工程 ReportScreen） */}
          <View className='section-title'>
            <View className='section-title-left'>
              <Text>本期解读</Text>
              <AiLabel />
            </View>
            <Text className='hint'>人工智能生成</Text>
          </View>
          <View className='card'>
            <AiLabel inline text={`${AI_SERVICE_NOTICE}。解读可能存在误差，不构成医疗或营养建议。`} />
            {insight ? (
              <>
                {insight.summary ? <Text className='insight-summary'>{insight.summary}</Text> : null}
                {insight.points.map((p, i) => (
                  <View className='insight-point' key={i}>
                    <Text className='idx'>{i + 1}</Text>
                    <Text className='point-text'>{p}</Text>
                  </View>
                ))}
                <Button className='btn-text' onClick={() => void handleInsight()} disabled={insightBusy}>
                  {insightBusy ? '重新生成中…' : '重新生成'}
                </Button>
              </>
            ) : (
              <>
                <Text className='helper'>
                  会把你这段时间的统计结果交给模型，给出一段针对性点评。每次生成都会消耗一次模型额度。
                </Text>
                {insightError ? <View className='notice err'><Text>{insightError}</Text></View> : null}
                <Button className='btn' disabled={insightBusy} onClick={() => void handleInsight()}>
                  {insightBusy ? '生成中…' : '生成解读'}
                </Button>
              </>
            )}
          </View>
        </>
      )}

      <View className='bottom-space' />
      <AppTabBar active='report' />
      {aiConsentOpen ? (
        <AiConsent
          kind='advice'
          onAgree={() => {
            void grantAiConsent(profile).then(() => {
              setAiConsentOpen(false)
              void handleInsight()
            })
          }}
          onDecline={() => setAiConsentOpen(false)}
        />
      ) : null}
    </View>
  )
}
