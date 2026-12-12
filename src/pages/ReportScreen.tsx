import { useEffect, useMemo, useRef, useState } from 'react'
import { CalendarHeatmap } from '../components/Calendar'
import { BarChart, LineChart, RatioBar } from '../components/Charts'
import { IconLock, IconPlus, IconWeight } from '../components/Icons'
import { AiLabel } from '../components/AiLabel'
import { generateReportInsight, LlmFeatureError } from '../lib/ai'
import { listLoggedMeals, listReportMeals, listWeightLogsBetween, saveWeight, type ReportMealRow } from '../lib/api'
import { FREE_REPORT_DAYS, PRO_REPORT_DAYS, INSIGHT_PAYWALL_REASON } from '../lib/entitlement'
import { shiftDate, todayKey } from '../lib/nutrition'
import {
  computeReport,
  forecastGoal,
  kcalByDate,
  monthCompareFromMeals,
  weightTrendTone,
  type Forecast,
  type MonthCompare,
  type ReportData,
} from '../lib/report'
import { usePlan } from '../state/plan'
import { WEIGHT_LIMIT, checkNumber, clampNumeric, rangeText, sanitizeNumeric } from '../lib/validate'
import type { MealSlim, Profile, WeightLog } from '../types'
import { errText } from '../lib/errmsg'
import { buildMonthPoster } from '@dbee/shared'
import { canvasToBlob, createShareCanvas, drawMonthPoster } from '../lib/sharecard'
import { shareImage } from '../lib/share'

interface ReportScreenProps {
  profile: Profile
}

const RANGES = [
  { days: 7, label: '近 7 天' },
  { days: 30, label: '近 30 天' },
]

const STREAK_WINDOW_DAYS = 65

interface ReportCache {
  today: string
  meals: ReportMealRow[]
  mealSpan: number
  weights: WeightLog[]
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

function ForecastCard({ forecast, targetWeight }: { forecast: Forecast; targetWeight: number | null }) {
  if (forecast.state === 'insufficient') {
    return (
      <div className="card">
        <div className="empty-state" style={{ padding: '18px 10px' }}>
          体重记录还太少（至少 3 次、跨 5 天），暂时算不出趋势。
          <br />
          每天称一称，记录越多预测越准。
        </div>
      </div>
    )
  }
  if (forecast.state === 'wrong_direction') {
    return (
      <div className="card">
        <div className="forecast-line warn">
          按目前的体重趋势，方向和目标相反（每周约 {forecast.slopePerWeek! > 0 ? '+' : ''}
          {forecast.slopePerWeek} kg）。先回到热量缺口，再来看预测。
        </div>
      </div>
    )
  }
  if (forecast.state === 'reached') {
    return (
      <div className="card">
        <div className="forecast-line good">已经到达目标体重附近，接下来把保持当成新目标就好。</div>
      </div>
    )
  }
  return (
    <div className="card">
      <div className="forecast-line">
        按当前节奏（每周 {forecast.slopePerWeek! > 0 ? '+' : ''}
        {forecast.slopePerWeek} kg），预计 <b>{forecast.weeks}</b> 周、
        约在 <b>{fmtForecastDate(forecast.date!)}</b> 达到目标体重 {targetWeight} kg。
      </div>
      <div className="helper" style={{ marginTop: 8 }}>
        基于现有记录的线性推算，体重波动很正常，仅供参考，不是承诺。
      </div>
    </div>
  )
}

export function ReportScreen({ profile }: ReportScreenProps) {
  const { pro, openPaywall } = usePlan()
  const [days, setDays] = useState(7)
  const [recentMeals, setRecentMeals] = useState<ReportMealRow[]>([])
  const [loggedMeals, setLoggedMeals] = useState<MealSlim[]>([])
  const [weights, setWeights] = useState<WeightLog[]>([])
  const [loadedSpan, setLoadedSpan] = useState(0)
  const [loading, setLoading] = useState(true)
  const [rangeLoading, setRangeLoading] = useState(false)
  const [calendarReady, setCalendarReady] = useState(false)
  const [error, setError] = useState('')
  const loadSeq = useRef(0)
  const extrasRef = useRef<Promise<MealSlim[]> | null>(null)

  const [insight, setInsight] = useState<{ summary: string; points: string[] } | null>(null)
  const [insightBusy, setInsightBusy] = useState(false)
  const [insightError, setInsightError] = useState('')

  const [weightDraft, setWeightDraft] = useState('')
  const [savingWeight, setSavingWeight] = useState(false)
  const [posterBusy, setPosterBusy] = useState(false)
  const [posterMsg, setPosterMsg] = useState('')

  const today = todayKey()

  function remember(next: Partial<ReportCache> & { today: string }) {
    reportCache = {
      today: next.today,
      meals: next.meals ?? reportCache?.meals ?? [],
      mealSpan: next.mealSpan ?? reportCache?.mealSpan ?? 0,
      weights: next.weights ?? reportCache?.weights ?? [],
      logged: next.logged !== undefined ? next.logged : reportCache?.today === next.today ? reportCache.logged : null,
    }
  }

  async function loadSpan(span: number) {
    const seq = ++loadSeq.current
    const start = shiftDate(today, -(span - 1))
    const [meals, nextWeights] = await Promise.all([
      listReportMeals(start, today),
      listWeightLogsBetween(start, today),
    ])
    if (seq !== loadSeq.current) return
    setRecentMeals(meals)
    setWeights((current) => mergeWeights(current, nextWeights))
    setLoadedSpan(span)
    remember({ today, meals, mealSpan: span, weights: mergeWeights(reportCache?.today === today ? reportCache.weights : [], nextWeights) })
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
    const cached = reportCache?.today === today ? reportCache : null
    if (cached) {
      setRecentMeals(cached.meals)
      setWeights(cached.weights)
      setLoadedSpan(cached.mealSpan)
      setLoggedMeals(cached.logged ?? [])
      setCalendarReady(cached.logged != null)
      setLoading(false)
    } else {
      setLoading(true)
      setCalendarReady(false)
    }
    setError('')
    const span = cached?.mealSpan && cached.mealSpan >= FREE_REPORT_DAYS ? cached.mealSpan : FREE_REPORT_DAYS
    // 有当日缓存时直接复用，不再发 loadSpan 重复请求（切 tab 秒开）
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
  }, [today])

