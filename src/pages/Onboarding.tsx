import { useMemo, useState } from 'react'
import { generatePlan, LlmFeatureError } from '../lib/ai'
import { saveProfile } from '../lib/api'
import { ACTIVITY_LABELS, GOAL_LABELS, calcTarget } from '../lib/nutrition'
import {
  AGE_LIMIT,
  HEIGHT_LIMIT,
  WEIGHT_LIMIT,
  type NumLimit,
  checkNumber,
  checkTargetWeightDiff,
  clampNumeric,
  rangeText,
  sanitizeNumeric,
} from '../lib/validate'
import { usePlan } from '../state/plan'
import type { Profile } from '../types'
import { errText } from '../lib/errmsg'
import { AiLabel } from '../components/AiLabel'
import { AiConsent } from '../components/AiConsent'
import { grantAiConsent, hasAiConsent } from '../lib/aiConsent'

interface OnboardingProps {
  nickname: string | null
  onDone: (p: Profile) => void
}

const BARRIERS = [
  '管不住嘴',
  '外卖吃太多',
  '应酬喝酒',
  '熬夜吃夜宵',
  '不爱运动',
  '没时间做饭',
  '情绪化进食',
  '甜食奶茶难戒',
  '反复反弹',
]

const STEPS = ['goal', 'body', 'activity', 'barriers', 'result'] as const
type Step = (typeof STEPS)[number]

