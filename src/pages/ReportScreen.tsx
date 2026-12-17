import { useEffect, useMemo, useRef, useState } from 'react'
import { CalendarHeatmap } from '../components/Calendar'
import { BarChart, BmiBand, LineChart, RatioBar } from '../components/Charts'
import { ReportMetricCard } from '../components/ReportMetricCard'
import { IconLock, IconPlus, IconWeight } from '../components/Icons'
import { AiLabel } from '../components/AiLabel'
import { AiConsent } from '../components/AiConsent'
import { grantAiConsent, hasAiConsent } from '../lib/aiConsent'
import { generateReportInsight, LlmFeatureError } from '../lib/ai'
import {
  listExerciseBetween,
  listLoggedMeals,
  listReportMeals,
  listWaterBetween,
  listWeightLogs,
  listWeightLogsBetween,
  getProfile,
  saveProfile,
  type ReportMealRow,
} from '../lib/api'
import { saveWeightOrKeep } from '../lib/outboxQueue'
import { FREE_REPORT_DAYS, PRO_REPORT_DAYS, INSIGHT_PAYWALL_REASON } from '../lib/entitlement'
import { ACTIVITY_FACTORS, calcTarget, shiftDate, todayKey, waterTargetMl } from '../lib/nutrition'
import { currentDataVersion, useDataVersion } from '../state/dataVersion'
import {
  computeReport,
  exerciseByDate,
  forecastGoal,
  kcalByDate,
  monthCompareFromMeals,
  rangeDays,
  waterByDate,
  weightTrendTone,
  type Forecast,
  type MonthCompare,
  type ReportData,
} from '../lib/report'
import { usePlan } from '../state/plan'
import { WEIGHT_LIMIT, checkNumber, clampNumeric, rangeText, sanitizeNumeric } from '../lib/validate'
import type { ExerciseLog, MealSlim, Profile, WaterLog, WeightLog } from '../types'
import { errText } from '../lib/errmsg'
import {
  buildMonthPoster,
  calcBmiCore,
  dayOverCalorieTarget,
  dayWithinCalorieTarget,
  HEALTH_RECORD_DISCLAIMER,
  REPORT_PAYWALL_WITH_EXPORT,
  scaleMacroTargets,
  suggestWeekCalories,
  WEEK_KCAL_APPLY,
  WEEK_KCAL_NEED_PROFILE,
  WEEK_KCAL_PAYWALL_REASON,
  WEEK_KCAL_RESTORED,
  WEEK_KCAL_RESTORE,
  WEEK_KCAL_SAVED,
  WEEK_KCAL_UNAVAILABLE,
} from '@dbee/shared'
import { canvasToBlob, createShareCanvas, drawMonthPoster } from '../lib/sharecard'
import { shareImage } from '../lib/share'

interface ReportScreenProps {
  profile: Profile
  /** 最新称重回写档案后，让今日页的饮水目标跟着同一份体重 */
  onProfileChanged?: (profile: Profile) => void
}

const RANGES = [
  { days: 7, label: '近 7 天' },
  { days: 30, label: '近 30 天' },
]

const STREAK_WINDOW_DAYS = 65
const FOCUS_CHART_HEIGHT = 220

type FocusMetric = 'weight' | 'intake' | 'water' | 'exercise'

interface ReportCache {
  today: string
  /** 缓存生成时的数据版本号；版本变化说明缓存已过期 */
  version: number
  meals: ReportMealRow[]
  mealSpan: number
  weights: WeightLog[]
  water: WaterLog[]
  waterSpan: number
  exercise: ExerciseLog[]
  exerciseSpan: number
  logged: MealSlim[] | null
}

let reportCache: ReportCache | null = null

function mergeWeights(current: WeightLog[], extra: WeightLog[]): WeightLog[] {
  const map = new Map<string, WeightLog>()
  for (const row of current) map.set(row.log_date, row)
  for (const row of extra) map.set(row.log_date, row)
  return [...map.values()].sort((a, b) => a.log_date.localeCompare(b.log_date))
}