  // 切换区间后旧的解读不再对应新数据，直接清掉避免误导
  useEffect(() => {
    setInsight(null)
    setInsightError('')
  }, [days])

  const report: ReportData = useMemo(
    () => computeReport(recentMeals, weights, profile, days),
    [recentMeals, weights, profile, days],
  )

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
      })),
    [report.daily, report.targetKcal],
  )

  const weightPoints = useMemo(
    () => report.weightSeries.map((w) => ({ label: shortDate(w.date), value: w.weight })),
    [report.weightSeries],
  )

  const forecast = useMemo(
    () => forecastGoal(report.weightSeries, profile.goal ?? 'keep', profile.target_weight_kg ?? null),
    [report.weightSeries, profile.goal, profile.target_weight_kg],
  )

  const mealTotal = report.mealSplit.reduce((s, m) => s + m.kcal, 0)

  function pickRange(next: number) {
    if (!pro && next > FREE_REPORT_DAYS) {
      openPaywall(`免费版可以看近 ${FREE_REPORT_DAYS} 天的报告，30 天趋势与导出是 Pro 功能。`)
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
      await saveWeight(today, v)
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

  return (
    <div className="page">
      <div className="page-top" />
      <div className="hero">
        <h1>饮食报告</h1>
        <p>
          {shortDate(report.rangeStart)} – {shortDate(report.rangeEnd)} · 共 {report.loggedDays} 天有记录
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

      {error && <div className="notice err">{error}</div>}

      {loading ? (
        <>
          <div className="skeleton" style={{ height: 180, marginBottom: 12 }} />
          <div className="skeleton" style={{ height: 120 }} />
        </>
      ) : report.loggedDays === 0 ? (
        <>
          <div className="card">
            <div className="empty-state" style={{ padding: '28px 12px' }}>
              这段时间还没有记录。
              <br />
              去「今日」记上几餐，报告就有内容了。
            </div>
          </div>
          {!error && (
            <>
              <button className="btn btn-ghost month-poster" type="button" disabled={posterBusy} onClick={() => void handleMonthPoster()}>
                {posterBusy ? '正在生成…' : '生成月报长图'}
              </button>
              {posterMsg && <p className="helper month-poster-msg">{posterMsg}</p>}
            </>
          )}
        </>
      ) : (
        <>
          <div className="stat-grid" style={{ marginBottom: 14 }}>
            <div className="stat">
              <div className="l">日均摄入</div>
              <div className="v">
                {report.avgKcal}
                <small>kcal</small>
              </div>
              <div className="stat-sub">预算 {report.targetKcal} kcal</div>
            </div>
            <div className="stat">
              <div className="l">达标 / 超标</div>
              <div className="v">
                {report.onTargetDays}
                <small>天</small>
                <span className="stat-sep">/</span>
                {report.overDays}
                <small>天</small>
              </div>
              <div className="stat-sub">共记录 {report.loggedDays} 天</div>
            </div>
          </div>

          {/* 打卡日历 */}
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

          {/* 本月 vs 上月 */}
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

          <div className="section-title">
            每日热量
            <span className="hint">虚线为每日预算</span>
          </div>
          <div className="card">
            <BarChart bars={bars} target={report.targetKcal} />
          </div>

          <div className="section-title">营养素供能比</div>
          <div className="card">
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
          </div>

          <div className="section-title">
            体重曲线
            {report.weightChange !== null && (
              <span className={`hint trend-${tone}`}>
                {report.weightChange > 0 ? '+' : ''}
                {report.weightChange} kg
              </span>
            )}
          </div>
          <div className="card">
            <LineChart
              points={weightPoints}
              target={profile.target_weight_kg ?? null}
              unit="kg"
              color="var(--honey)"
              emptyText="这段时间还没记录体重"
            />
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
                {profile.current_weight_kg != null && <> · 当前 {profile.current_weight_kg} kg</>}
              </div>
            )}
          </div>

          {profile.goal !== 'keep' && profile.target_weight_kg != null && (
            <>
              <div className="section-title">进度预测</div>
              <ForecastCard forecast={forecast} targetWeight={profile.target_weight_kg} />
            </>
          )}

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
    </div>
  )
}