export function Onboarding({ nickname, onDone }: OnboardingProps) {
  const { grantNewbieBonus } = usePlan()
  const [step, setStep] = useState<Step>('goal')
  const [aiConsentOpen, setAiConsentOpen] = useState(false)

  const [goal, setGoal] = useState<'lose' | 'keep' | 'gain'>('lose')
  const [gender, setGender] = useState<'male' | 'female'>('female')
  const [age, setAge] = useState('28')
  const [height, setHeight] = useState('165')
  const [weight, setWeight] = useState('62')
  const [targetWeight, setTargetWeight] = useState('55')
  const [activity, setActivity] = useState<keyof typeof ACTIVITY_LABELS>('light')
  const [barriers, setBarriers] = useState<string[]>([])

  const [plan, setPlan] = useState<{ summary: string; advice: string[] } | null>(null)
  const [planLoading, setPlanLoading] = useState(false)
  const [planError, setPlanError] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')

  /** 身体数据字段的行内校验提示（key: age / height / weight / tw） */
  const [fieldErr, setFieldErr] = useState<Record<string, string>>({})

  const num = (v: string, fallback: number) => {
    const n = Number(v)
    return Number.isFinite(n) && n > 0 ? n : fallback
  }

  /** 身体数据四项的校验结果（含目标体重与当前体重的差值合理性） */
  const bodyCheck = useMemo(() => {
    const a = checkNumber(age, AGE_LIMIT)
    const h = checkNumber(height, HEIGHT_LIMIT)
    const w = checkNumber(weight, WEIGHT_LIMIT)
    const tw = goal === 'keep' ? { ok: true, value: null, error: '' } : checkNumber(targetWeight, WEIGHT_LIMIT)
    const diff = goal === 'keep' ? { ok: true, error: '' } : checkTargetWeightDiff(tw.value, w.value)
    return { a, h, w, tw, diff }
  }, [age, height, weight, targetWeight, goal])

  const bodyOk = bodyCheck.a.ok && bodyCheck.h.ok && bodyCheck.w.ok && bodyCheck.tw.ok && bodyCheck.diff.ok

  /**
   * 输入过程：过滤非法字符（number 输入框在移动端仍可输入 e/E/+/-）。
   */
  function typeNum(raw: string, limit: NumLimit, set: (v: string) => void, field: string) {
    set(sanitizeNumeric(raw, { int: limit.int, decimals: limit.decimals }))
    if (fieldErr[field]) setFieldErr((p) => ({ ...p, [field]: '' }))
  }

  /**
   * 失焦：把越界值夹回边界。若确实发生了纠正，给出一次性说明（避免「数字自己变了」的困惑）。
   */
  function blurNum(raw: string, limit: NumLimit, set: (v: string) => void, field: string) {
    const before = raw.trim()
    const fixed = clampNumeric(raw, limit)
    set(fixed)
    const chk = checkNumber(fixed, limit)
    if (before === '') {
      setFieldErr((p) => ({ ...p, [field]: '' }))
      return
    }
    if (fixed !== before && chk.ok) {
      setFieldErr((p) => ({ ...p, [field]: `${limit.label}已调整为 ${fixed} ${limit.unit}（可填 ${rangeText(limit)}）` }))
      return
    }
    setFieldErr((p) => ({ ...p, [field]: chk.error }))
  }

  const target = useMemo(() => {
    const w = num(weight, 62)
    const tw = goal === 'keep' ? w : num(targetWeight, w)
    const diff = Math.abs(tw - w)
    // 每周减/增 0.5%–1% 体重，最多 0.75kg
    const weeklyRate = goal === 'keep' ? 0 : Math.min(0.75, Math.max(0.25, w * 0.0075))
    return {
      ...calcTarget({
        gender,
        age: num(age, 28),
        heightCm: num(height, 165),
        weightKg: w,
        activity,
        goal,
        weeklyRateKg: weeklyRate,
      }),
      targetWeightKg: tw,
      diffKg: Math.round(diff * 10) / 10,
      weeks: weeklyRate > 0 ? Math.ceil(diff / weeklyRate) : 0,
    }
  }, [gender, age, height, weight, targetWeight, activity, goal])

  const idx = STEPS.indexOf(step)
  const canNext =
    step === 'goal' ||
    (step === 'body' && bodyOk) ||
    step === 'activity' ||
    // barriers 可跳过：不认同任何选项的用户不该被卡在这一步（原先要求至少选 1 项）
    step === 'barriers' ||
    step === 'result'

  function next() {
    const i = STEPS.indexOf(step)
    if (i < STEPS.length - 1) {
      const nxt = STEPS[i + 1]
      setStep(nxt)
      if (nxt === 'result') void requestPlan()
    }
  }

  function back() {
    const i = STEPS.indexOf(step)
    if (i > 0) setStep(STEPS[i - 1])
  }

  function requestPlan() {
    if (!hasAiConsent(null)) {
      setAiConsentOpen(true)
      return
    }
    void loadPlan()
  }

  async function loadPlan() {
    setPlanLoading(true)
    setPlanError('')
    try {
      const res = await generatePlan({
        goal: GOAL_LABELS[goal],
        gender,
        age: num(age, 28),
        heightCm: num(height, 165),
        weightKg: num(weight, 62),
        targetWeightKg: target.targetWeightKg,
        activity: ACTIVITY_LABELS[activity],
        barriers,
        calories: target.calories,
      })
      setPlan(res)
    } catch (e) {
      if (e instanceof LlmFeatureError && e.code === 'pro_required') {
        setPlanError('免费的一次建议已经用过。热量目标仍按公式计算，可以继续。')
      } else if (e instanceof LlmFeatureError && e.code === 'gate_unavailable') {
        setPlanError('AI 服务暂不可用，请稍后重试。热量目标已按公式算好，可以继续。')
      } else {
        setPlanError(errText(e, 'AI 计划生成失败'))
      }
    } finally {
      setPlanLoading(false)
    }
  }

  async function finish() {
    // 防御性门禁：正常流程下「继续」已拦截，此处兜底防止异常路径写入脏数据
    if (!bodyOk) {
      setSaveError('身体数据不合法，请返回上一步检查后再继续')
      return
    }
    setSaving(true)
    setSaveError('')
    try {
      const w = num(weight, 62)
      const saved = await saveProfile({
        nickname,
        gender,
        age: num(age, 28),
        height_cm: num(height, 165),
        start_weight_kg: w,
        current_weight_kg: w,
        target_weight_kg: target.targetWeightKg,
        activity_level: activity,
        goal,
        weekly_rate_kg: goal === 'keep' ? 0 : Math.min(0.75, Math.max(0.25, w * 0.0075)),
        daily_calorie_target: target.calories,
        protein_target_g: target.protein_g,
        carb_target_g: target.carb_g,
        fat_target_g: target.fat_g,
        barriers: barriers.join(','),
        plan_summary: plan ? JSON.stringify(plan) : null,
        onboarded: true,
        // 首次完成引导：当前方案自此刻生效（第 N 天从 1 起算）
        plan_started_at: new Date().toISOString(),
      })
      // 首次完善身体数据 → 一次性新手奖励（发蜜糖积分，不再发识别次数；数据库 UNIQUE 防重复）
      void grantNewbieBonus()
      onDone(saved)
    } catch (e) {
      setSaveError(errText(e, '保存失败，请重试'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="app-shell">
      <div className="onboard-wrap">
        <div className="onboard-top" />
        <div className="onboard-progress">
          {STEPS.map((s, i) => (
            <span key={s} className={i <= idx ? 'done' : ''} />
          ))}
        </div>

        <div className="onboard-body">
          {step === 'goal' && (
            <>
              <h2>你想达成什么？</h2>
              <p className="desc">先定方向，后面所有数字都围绕它来算。</p>
              <div className="option-list">
                {(Object.keys(GOAL_LABELS) as Array<keyof typeof GOAL_LABELS>).map((g) => (
                  <button key={g} className={`option ${goal === g ? 'active' : ''}`} onClick={() => setGoal(g)}>
                    <div>
                      <div className="t">{GOAL_LABELS[g]}</div>
                      <div className="d">
                        {g === 'lose' ? '制造热量缺口，稳步减重' : g === 'keep' ? '维持当前体重与状态' : '增加热量盈余，增肌增重'}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </>
          )}

          {step === 'body' && (
            <>
              <h2>你的身体数据</h2>
              <p className="desc">用于计算基础代谢，数据只存在你的账号里。</p>
              <div className="field">
                <label>性别</label>
                <div className="chips">
                  <button className={`chip ${gender === 'female' ? 'active' : ''}`} onClick={() => setGender('female')}>
                    女
                  </button>
                  <button className={`chip ${gender === 'male' ? 'active' : ''}`} onClick={() => setGender('male')}>
                    男
                  </button>
                </div>
              </div>
              <div className="field">
                <label htmlFor="age">年龄</label>
                <input
                  id="age"
                  type="number"
                  inputMode="numeric"
                  min={AGE_LIMIT.min}
                  max={AGE_LIMIT.max}
                  placeholder="如 28"
                  value={age}
                  onChange={(e) => typeNum(e.target.value, AGE_LIMIT, setAge, 'age')}
                  onBlur={(e) => blurNum(e.target.value, AGE_LIMIT, setAge, 'age')}
                />
                {fieldErr.age && <div className="err">{fieldErr.age}</div>}
              </div>
              <div className="field">
                <label htmlFor="height">身高（cm）</label>
                <input
                  id="height"
                  type="number"
                  inputMode="decimal"
                  min={HEIGHT_LIMIT.min}
                  max={HEIGHT_LIMIT.max}
                  placeholder="如 165"
                  value={height}
                  onChange={(e) => typeNum(e.target.value, HEIGHT_LIMIT, setHeight, 'height')}
                  onBlur={(e) => blurNum(e.target.value, HEIGHT_LIMIT, setHeight, 'height')}
                />
                {fieldErr.height && <div className="err">{fieldErr.height}</div>}
              </div>
              <div className="field">
                <label htmlFor="weight">当前体重（kg）</label>
                <input
                  id="weight"
                  type="number"
                  inputMode="decimal"
                  min={WEIGHT_LIMIT.min}
                  max={WEIGHT_LIMIT.max}
                  placeholder="如 62"
                  value={weight}
                  onChange={(e) => typeNum(e.target.value, WEIGHT_LIMIT, setWeight, 'weight')}
                  onBlur={(e) => blurNum(e.target.value, WEIGHT_LIMIT, setWeight, 'weight')}
                />
                {fieldErr.weight && <div className="err">{fieldErr.weight}</div>}
              </div>
              {goal !== 'keep' && (
                <div className="field">
                  <label htmlFor="tw">目标体重（kg）</label>
                  <input
                    id="tw"
                    type="number"
                    inputMode="decimal"
                    min={WEIGHT_LIMIT.min}
                    max={WEIGHT_LIMIT.max}
                    placeholder="如 55"
                    value={targetWeight}
                    onChange={(e) => typeNum(e.target.value, WEIGHT_LIMIT, setTargetWeight, 'tw')}
                    onBlur={(e) => blurNum(e.target.value, WEIGHT_LIMIT, setTargetWeight, 'tw')}
                  />
                  {fieldErr.tw && <div className="err">{fieldErr.tw}</div>}
                  {!fieldErr.tw && !bodyCheck.diff.ok && <div className="err">{bodyCheck.diff.error}</div>}
                </div>
              )}
              {!bodyOk && (
                <div className="helper" style={{ lineHeight: 1.7 }}>
                  请先填写合法的身体数据：身高 {rangeText(HEIGHT_LIMIT)}、体重 {rangeText(WEIGHT_LIMIT)}、年龄 {rangeText(AGE_LIMIT)}。
                </div>
              )}
            </>
          )}

          {step === 'activity' && (
            <>
              <h2>平时的活动量</h2>
              <p className="desc">这决定了你每天能消耗多少热量。</p>
              <div className="option-list">
                {(Object.keys(ACTIVITY_LABELS) as Array<keyof typeof ACTIVITY_LABELS>).map((a) => (
                  <button key={a} className={`option ${activity === a ? 'active' : ''}`} onClick={() => setActivity(a)}>
                    <div className="t">{ACTIVITY_LABELS[a]}</div>
                  </button>
                ))}
              </div>
            </>
          )}

          {step === 'barriers' && (
            <>
              <h2>什么在拖你后腿？</h2>
              <p className="desc">可多选，也可以直接跳过。AI 会针对这些具体问题给建议。</p>
              <div className="chips" style={{ gap: 10 }}>
                {BARRIERS.map((b) => (
                  <button
                    key={b}
                    className={`chip ${barriers.includes(b) ? 'active' : ''}`}
                    onClick={() =>
                      setBarriers((prev) => (prev.includes(b) ? prev.filter((x) => x !== b) : [...prev, b]))
                    }
                  >
                    {b}
                  </button>
                ))}
              </div>
            </>
          )}

          {step === 'result' && (
            <>
              <h2>你的每日目标</h2>
              {/* 🔴 C3-fix（Guideline 1.4.1）：此处是健康计算的**首次呈现**，出处必须就近可见。
                  公式名单独出现＝Apple 说的「计算无易于查找的引用」，故补原始文献（已核对）。
                  文献串较长，用 desc 的小字样式承载，避免抢占结果数字的视觉权重。 */}
              <p className="desc">
                按 Mifflin-St Jeor 公式结合你的数据算出（Am J Clin Nutr. 1990;51(2):241-247），为估算值。
              </p>

              <div className="card" style={{ textAlign: 'center', padding: '24px 18px' }}>
                <div style={{ fontSize: 12, color: 'var(--ink-3)' }}>每日建议摄入</div>
                <div style={{ fontSize: 40, fontWeight: 600, letterSpacing: -1, margin: '4px 0 2px' }}>
                  {target.calories}
                </div>
                <div style={{ fontSize: 13, color: 'var(--ink-2)' }}>千卡 / 天</div>
                <div style={{ fontSize: 12, color: 'var(--ink-3)', marginTop: 10 }}>
                  基础消耗约 {target.tdee} kcal
                  {target.weeks > 0 && goal === 'lose' && ` · 预计 ${target.weeks} 周减到目标`}
                  {target.weeks > 0 && goal === 'gain' && ` · 预计 ${target.weeks} 周增到目标`}
                </div>
              </div>

              <div className="stat-grid" style={{ marginBottom: 14 }}>
                <div className="stat">
                  <div className="l">蛋白质</div>
                  <div className="v">{target.protein_g}<small>g</small></div>
                </div>
                <div className="stat">
                  <div className="l">碳水</div>
                  <div className="v">{target.carb_g}<small>g</small></div>
                </div>
                <div className="stat">
                  <div className="l">脂肪</div>
                  <div className="v">{target.fat_g}<small>g</small></div>
                </div>
                <div className="stat">
                  <div className="l">{goal === 'keep' ? '维持体重' : '目标体重'}</div>
                  <div className="v">{target.targetWeightKg}<small>kg</small></div>
                </div>
              </div>

              {planLoading && (
                <div className="card">
                  <div className="skeleton" style={{ height: 16, width: '60%', marginBottom: 10 }} />
                  <div className="skeleton" style={{ height: 13, width: '100%', marginBottom: 8 }} />
                  <div className="skeleton" style={{ height: 13, width: '88%' }} />
                </div>
              )}

              {planError && <div className="notice err">{planError}（不影响继续使用）</div>}

              {(planLoading || plan) && (
                <AiLabel inline text="建议可能存在误差，不构成医疗或营养建议。" />
              )}

              {plan && (
                <div className="card">
                  <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 10 }}>{plan.summary}</div>
                  {plan.advice.map((a, i) => (
                    <div key={i} style={{ display: 'flex', gap: 9, fontSize: 13.5, color: 'var(--ink-2)', marginBottom: 8 }}>
                      <span style={{ color: 'var(--honey-dark)', fontWeight: 600 }}>{i + 1}</span>
                      <span>{a}</span>
                    </div>
                  ))}
                </div>
              )}

              {saveError && <div className="notice err">{saveError}</div>}
            </>
          )}
        </div>

        <div className="onboard-foot">
          {idx > 0 && (
            <button className="btn btn-ghost" style={{ flex: '0 0 96px' }} onClick={back} disabled={saving}>
              上一步
            </button>
          )}
          {step !== 'result' ? (
            <button className="btn" onClick={next} disabled={!canNext}>
              继续
            </button>
          ) : (
            <button className="btn" onClick={finish} disabled={saving}>
              {saving ? <span className="spinner" /> : '开始记录'}
            </button>
          )}
        </div>
      </div>
      {aiConsentOpen && (
        <AiConsent
          kind="advice"
          onAgree={() => {
            void grantAiConsent().then(() => {
              setAiConsentOpen(false)
              void loadPlan()
            })
          }}
          onDecline={() => setAiConsentOpen(false)}
        />
      )}
    </div>
  )
}