/** 把 YYYY-MM-DD 压成 M/D，图表轴上够用 */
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

export function ReportScreen({ profile, onProfileChanged }: ReportScreenProps) {
  const { pro, openPaywall } = usePlan()
  const dataVersion = useDataVersion()
  const [days, setDays] = useState(7)
  const [recentMeals, setRecentMeals] = useState<ReportMealRow[]>([])
  const [loggedMeals, setLoggedMeals] = useState<MealSlim[]>([])
  const [weights, setWeights] = useState<WeightLog[]>([])
  /** 全部称重里的最新一条，不限于当前 7/30 天窗口 */
  const [latestWeight, setLatestWeight] = useState<number | null>(null)
  const [waterLogs, setWaterLogs] = useState<WaterLog[]>([])
  const [exerciseLogs, setExerciseLogs] = useState<ExerciseLog[]>([])
  const [loadedSpan, setLoadedSpan] = useState(0)
  const [loading, setLoading] = useState(true)
  const [rangeLoading, setRangeLoading] = useState(false)
  const [calendarReady, setCalendarReady] = useState(false)
  const [error, setError] = useState('')
  const [mealError, setMealError] = useState('')
  const [weightError, setWeightError] = useState('')
  const [waterError, setWaterError] = useState('')
  const [exerciseError, setExerciseError] = useState('')
  const [focusMetric, setFocusMetric] = useState<FocusMetric | null>(null)
  const loadSeq = useRef(0)
  const extrasRef = useRef<Promise<MealSlim[]> | null>(null)

  const [insight, setInsight] = useState<{ summary: string; points: string[] } | null>(null)
  const [insightBusy, setInsightBusy] = useState(false)
  const [aiConsentOpen, setAiConsentOpen] = useState(false)
  const [insightError, setInsightError] = useState('')

  const [weightDraft, setWeightDraft] = useState('')
  const [savingWeight, setSavingWeight] = useState(false)
  const [posterBusy, setPosterBusy] = useState(false)
  const [posterMsg, setPosterMsg] = useState('')

  const today = todayKey()
  const [weekMeals, setWeekMeals] = useState<{ date: string; calories: number }[]>([])
  const [weekWeights, setWeekWeights] = useState<{ date: string; kg: number }[]>([])
  const [weekReady, setWeekReady] = useState(false)
  const [weekBusy, setWeekBusy] = useState(false)
  const [weekMsg, setWeekMsg] = useState('')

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
    if (days !== 7 || !pro || !weekReady) return null
    return suggestWeekCalories({
      today,
      gender: profile.gender,
      goal: profile.goal,
      weeklyRateKg: profile.weekly_rate_kg,
      currentTarget: profile.daily_calorie_target,
      meals: weekMeals,
      weights: weekWeights,
    })
  }, [days, pro, weekReady, today, profile.gender, profile.goal, profile.weekly_rate_kg, profile.daily_calorie_target, weekMeals, weekWeights])

  async function applyWeek(calories: number) {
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
      onProfileChanged?.(saved)
      setWeekMsg(WEEK_KCAL_SAVED)
    } catch (e) {
      setWeekMsg(errText(e, '没有写入每日目标'))
    } finally {
      setWeekBusy(false)
    }
  }

  async function restoreWeek() {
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
      onProfileChanged?.(saved)
      setWeekMsg(WEEK_KCAL_RESTORED)
    } catch (e) {
      setWeekMsg(errText(e, '没有恢复公式目标'))
    } finally {
      setWeekBusy(false)
    }
  }

  function remember(next: Partial<ReportCache> & { today: string }) {
    const sameDay = reportCache?.today === next.today
    reportCache = {
      today: next.today,
      version: currentDataVersion(),
      meals: next.meals ?? (sameDay ? reportCache!.meals : []),
      mealSpan: next.mealSpan ?? (sameDay ? reportCache!.mealSpan : 0),
      weights: next.weights ?? (sameDay ? reportCache!.weights : []),
      water: next.water ?? (sameDay ? reportCache!.water : []),
      waterSpan: next.waterSpan ?? (sameDay ? reportCache!.waterSpan : 0),
      exercise: next.exercise ?? (sameDay ? reportCache!.exercise : []),
      exerciseSpan: next.exerciseSpan ?? (sameDay ? reportCache!.exerciseSpan : 0),
      logged: next.logged !== undefined ? next.logged : sameDay ? reportCache!.logged : null,
    }
  }

  /**
   * 四路区间数据并行拉取，各路独立结算：
   * 任何一路失败只让对应指标卡显示重试，不会把整页报告短路。
   */
  async function loadSpan(span: number) {
    const seq = ++loadSeq.current
    const start = shiftDate(today, -(span - 1))
    const [mealsRes, weightsRes, waterRes, exerciseRes] = await Promise.allSettled([
      listReportMeals(start, today),
      listWeightLogsBetween(start, today),
      listWaterBetween(start, today),
      listExerciseBetween(start, today),
    ])
    if (seq !== loadSeq.current) return

    if (mealsRes.status === 'fulfilled') {
      setRecentMeals(mealsRes.value)
      setLoadedSpan(span)
      setMealError('')
      remember({ today, meals: mealsRes.value, mealSpan: span })
    } else {
      setMealError('读取饮食记录失败')
    }

    if (weightsRes.status === 'fulfilled') {
      setWeights((current) => {
        const merged = mergeWeights(current, weightsRes.value)
        if (reportCache?.today === today) reportCache.weights = merged
        return merged
      })
      setWeightError('')
      remember({ today, weights: mergeWeights(reportCache?.today === today ? reportCache.weights : [], weightsRes.value) })
    } else {
      setWeightError('读取体重记录失败')
    }

    if (waterRes.status === 'fulfilled') {
      setWaterLogs(waterRes.value)
      setWaterError('')
      remember({ today, water: waterRes.value, waterSpan: span })
    } else {
      setWaterError('读取饮水记录失败')
    }

    if (exerciseRes.status === 'fulfilled') {
      setExerciseLogs(exerciseRes.value)
      setExerciseError('')
      remember({ today, exercise: exerciseRes.value, exerciseSpan: span })
    } else {
      setExerciseError('读取运动记录失败')
    }
  }

  function ensureExtras(): Promise<MealSlim[]> {
    if (reportCache?.today === today && reportCache.logged) {
      setLoggedMeals(reportCache.logged)
      setCalendarReady(true)
    }
    if (!extrasRef.current) {
      const weightStart = shiftDate(today, -(PRO_REPORT_DAYS - 1))
      extrasRef.current = Promise.all([
        listLoggedMeals(shiftDate(today, -STREAK_WINDOW_DAYS), today),
        listWeightLogsBetween(weightStart, today),
      ]).then(([logged, extraWeights]) => {
        setLoggedMeals(logged)
        setWeights((current) => {
          const merged = mergeWeights(current, extraWeights)
          if (reportCache?.today === today) reportCache.weights = merged
          return merged
        })
        if (reportCache?.today === today) reportCache.logged = logged
        else remember({ today, logged })
        setCalendarReady(true)
        return logged
      }).catch((e) => {
        extrasRef.current = null
        setCalendarReady(true)
        throw e
      })
    }
    return extrasRef.current
  }

  useEffect(() => {
    let alive = true
    extrasRef.current = null
    // 缓存仅在「同一天 + 版本号未变」时有效；用户在别处写了饮水/运动/餐饮会 bump 版本，
    // 使缓存失效，切回报告页时强制重拉，保证刚记的数据立刻体现。
    const rawCache = reportCache?.today === today ? reportCache : null
    const cached = rawCache && rawCache.version === dataVersion ? rawCache : null
    if (cached) {
      setRecentMeals(cached.meals)
      setWeights(cached.weights)
      setWaterLogs(cached.water)
      setExerciseLogs(cached.exercise)
      setLoadedSpan(cached.mealSpan)
      setLoggedMeals(cached.logged ?? [])
      setCalendarReady(cached.logged != null)
      setLoading(false)
    } else {
      setLoading(true)
      setCalendarReady(false)
    }
    setError('')
    setMealError('')
    setWeightError('')
    setWaterError('')
    setExerciseError('')
    const span = cached?.mealSpan && cached.mealSpan >= FREE_REPORT_DAYS ? cached.mealSpan : FREE_REPORT_DAYS
    // 有当日缓存且版本未变时直接复用，不再发 loadSpan 重复请求（切 tab 秒开）
    if (cached) {
      void ensureExtras().catch(() => {})
      return
    }
    void loadSpan(span)
      .catch((e) => {
        if (alive && !cached) setError(errText(e, '加载报告失败'))
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    void ensureExtras().catch(() => {
      // 日历和月对比失败时，近 7 天的数字仍然留下
    })
    return () => {
      alive = false
    }
  }, [today, dataVersion])

  // 切换区间后旧的解读与聚焦视图都不再对应新数据，直接清掉避免误导
  useEffect(() => {
    setInsight(null)
    setInsightError('')
    setFocusMetric(null)
  }, [days])

  useEffect(() => {
    let alive = true
    void listWeightLogs(1)
      .then((rows) => {
        if (!alive) return
        const kg = rows[0] ? Number(rows[0].weight_kg) : NaN
        setLatestWeight(Number.isFinite(kg) ? kg : null)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [dataVersion])

  const report: ReportData = useMemo(
    () => computeReport(recentMeals, weights, profile, days),
    [recentMeals, weights, profile, days],
  )

  // 所有指标卡共享同一条连续日期轴，无数据日保留空位
  const dates = useMemo(() => rangeDays(days), [days])
  const waterMap = useMemo(() => waterByDate(waterLogs, dates), [waterLogs, dates])
  const exerciseMap = useMemo(() => exerciseByDate(exerciseLogs, dates), [exerciseLogs, dates])

  // 日历与月对比用同一份近窗数据
  const kcalMap = useMemo(() => kcalByDate(loggedMeals), [loggedMeals])
  const monthCmp: MonthCompare = useMemo(
    () => monthCompareFromMeals(loggedMeals, today),
    [loggedMeals, today],
  )

  async function handleMonthPoster() {
    setPosterBusy(true)
    setPosterMsg('')
    try {
      const logged = await ensureExtras()
      const poster = buildMonthPoster({
        today,
        targetKcal: report.targetKcal,
        meals: logged,
        weights: reportCache?.today === today ? reportCache.weights : weights,
      })
      const canvas = createShareCanvas()
      drawMonthPoster(canvas, poster)
      const blob = await canvasToBlob(canvas)
      const res = await shareImage(blob, {
        filename: `d-bee-month-${today.slice(0, 7)}.png`,
        title: `自律蜜蜂 · ${poster.title}`,
        text: poster.lines.join(''),
      })
      setPosterMsg(res.channel === 'download' ? '月报长图已下载。' : res.message)
    } catch (e) {
      setPosterMsg(errText(e, '生成月报失败'))
    } finally {
      setPosterBusy(false)
    }
  }

  const tone = weightTrendTone(report.weightChange, profile.goal ?? 'keep')
  const todayWeight = weights.find((w) => w.log_date === today)?.weight_kg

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

  const currentWeight = latestWeight ?? profile.current_weight_kg ?? null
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
    () => forecastGoal(report.weightSeries, profile.goal ?? 'keep', profile.target_weight_kg ?? null),
    [report.weightSeries, profile.goal, profile.target_weight_kg],
  )

  // 当前体重取全部称重里的最新一条。曲线仍只用所选天数。没有称重时用档案。
  const bmiWeight = currentWeight
  const bmi = calcBmiCore(profile.height_cm ?? null, bmiWeight)

  // 全部时间窗指标都为空时才给一张总引导卡；其余情况各卡独立判空
  const allEmpty =
    report.loggedDays === 0 &&
    weightPoints.length === 0 &&
    waterLoggedDays.length === 0 &&
    exerciseLoggedDays.length === 0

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
      openPaywall(REPORT_PAYWALL_WITH_EXPORT)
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
      .catch((e) => setError(errText(e, '加载报告失败')))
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
      if (saved) onProfileChanged?.(saved)
      setWeightDraft('')
      setWeights((current) => {
        const merged = mergeWeights(
          current.filter((row) => row.log_date !== today),
          [{ log_date: today, weight_kg: v }],
        )
        if (reportCache?.today === today) reportCache.weights = merged
        return merged
      })
    } catch (e) {
      setError(errText(e, '保存体重失败'))
    } finally {
      setSavingWeight(false)
    }
  }

  async function handleInsight() {
    // 长文本 AI 复盘（本期解读）为会员专属：免费用户弹付费墙，Pro/终身可无限次生成
    if (!pro) {
      openPaywall(INSIGHT_PAYWALL_REASON)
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
        goal: profile.goal ?? 'keep',
      })
      setInsight(res)
    } catch (e) {
      if (e instanceof LlmFeatureError && e.code === 'pro_required') openPaywall(INSIGHT_PAYWALL_REASON)
      else if (e instanceof LlmFeatureError && e.code === 'gate_unavailable') setInsightError('AI 服务暂不可用，请稍后重试')
      else setInsightError(errText(e, '生成解读失败，请重试'))
    } finally {
      setInsightBusy(false)
    }
  }

  function retryLoad() {
    void loadSpan(loadedSpan || FREE_REPORT_DAYS).catch(() => {})
  }

  // 聚焦视图：同页切换，不加路由；其他卡不渲染
  if (focusMetric) {
    const d = detail[focusMetric]
    return (
      <div className="page">
        <div className="page-top" />
        <div className="focus-head">
          <button className="btn-text" type="button" onClick={() => setFocusMetric(null)}>
            ‹ 返回
          </button>
          <h1>{d.title}</h1>
        </div>
        <div className="card">
          {focusMetric === 'intake' && (
            <BarChart
              bars={bars}
              target={report.targetKcal}
              height={FOCUS_CHART_HEIGHT}
              kind="每日摄入柱状图"
              targetLabel="预算"
              unit="kcal"
              emptyText="这段时间还没有饮食记录"
            />
          )}
          {focusMetric === 'water' && (
            <BarChart
              bars={waterBars}
              target={waterTarget}
              height={FOCUS_CHART_HEIGHT}
              kind="每日饮水柱状图"
              targetLabel="目标"
              unit="ml"
              color="var(--blue)"
              emptyText="这段时间还没记饮水"
            />
          )}
          {focusMetric === 'exercise' && (
            <BarChart
              bars={exerciseBars}
              height={FOCUS_CHART_HEIGHT}
              kind="每日运动时长柱状图"
              unit="分钟"
              color="var(--green)"
              emptyText="这段时间还没有运动记录"
            />
          )}
          {focusMetric === 'weight' && (
            <LineChart
              points={weightPoints}
              target={profile.target_weight_kg ?? null}
              targetLabel="目标"
              unit="kg"
              height={FOCUS_CHART_HEIGHT}
              kind="体重趋势折线图"
              emptyText="这段时间还没记录体重"
            />
          )}
        </div>
        <div className="section-title">每日明细</div>
        <div className="card card-tight">
          <table className="detail-table">
            <thead>
              <tr>
                {d.columns.map((c) => (
                  <th key={c}>{c}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {d.rows.map((row, i) => (
                <tr key={i}>
                  {row.map((cell, j) => (
                    <td key={j}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    )
  }

  return (
    <div className="page">
      <div className="page-top" />
      <div className="hero">
        <h1>健康洞察</h1>
        <p>
          {shortDate(report.rangeStart)} – {shortDate(report.rangeEnd)} · 共 {report.loggedDays} 天有饮食记录
        </p>
      </div>

      <div className="segment">
        {RANGES.map((r) => (
          <button key={r.days} className={days === r.days ? 'active' : ''} onClick={() => pickRange(r.days)} disabled={rangeLoading && r.days !== days}>
            {rangeLoading && r.days !== days ? '打开中…' : r.label}
            {!pro && r.days > FREE_REPORT_DAYS && <IconLock color="currentColor" size={11} />}
          </button>
        ))}
      </div>

      {days === 7 && (
        <div className="card week-kcal">
          {!pro ? (
            <>
              <p>{WEEK_KCAL_PAYWALL_REASON}</p>
              <button type="button" className="streak-next" onClick={() => openPaywall(WEEK_KCAL_PAYWALL_REASON)}>查看</button>
            </>
          ) : weekSuggestion?.status === 'ready' ? (
            <>
              <div className="wk-kcal">{weekSuggestion.calories} 千卡</div>
              <p>{weekSuggestion.sentence}</p>
              <div className="wk-actions">
                <button type="button" className="streak-next" disabled={weekBusy} onClick={() => void applyWeek(weekSuggestion.calories)}>{WEEK_KCAL_APPLY}</button>
                <button type="button" className="btn-text" disabled={weekBusy} onClick={() => void restoreWeek()}>{WEEK_KCAL_RESTORE}</button>
              </div>
            </>
          ) : (
            <p>{weekMsg || weekSuggestion?.sentence || '正在看近两周的记录。'}</p>
          )}
          {pro && weekSuggestion?.status === 'ready' && weekMsg ? <p className="helper">{weekMsg}</p> : null}
        </div>
      )}

      {error && <div className="notice err">{error}</div>}

      {loading ? (
        <>
          <div className="skeleton" style={{ height: 180, marginBottom: 12 }} />
          <div className="skeleton" style={{ height: 120 }} />
        </>
      ) : (
        <>
          {allEmpty && (
            <div className="card">
              <div className="empty-state" style={{ padding: '24px 12px' }}>
                这段时间还没有记录。
                <br />
                去「今日」记一餐、称一次体重或加一杯水，报告就有内容了。
              </div>
            </div>
          )}

          {/* ① 当前 BMI：当前状态，不进时间窗 */}
          <ReportMetricCard title="当前 BMI" hint={HEALTH_RECORD_DISCLAIMER}>
            {bmi == null ? (
              <div className="chart-empty">补全身高与体重后，这里会显示 BMI 参考位置</div>
            ) : (
              <>
                <BmiBand bmi={bmi} />
                <div className="helper" style={{ marginTop: 8 }}>
                  基于身高 {profile.height_cm} cm 与最近一次体重 {bmiWeight} kg 计算，仅供参考
                </div>
              </>
            )}
          </ReportMetricCard>

          {/* ② 体重：进度预测并入本卡，记录入口贴着数据展示 */}
          <ReportMetricCard
            title="体重"
            summary={report.weightChange !== null ? `${report.weightChange > 0 ? '+' : ''}${report.weightChange} kg` : undefined}
            summaryTone={tone}
            onFocus={() => setFocusMetric('weight')}
            error={weightError}
            onRetry={retryLoad}
            footer={
              <>
                <div className="weight-row">
                  <div className="weight-input">
                    <IconWeight />
                    <input
                      type="number"
                      inputMode="decimal"
                      step="0.1"
                      min={WEIGHT_LIMIT.min}
                      max={WEIGHT_LIMIT.max}
                      placeholder={todayWeight ? String(todayWeight) : '今日体重'}
                      value={weightDraft}
                      onChange={(e) => setWeightDraft(sanitizeNumeric(e.target.value, { decimals: WEIGHT_LIMIT.decimals }))}
                      onBlur={(e) => setWeightDraft(clampNumeric(e.target.value, WEIGHT_LIMIT))}
                    />
                    <span className="unit">kg</span>
                  </div>
                  <button className="btn btn-ghost" disabled={savingWeight || !weightDraft} onClick={handleSaveWeight}>
                    {savingWeight ? <span className="spinner" /> : '记录'}
                  </button>
                </div>
                {profile.target_weight_kg != null && (
                  <div className="helper" style={{ marginTop: 10 }}>
                    目标体重 {profile.target_weight_kg} kg
                    {/* 当前体重是全部称重里的最新一条。曲线只画所选天数。 */}
                    {bmiWeight != null && <> · 当前 {bmiWeight} kg</>}
                  </div>
                )}
                {profile.goal !== 'keep' && profile.target_weight_kg != null && (
                  <div className={`forecast-line ${forecast.state === 'wrong_direction' ? 'warn' : forecast.state === 'reached' ? 'good' : ''}`} style={{ marginTop: 12 }}>
                    {forecastText(forecast, profile.target_weight_kg)}
                  </div>
                )}
              </>
            }
          >
            <LineChart
              points={weightPoints}
              target={profile.target_weight_kg ?? null}
              targetLabel="目标"
              unit="kg"
              color="var(--honey)"
              kind="体重趋势折线图"
              emptyText="这段时间还没记录体重，去下方记一次"
            />
          </ReportMetricCard>

          {/* ③ 卡路里摄入：原「每日热量」+ 顶部统计归位 */}
          <ReportMetricCard
            title="卡路里摄入"
            summary={`日均 ${report.avgKcal} kcal · 达标 ${report.onTargetDays} / 超标 ${report.overDays}`}
            hint={`虚线为每日预算 ${report.targetKcal} kcal`}
            onFocus={() => setFocusMetric('intake')}
            error={mealError}
            onRetry={retryLoad}
          >
            <BarChart
              bars={bars}
              target={report.targetKcal}
              kind="每日摄入柱状图"
              targetLabel="预算"
              unit="kcal"
              emptyText="这段时间还没有饮食记录，去「今日」记一餐"
            />
          </ReportMetricCard>

          {/* ④ 饮水量 */}
          <ReportMetricCard
            title="饮水量"
            summary={`日均 ${waterAvg} ml · 达标 ${waterOnTarget} 天`}
            hint={`虚线为每日目标 ${waterTarget} ml`}
            onFocus={() => setFocusMetric('water')}
            error={waterError}
            onRetry={retryLoad}
          >
            <BarChart
              bars={waterBars}
              target={waterTarget}
              kind="每日饮水柱状图"
              targetLabel="目标"
              unit="ml"
              color="var(--blue)"
              emptyText="这段时间还没记饮水，去「今日」加一杯"
            />
          </ReportMetricCard>

          {/* ⑤ 运动时长：不给目标线，也不画消耗（与首页口径冲突） */}
          <ReportMetricCard
            title="运动时长"
            summary={`累计 ${exerciseMinutes} 分钟`}
            onFocus={() => setFocusMetric('exercise')}
            error={exerciseError}
            onRetry={retryLoad}
          >
            <BarChart
              bars={exerciseBars}
              kind="每日运动时长柱状图"
              unit="分钟"
              color="var(--green)"
              emptyText="这段时间还没有运动记录"
            />
          </ReportMetricCard>

          {/* ⑥ 营养素供能比 */}
          <ReportMetricCard title="营养素供能比">
            <RatioBar
              segments={[
                { label: '蛋白质', value: report.proteinRatio, color: 'var(--honey)' },
                { label: '碳水', value: report.carbRatio, color: 'var(--blue)' },
                { label: '脂肪', value: report.fatRatio, color: 'var(--green)' },
              ]}
            />
            <div className="helper" style={{ marginTop: 12 }}>
              日均 蛋 {report.avgProtein} g（目标 {report.proteinTarget} g）· 碳 {report.avgCarb} g · 脂 {report.avgFat} g
            </div>
          </ReportMetricCard>

          {/* ⑦ 打卡日历 → 本月 vs 上月 → 月报长图 */}
          <div className="section-title">
            打卡日历
            <span className="hint">按当日摄入相对预算着色</span>
          </div>
          <div className="card">
            {calendarReady ? (
              <CalendarHeatmap kcalMap={kcalMap} targetKcal={report.targetKcal} />
            ) : (
              <div className="skeleton" style={{ height: 180 }} />
            )}
          </div>

          {monthCmp.thisMonthAvg != null && monthCmp.deltaPct != null && (
            <div className="month-cmp">
              {monthCmp.deltaPct === 0
                ? '本月日均摄入与上月持平。'
                : monthCmp.deltaPct > 0
                  ? `本月日均 ${monthCmp.thisMonthAvg} kcal，比上月多 ${monthCmp.deltaPct}%。`
                  : `本月日均 ${monthCmp.thisMonthAvg} kcal，比上月少 ${Math.abs(monthCmp.deltaPct)}%。`}
            </div>
          )}
          <button className="btn btn-ghost month-poster" type="button" disabled={posterBusy} onClick={() => void handleMonthPoster()}>
            {posterBusy ? '正在生成…' : '生成月报长图'}
          </button>
          {posterMsg && <p className="helper month-poster-msg">{posterMsg}</p>}

          {/* ⑧ 常吃的食物 */}
          {report.topFoods.length > 0 && (
            <>
              <div className="section-title">
                常吃的食物
                <span className="hint">Top {report.topFoods.length}</span>
              </div>
              <div className="card card-tight">
                {report.topFoods.map((f) => (
                  <div className="food-row" key={f.name}>
                    <div style={{ minWidth: 0 }}>
                      <div className="nm">{f.name}</div>
                      <div className="sub">平均单次 {f.kcal} kcal</div>
                    </div>
                    <span className="food-count">{f.count} 次</span>
                  </div>
                ))}
              </div>
            </>
          )}

          {/* ⑨ 本期解读 */}
          <div className="section-title">
            本期解读
            {/* 《标识办法》第四条（一）：显著提示标识 + 来源说明 */}
            <span className="hint">人工智能生成</span>
            <AiLabel />
          </div>
          <div className="card">
            <AiLabel inline text="解读可能存在误差，不构成医疗或营养建议。" />
            {insight ? (
              <>
                {insight.summary && <div className="insight-summary">{insight.summary}</div>}
                {insight.points.map((p, i) => (
                  <div className="insight-point" key={i}>
                    <span className="idx">{i + 1}</span>
                    <span>{p}</span>
                  </div>
                ))}
                {/* 文字周边标识：解读正文之后 */}
                <button className="btn-text" style={{ marginTop: 12 }} onClick={handleInsight} disabled={insightBusy}>
                  {insightBusy ? '重新生成中…' : '重新生成'}
                </button>
              </>
            ) : (
              <>
                <div className="helper" style={{ marginBottom: 12 }}>
                  会把你这段时间的统计结果交给模型，给出一段针对性点评。每次生成都会消耗一次模型额度。
                </div>
                {insightError && <div className="notice err">{insightError}</div>}
                <button className="btn" disabled={insightBusy} onClick={handleInsight}>
                  {insightBusy ? <span className="spinner" /> : <><IconPlus color="#4a3208" />生成解读</>}
                </button>
              </>
            )}
          </div>
        </>
      )}
      {aiConsentOpen && (
        <AiConsent
          kind="advice"
          onAgree={() => {
            void grantAiConsent(profile).then(() => {
              setAiConsentOpen(false)
              void handleInsight()
            })
          }}
          onDecline={() => setAiConsentOpen(false)}
        />
      )}
    </div>
  )
}
