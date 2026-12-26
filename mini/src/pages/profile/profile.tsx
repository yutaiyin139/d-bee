/**
 * 我的页（对齐主工程 src/pages/ProfileScreen.tsx）。
 *
 * 差异点（小程序端能力诚实降级）：
 *  - 健康数据源：微信运动门面与主端同形状，真同步待类目资质（诚实降级）
 *  - 体重趋势图：主工程用 SVG LineChart，小程序端以列表形式展示（图表统一在报告页处理）
 *  - 数据导出：走 share.ts 占位（返回「正在接入」提示）
 *  - 会员升级：点「升级」跳 pages/paywall（兑换码解锁；小程序端无内购/微信外支付）
 *
 * 🔴 会员状态副标题**不是**本页自己拼的，而是调 @dbee/shared 的 `memberSubText`，
 *    与主端 ProfileScreen 共用同一个函数（2026-11-03 四端一致性修复，此前本页是一份
 *    残缺副本：缺 lifetime/pro 两个分支、免费档把剩余次数硬编码成 3）。
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { View, Text, Button, Input, Switch, Textarea } from '@tarojs/components'
import Taro, { useDidShow } from '@tarojs/taro'
import { IconCrown, IconDownload, IconTrash } from '../../components/Icons'
import { AppTabBar } from '../../components/AppTabBar'
import {
  listWeightLogs, saveProfile, clearAllRecords, deleteAccount,
  exportAllData, buildMealsCsv,
  getProfile, getEntitlement, getPhotoQuota,
  type Entitlement, type Profile, type WeightLog,
} from '../../lib/api'
import { saveWeightOrKeep } from '../../lib/outboxQueue'
import { ACTIVITY_LABELS, GOAL_LABELS, calcTarget, todayKey } from '../../lib/nutrition'
import { HealthPlanSheet } from '../../components/HealthPlanSheet'
import {
  MY_PAGE_SECTION_GRID, MY_PAGE_SECTION_LIST, MY_PAGE_SECTION_RECORDS,
  MY_PAGE_GRID_ITEMS, MY_PAGE_LIST_ITEMS, MY_PAGE_INVITE_LABEL, MY_PAGE_INVITE_VIEW,
  MY_PAGE_REPORT_ARIA, MY_PAGE_TODAY_TITLE, MY_PAGE_TODAY_HINT, MY_PAGE_TODAY_ARIA,
  MY_PAGE_TODAY_LABELS, MY_PAGE_TODAY_UNITS,
  isVendorConnected,
  DELETE_ACCOUNT_CONFIRM_WARNING,
  HEALTH_CONNECT_FAILED_MSG, HEALTH_DISCONNECTED_MSG, HEALTH_DISCONNECT_FAILED_MSG,
  type MyPageGridKey, type MyPageListKey,
} from '@dbee/shared'
import { buildTodayTarget } from '../../lib/myPage'
import { HealthRecordSheet } from '../../components/HealthRecordSheet'
import { MyFoodSheet } from '../../components/MyFoodSheet'
import { WeekRecipeSheet } from '../../components/WeekRecipeSheet'
import { SmartDeviceSheet } from '../../components/SmartDeviceSheet'
import { RefundRequest } from '../../components/RefundRequest'
import {
  HEALTH_PLAN_CHANGE_WILL, HEALTH_PLAN_CHANGE_WONT,
  HEALTH_PLAN_EDIT_CURRENT_PREFIX, HEALTH_PLAN_EDIT_CONFIRM_TAIL,
  HEALTH_PLAN_EDIT_WILL_PREFIX, HEALTH_PLAN_EDIT_WONT_PREFIX, HEALTH_PLAN_UPDATED_PREFIX,
} from '../../lib/healthPlan'
import {
  AGE_LIMIT, HEIGHT_LIMIT, WEIGHT_LIMIT, STEP_GOAL_LIMIT, NICKNAME_RULE,
  type NumLimit, checkNumber, checkTargetWeightDiff, checkText,
  clampNumeric, firstError, rangeText, sanitizeNumeric,
} from '../../lib/validate'
import { exportJSON, exportText, isExportAvailable, EXPORT_UNAVAILABLE_MESSAGE, EXPORT_EMAIL_FALLBACK } from '../../lib/share'
import { isHealthConnectable, getHealthVendor, connectHealth, disconnectHealth } from '../../lib/health'
import { openPaywall } from '../../lib/upsell'
import { generatePlan, LlmFeatureError } from '../../lib/ai'
import { AiConsent } from '../../components/AiConsent'
import { grantAiConsent, hasAiConsent } from '../../lib/aiConsent'

function readAdvice(raw: string | null | undefined): { summary: string; points: string[] } | null {
  if (!raw) return null
  try {
    const o = JSON.parse(raw) as { summary?: unknown; advice?: unknown }
    const summary = typeof o.summary === 'string' ? o.summary : ''
    const points = Array.isArray(o.advice) ? o.advice.map((x) => String(x)) : []
    if (!summary && points.length === 0) return null
    return { summary, points }
  } catch {
    return null
  }
}
import { openManageSubscriptions } from '../../lib/manageSubscription'
import { HONEY_PRICE } from '../../lib/invite'
import {
  CAPABILITY_NOTES,
  DATA_RIGHTS_NOTES,
  MINI_RECORDING_CAPS,
  isPro,
  PLAN_REGEN_REASON,
  isLifetime,
  memberSubText,
  DEFAULT_STEP_GOAL,
  quotaNotes,
  FEEDBACK_SLA,
} from '@dbee/shared'
import { SITE } from '../../content/legal'
import { submitFeedback } from '../../lib/feedback'
import { TransparencyNotes } from '../../components/TransparencyNotes'
import { LegalLinks } from '../../components/LegalLinks'
import { PhoneBindCard } from '../../components/PhoneBind'
import { signOut } from '../../lib/auth'
import { getNotifyPrefs, setNotifyPrefs, enableCheckinNotify, disableCheckinNotify, enableWaterNotify, disableWaterNotify, isNotifyPushAvailable, NOTIFY_UNAVAILABLE_NOTE } from '../../lib/notifications'
import './profile.scss'
import '../../components/MyPageSheets.scss'

export default function ProfilePage() {
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)

  // 会员状态（2026-11-03 修）：此前注释写「小程序端暂无 entitlements 拉取，先按免费版展示」，
  // pro/lifetime 声明后**从未被赋值** → 付费用户在「我的」页永远看到「免费版」+「升级」按钮，
  // 且剩余拍照次数被硬编码成 3（真实额度可能是 0 或已用完）。四端一致性要求下这是明确 bug。
  // 现照 mini/src/pages/paywall/paywall.tsx 的既有模式拉取权益（coach/report/scan/paywall
  // 四页早就这么做了，只有本页漏掉）。
  const [entitlement, setEntitlement] = useState<Entitlement | null>(null)
  const pro = useMemo(() => isPro(entitlement), [entitlement])
  const [regenBusy, setRegenBusy] = useState(false)
  const [regenErr, setRegenErr] = useState('')
  const [adviceConsentOpen, setAdviceConsentOpen] = useState(false)
  const aiAdvice = useMemo(() => readAdvice(profile?.plan_summary), [profile?.plan_summary])
  const lifetime = useMemo(() => isLifetime(entitlement), [entitlement])
  /**
   * 今日剩余拍照次数。null = 未加载完成、读不到（降级）或 Pro（不限次，无需展示数字）。
   * 🔴 传给 shared `memberSubText` 的降级语义刻意**比主端保守**，且这是对的：
   *      · 主端 getPhotoQuota 在 row 为 null 时返回满额 FREE_DAILY_AI（展示乐观值）
   *      · mini getPhotoQuota 失败时返回 { totalRemaining: 0, degraded: true }（fail-closed）
   *    mini 是 P0-B 之后才补的 fail-closed 实现（见 lib/api.ts:618 注释），比主端更严格。
   *    故 degraded 时传 null，让 memberSubText 输出「暂时读不到」而非编一个数字 ——
   *    宁可少显示，不可显示与真实额度不符的次数（用户可能据此以为还能拍照，实际会被拒）。
   */
  const [aiRemaining, setAiRemaining] = useState<number | null>(null)
  const [quotaDegraded, setQuotaDegraded] = useState(false)

  /** useDidShow 首次触发跳过标记（见下方 useDidShow 注释） */
  const shownOnce = useRef(false)

  // 身体数据编辑
  const [editing, setEditing] = useState(false)
  // 体重管理方案：单态 Sheet（只读 profile.goal）；改目标确认写库后自动回到新目标态
  const [planOpen, setPlanOpen] = useState(false)

  async function regenerateAdvice() {
    if (!profile) return
    if (!pro) {
      void openPaywall(PLAN_REGEN_REASON)
      return
    }
    if (!hasAiConsent(profile)) {
      setAdviceConsentOpen(true)
      return
    }
    const calories = profile.daily_calorie_target
    const age = profile.age
    if (!calories || !age) {
      setRegenErr('请先补全身高、体重和目标，再生成建议')
      return
    }
    const level = (profile.activity_level ?? 'light') as keyof typeof ACTIVITY_LABELS
    const goalKey = (profile.goal ?? 'lose') as keyof typeof GOAL_LABELS
    setRegenBusy(true)
    setRegenErr('')
    try {
      const res = await generatePlan({
        goal: GOAL_LABELS[goalKey],
        gender: profile.gender ?? 'female',
        age,
        heightCm: profile.height_cm ?? 165,
        weightKg: profile.current_weight_kg ?? profile.start_weight_kg ?? 60,
        targetWeightKg: profile.target_weight_kg ?? profile.current_weight_kg ?? 60,
        activity: ACTIVITY_LABELS[level] ?? level,
        barriers: profile.barriers ? profile.barriers.split(',').filter(Boolean) : [],
        calories,
      })
      const saved = await saveProfile({ plan_summary: JSON.stringify(res) })
      setProfile(saved)
    } catch (e) {
      if (e instanceof LlmFeatureError && e.code === 'pro_required') void openPaywall(PLAN_REGEN_REASON)
      else if (e instanceof LlmFeatureError && e.code === 'gate_unavailable') setRegenErr('AI 服务暂不可用，请稍后重试')
      else setRegenErr(e instanceof Error ? e.message : '生成建议失败，请稍后重试')
    } finally {
      setRegenBusy(false)
    }
  }
  const [planUpdated, setPlanUpdated] = useState('')
  const [barriers] = useState<string[]>([])

  // 数据与隐私
  const [exporting, setExporting] = useState(false)
  const [feedbackText, setFeedbackText] = useState('')
  // 反馈提交：直接打网关（2026-12-13 起不再「复制到剪贴板、让用户自己发邮件」）
  const [feedbackSending, setFeedbackSending] = useState(false)
  const [confirmClear, setConfirmClear] = useState(false)
  const [clearing, setClearing] = useState(false)
  const [dataMsg, setDataMsg] = useState('')
  const [dataErr, setDataErr] = useState('')

  // 注销账号（两步确认）
  const [confirmDeleteAcct, setConfirmDeleteAcct] = useState(false)
  const [deletingAcct, setDeletingAcct] = useState(false)
  // 退出登录（两步确认）
  const [confirmSignOut, setConfirmSignOut] = useState(false)

  // 体重打卡
  const [weights, setWeights] = useState<WeightLog[]>([])
  const [weightInput, setWeightInput] = useState('')
  const [weightMsg, setWeightMsg] = useState('')

  // 通知提醒偏好（本地 kv）；P0.7 首帧默认关，随后由 useEffect 读 kv 覆盖（老用户已存 '1' 仍显示为开）
  const [notifCheckin, setNotifCheckin] = useState(false)
  const [notifWater, setNotifWater] = useState(false)
  useEffect(() => {
    void getNotifyPrefs().then((p) => {
      setNotifCheckin(p.checkin)
      setNotifWater(p.water)
    })
  }, [])

  async function toggleNotif(kind: 'checkin' | 'water', enabled: boolean) {
    if (kind === 'checkin') {
      setNotifCheckin(enabled)
      if (enabled) await enableCheckinNotify()
      else await disableCheckinNotify()
    } else {
      setNotifWater(enabled)
      if (enabled) await enableWaterNotify()
      else await disableWaterNotify()
    }
  }
  const [weightErr, setWeightErr] = useState('')
  const [savingWeight, setSavingWeight] = useState(false)

  // 编辑表单
  const [nickname, setNickname] = useState('')
  const [gender, setGender] = useState<'male' | 'female'>('female')
  const [age, setAge] = useState('28')
  const [height, setHeight] = useState('165')
  const [weight, setWeight] = useState('62')
  const [targetWeight, setTargetWeight] = useState('55')
  const [stepGoal, setStepGoal] = useState(String(DEFAULT_STEP_GOAL))
  const [healthMsg, setHealthMsg] = useState('')
  const [healthBusy, setHealthBusy] = useState(false)
  // 🔴 连接成功后由 connectHealth() 返回值直填，立即刷新弹层步数（见 handleConnectHealth）
  const [healthSteps, setHealthSteps] = useState<number | null>(null)

  // 健康数据源状态机（严格对齐主端 ProfileScreen:76-137 / 578-604）
  const healthVendor = useMemo(() => getHealthVendor(), [])
  // WX-4 防串台：按来源判定，iPhone App 连 Apple 健康后这里不显示「微信运动已连接」
  const healthConnected = isVendorConnected(profile?.health_connected, profile?.health_vendor, 'werun')

  async function handleConnectHealth() {
    if (healthBusy) return
    setHealthBusy(true)
    try {
      const r = await connectHealth()
      setHealthMsg(r.message)
      if (r.ok) {
        setProfile((p) => (p ? { ...p, health_connected: true, health_vendor: 'werun' } : p))
        // 🔴 2026-11-18 用户实测反馈修复：连接成功后今日步数不刷新。
        //   connectHealth() 本来就已解密拿到当天步数，旧版只把它写进 message 文案，
        //   数值没流到 UI → 弹层仍显示旧值/0，用户以为「连上了但没同步」。
        //   现在直接回传给 SmartDeviceSheet，立即刷新，不依赖缓存回读时序。
        setHealthSteps(typeof r.steps === 'number' ? r.steps : null)
      }
    } catch {
      setHealthMsg(HEALTH_CONNECT_FAILED_MSG)
    } finally {
      setHealthBusy(false)
    }
  }

  async function handleDisconnectHealth() {
    if (healthBusy) return
    setHealthBusy(true)
    try {
      await disconnectHealth()
      setProfile((p) => (p ? { ...p, health_connected: false, health_vendor: null } : p))
      setHealthMsg(HEALTH_DISCONNECTED_MSG)
      // 解除连接后清掉展示值，避免继续显示上一份步数（disconnectHealth 已清缓存）
      setHealthSteps(null)
    } catch {
      setHealthMsg(HEALTH_DISCONNECT_FAILED_MSG)
    } finally {
      setHealthBusy(false)
    }
  }
  const [activity, setActivity] = useState<keyof typeof ACTIVITY_LABELS>('light')
  const [goal, setGoal] = useState<'lose' | 'keep' | 'gain'>('lose')
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')
  const [fieldErr, setFieldErr] = useState<Record<string, string>>({})

  const todayTarget = useMemo(() => buildTodayTarget(profile), [profile])
  // 四个新弹层共用一个状态：少一个状态就少一处分叉，四端更易对齐
  const [activeSheet, setActiveSheet] = useState<'record' | 'food' | 'week' | 'device' | null>(null)

  const load = async () => {
    setLoading(true)
    try {
      const p = await getProfile()
      setProfile(p)
      if (p) {
        setNickname(p.nickname ?? '')
        setGender(p.gender ?? 'female')
        setAge(String(p.age ?? 28))
        setHeight(String(p.height_cm ?? 165))
        setWeight(String(p.current_weight_kg ?? 62))
        setTargetWeight(String(p.target_weight_kg ?? 55))
        setStepGoal(String(p.step_goal ?? DEFAULT_STEP_GOAL))
        setActivity((p.activity_level as keyof typeof ACTIVITY_LABELS) ?? 'light')
        setGoal(p.goal ?? 'lose')
        setWeightInput(String(p.current_weight_kg ?? ''))
      }
      setWeights(await listWeightLogs(30))
    } catch {
      /* 静默 */
    } finally {
      setLoading(false)
    }
    // 权益与额度**刻意放在 try/catch 之外**：它们各自有独立的失败降级
    // （权益读不到按免费档、额度读不到不谎报数字），不应因为读权益失败
    // 就让上面的体重记录也一起丢掉，反之亦然。
    await loadEntitlement()
  }

  /**
   * 拉取会员权益 + 今日剩余额度。
   *
   * 🔴 为什么单独抽出来：`useDidShow` 也要调它。profile 用 `navigateTo` 打开付费墙，
   *    兑换成功后 `navigateBack` 回来时本页**仍在页面栈里**，`useEffect` 不会重跑 ——
   *    不加 useDidShow 的话，用户兑换成功了却还看到「免费版 + 升级按钮」。
   *    这与 index.tsx:200 的 useDidShow 刷新登录态是同一类小程序生命周期坑。
   */
  async function loadEntitlement() {
    try {
      const ent = await getEntitlement()
      setEntitlement(ent)
      // Pro/终身不限拍照次数，不必再查额度（与主端 plan.tsx:80-85 同一处置）
      if (isPro(ent)) {
        setAiRemaining(null)
        setQuotaDegraded(false)
        return
      }
    } catch {
      // 读不到权益不阻塞使用，按免费档展示（对齐主端 plan.tsx:86-89）
      setEntitlement(null)
    }
    try {
      const q = await getPhotoQuota()
      setQuotaDegraded(q.degraded === true)
      setAiRemaining(q.degraded ? null : Math.max(0, q.totalRemaining))
    } catch {
      setQuotaDegraded(true)
      setAiRemaining(null)
    }
  }

  useEffect(() => {
    void load()
  }, [])

  /**
   * 回到本页时刷新会员状态与额度。
   *
   * 场景：本页「升级」按钮用 navigateTo 打开付费墙，用户兑换成功后 navigateBack 回来，
   * 本页仍在栈中、useEffect 不重跑 —— 不刷新的话会一直显示「免费版 + 升级」。
   *
   * 🔴 Taro 的 useDidShow **首次进入也会触发**，会与上面的 useEffect 重复发请求，
   *    故用 ref 跳过第一次（只刷权益/额度，不重跑整个 load()：体重记录等不必重拉）。
   */
  useDidShow(() => {
    if (!shownOnce.current) {
      shownOnce.current = true
      return
    }
    void loadEntitlement()
  })

  const num = (v: string, fb: number) => {
    const n = Number(v)
    return Number.isFinite(n) && n > 0 ? n : fb
  }

  function typeNum(raw: string, limit: NumLimit, set: (v: string) => void, field: string) {
    set(sanitizeNumeric(raw, { int: limit.int, decimals: limit.decimals }))
    if (fieldErr[field]) setFieldErr((p) => ({ ...p, [field]: '' }))
  }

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

  function validateBody(): string {
    const a = checkNumber(age, AGE_LIMIT)
    const h = checkNumber(height, HEIGHT_LIMIT)
    const w = checkNumber(weight, WEIGHT_LIMIT)
    const tw = goal === 'keep' ? { ok: true, value: w.value, error: '' } : checkNumber(targetWeight, WEIGHT_LIMIT)
    const sg = checkNumber(stepGoal, STEP_GOAL_LIMIT)
    const diff = goal === 'keep' ? { ok: true, error: '' } : checkTargetWeightDiff(tw.value, w.value)
    const nick = nickname.trim() === '' ? { ok: true, error: '' } : checkText(nickname, NICKNAME_RULE)
    setFieldErr({
      age: a.error, height: h.error, weight: w.error, tw: tw.error || diff.error, nick: nick.error, stepGoal: sg.error,
    })
    return firstError(a.error, h.error, w.error, tw.error, diff.error, nick.error, sg.error)
  }

  async function submitBody() {
    const vErr = validateBody()
    if (vErr) { setErr(vErr); return }
    setSaving(true)
    setErr('')
    try {
      const w = num(weight, 62)
      const tw = goal === 'keep' ? w : num(targetWeight, w)
      const weeklyRate = goal === 'keep' ? 0 : Math.min(0.75, Math.max(0.25, w * 0.0075))
      const t = calcTarget({ gender, age: num(age, 28), heightCm: num(height, 165), weightKg: w, activity, goal, weeklyRateKg: weeklyRate })
      const saved = await saveProfile({
        nickname: nickname.trim() || null, gender,
        age: num(age, 28), height_cm: num(height, 165),
        current_weight_kg: w, target_weight_kg: tw,
        activity_level: activity, goal, weekly_rate_kg: weeklyRate,
        daily_calorie_target: t.calories, protein_target_g: t.protein_g,
        carb_target_g: t.carb_g, fat_target_g: t.fat_g,
        step_goal: num(stepGoal, DEFAULT_STEP_GOAL),
        // 仅改目标时重置方案起始日；仅改身高/体重/活动量不重置（第 N 天连续）
        ...(profile?.goal !== goal ? { plan_started_at: new Date().toISOString() } : {}),
      })
      setProfile(saved)
      setWeightInput(String(w))
      setEditing(false)
      // 确认后自动回到体重管理方案：profile 已更新，Sheet 以新目标态重渲染
      setPlanOpen(true)
      setPlanUpdated(`${HEALTH_PLAN_UPDATED_PREFIX}${GOAL_LABELS[saved.goal ?? goal]}`)
    } catch (e) {
      setErr(e instanceof Error ? e.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  async function submitWeight() {
    const chk = checkNumber(weightInput, WEIGHT_LIMIT)
    if (!chk.ok || chk.value == null) {
      setWeightErr(chk.error || `请输入 ${rangeText(WEIGHT_LIMIT)} 之间的体重`)
      return
    }
    const w = chk.value
    setWeightErr('')
    setWeightMsg('')
    setSavingWeight(true)
    try {
      const date = todayKey()
      const kept = await saveWeightOrKeep(date, w)
      if (kept === 'kept') {
        setWeightMsg('已留在这台设备上，联网后自动上传。')
        return
      }
      const saved = await saveProfile({ current_weight_kg: w })
      setProfile(saved)
      setWeights(await listWeightLogs(30))
      setWeightMsg('已记录今天的体重')
    } catch (e) {
      setWeightErr(e instanceof Error ? e.message : '记录失败')
    } finally {
      setSavingWeight(false)
    }
  }

  /**
   * 数据导出门控：对齐主端 ProfileScreen:646/664「非 Pro → 提示并拉付费墙」。
   * 🔴 2026-11-15 导出已在小程序端实装（share.ts 的 isExportAvailable=true）。
   *    非 Pro 提示里仍**保留** PIPL 第 45 条邮箱兜底路径（EXPORT_EMAIL_FALLBACK）——
   *    数据复制权是法定权利，不能因为补了 Pro 门控就把这条权利入口藏掉；付费墙只拦
   *    「App 内一键导出」这个便利功能。isExportAvailable 分支保留作防御：若真机实测
   *    微信拒收某格式把它翻回 false，这里会自动退回诚实提示，不发无效网络请求。
   */
  function guardExport(): boolean {
    if (!pro) {
      setDataMsg(`数据导出是 Pro 功能，升级后可随时打包带走全部记录。${EXPORT_EMAIL_FALLBACK}`)
      void openPaywall('数据导出是 Pro 功能，升级后可随时打包带走全部记录。')
      return false
    }
    if (!isExportAvailable) {
      setDataMsg(EXPORT_UNAVAILABLE_MESSAGE)
      return false
    }
    return true
  }

  async function doExport() {
    setDataErr('')
    setDataMsg('')
    // 🔴 导出未实装时**不发网络请求**：exportAllData() 会拉全量数据再被占位丢弃，
    //   白跑一次请求还显示「导出中…」转圈，属「可见但不可用」误导（P2-A）。
    if (!guardExport()) return
    setExporting(true)
    try {
      const bundle = await exportAllData()
      const res = await exportJSON(bundle, `d-bee-export-${todayKey()}.json`, { title: 'D-Bee 数据导出', text: '这是你在 D-Bee 里记录的全部数据。' })
      setDataMsg(res.message)
    } catch (e) {
      setDataErr(e instanceof Error ? e.message : '导出失败')
    } finally {
      setExporting(false)
    }
  }

  async function doExportCsv() {
    setDataErr('')
    setDataMsg('')
    if (!guardExport()) return
    setExporting(true)
    try {
      const meals = (await exportAllData()).meal_entries
      if (meals.length === 0) {
        setDataMsg('还没有任何饮食记录，先去记一餐吧。')
        return
      }
      const csv = buildMealsCsv(meals)
      const res = await exportText(csv, `d-bee-饮食记录-${todayKey()}.csv`, 'text/csv;charset=utf-8')
      setDataMsg(res.message)
    } catch (e) {
      setDataErr(e instanceof Error ? e.message : '导出失败')
    } finally {
      setExporting(false)
    }
  }

  async function doClear() {
    setClearing(true)
    setDataErr('')
    setDataMsg('')
    try {
      await clearAllRecords()
      setWeights(await listWeightLogs(30))
      setConfirmClear(false)
      setDataMsg('已清空全部饮食、体重、饮水与运动记录。账号与身体档案保留。')
    } catch (e) {
      setDataErr(e instanceof Error ? e.message : '清空失败')
    } finally {
      setClearing(false)
    }
  }

  /**
   * 永久注销账号（2026-11-08 对齐主工程 A-5 整改）。
   * 此前是降级实现：只清 4 张记录表 + 清空档案字段 + 登出，`app_users` 身份行仍在，
   * 用户重新登录即可复活账号。现改调 `deleteAccount()` → 0045 RPC，服务端事务内
   * 删净 17 张业务表 + 身份行。成功后🔴**只**清本地会话，绝不能再调
   * `clearAllRecords()` / `saveProfile()`（后者会重建 profiles = 账号复活）。
   * 失败时保持登录态如实报错，不假装已注销。
   */
  async function doDeleteAccount() {
    setDeletingAcct(true)
    setDataErr('')
    setDataMsg('')
    try {
      await deleteAccount()
      setConfirmDeleteAcct(false)
      await doSignOut()
    } catch (e) {
      setDataErr(e instanceof Error ? e.message : '注销失败，请重试')
    } finally {
      setDeletingAcct(false)
    }
  }

  async function doSignOut() {
    try {
      await signOut()
      Taro.reLaunch({ url: '/pages/index/index' })
    } catch {
      Taro.reLaunch({ url: '/pages/index/index' })
    }
  }

  function goInvite() {
    Taro.navigateTo({ url: '/pages/invite/invite' })
  }

  function goRecipes() {
    Taro.navigateTo({ url: '/pages/recipes/recipes' })
  }

  function goLeaderboard() {
    Taro.navigateTo({ url: '/pages/leaderboard/leaderboard' })
  }

  /** 宫格 4 项：全部复用既有入口，零新建页面 / 零新建状态 */
  function openGrid(key: MyPageGridKey) {
    if (key === 'personal') setEditing(true)
    else if (key === 'honey') goInvite()
    else if (key === 'food') setActiveSheet('food')
    else setActiveSheet('device')
  }

  /** 列表 4 项：第 4 项是报告页的深链，不是另一个功能 */
  function openList(key: MyPageListKey) {
    if (key === 'plan') { setPlanUpdated(''); setPlanOpen(true) }
    else if (key === 'record') setActiveSheet('record')
    else if (key === 'week') setActiveSheet('week')
    else Taro.navigateTo({ url: '/pages/report/report' })
  }

  /**
   * 会员状态卡片的副标题。2026-11-03 修：此前 mini 本页只有三个分支且免费档把剩余
   * 拍照次数**硬编码成 3**，兑换码与有效期两条信息完全缺失；现已改为调 shared 的
   * `memberSubText`，与主端 src/pages/ProfileScreen.tsx **同一个函数**（不是两份对齐的副本）。
   *
   * 🔴 额度降级时传 null 让 shared 输出「暂时读不到」，刻意比主端更保守：
   *    mini 的 getPhotoQuota 失败时返回 degraded=true，此时显示任何数字都是谎报
   *    （用户会据此以为还能拍照，实际会在识别时被 fail-closed 拒绝）。
   *    主端该路径返回满额 FREE_DAILY_AI，是 P0-B 之前的旧语义。
   *    这个差异是有意保留的端能力差异，**不要「为了一致」改回满额**。
   */
  const memberSub = useMemo(
    () => memberSubText(entitlement, quotaDegraded ? null : aiRemaining),
    [entitlement, aiRemaining, quotaDegraded],
  )

  if (loading) {
    return <View className='page'><View className='skeleton' style={{ height: 200 }} /></View>
  }

  return (
    <View className='page profile'>
      <View className='hero' style={{ display: 'flex', alignItems: 'center', gap: 24 }}>
        <View aria-hidden='true' style={{ width: 88, height: 88, borderRadius: 99, background: '#fdf1da', color: '#96600a', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 36, flexShrink: 0 }}>
          <Text>{(profile?.nickname || '蜂').slice(0, 1)}</Text>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text className='hero-title'>{profile?.nickname || '自律蜜蜂用户'}</Text>
          <Text className='mp-muted'>自律蜜蜂</Text>
        </View>
        <Text className='chip'>{GOAL_LABELS[profile?.goal ?? 'lose']}</Text>
      </View>

      {/* 会员状态 */}
      <View className={`member-card ${pro ? 'is-pro' : ''}`}>
        <View className='member-left'>
          <IconCrown color={pro ? '#6b4a08' : '#6b655c'} size={20} />
          <View className='member-text'>
            <Text className='member-title'>{lifetime ? 'D-Bee 终身会员' : pro ? 'D-Bee Pro' : '免费版'}</Text>
            <Text className='member-sub'>{memberSub}</Text>
          </View>
        </View>
        {!lifetime && (
          <Button className='member-btn' onClick={() => void openPaywall()}>
            {pro ? '续费升级' : '升级'}
          </Button>
        )}
      </View>

      <PhoneBindCard />

      {/* 收敛 1：账户区只承担邀请动作，积分余额与明细归宫格「蜜糖积分」 */}
      <View className='card' onClick={goInvite}>
        <View className='list-line'>
          <View style={{ display: 'flex', alignItems: 'center' }}>
            <View className='mp-dot' />
            <Text className='line-label'>{MY_PAGE_INVITE_LABEL}</Text>
          </View>
          <Text className='line-val'>
            {MY_PAGE_INVITE_VIEW} <Text className='arrow'>›</Text>
          </Text>
        </View>
      </View>

      <View className='section-title'><Text>{MY_PAGE_SECTION_GRID}</Text></View>
      <View className='mp-grid4' style={{ marginBottom: 28 }}>
        {MY_PAGE_GRID_ITEMS.map((item) => (
          <View key={item.key} className='mp-grid-item' aria-label={item.label} onClick={() => openGrid(item.key)}>
            <Text>{item.label}</Text>
          </View>
        ))}
      </View>

      <View className='section-title'><Text>{MY_PAGE_SECTION_LIST}</Text></View>
      <View className='card'>
        {MY_PAGE_LIST_ITEMS.map((item) => (
          <View
            key={item.key}
            className='list-line'
            aria-label={item.key === 'report' ? MY_PAGE_REPORT_ARIA : item.label}
            onClick={() => openList(item.key)}
          >
            <View style={{ display: 'flex', alignItems: 'center' }}>
              {item.key === 'report' ? <View className='mp-dot' /> : null}
              <Text className='line-label'>{item.label}</Text>
            </View>
            <Text className='line-val'>
              {item.key === 'plan' ? GOAL_LABELS[profile?.goal ?? 'lose'] : ''}
              <Text className='arrow'> {item.arrow}</Text>
            </Text>
          </View>
        ))}
      </View>

      <View className='section-title'><Text>{MY_PAGE_SECTION_RECORDS}</Text></View>
      <View className='card' aria-label={MY_PAGE_TODAY_ARIA} onClick={() => { setPlanUpdated(''); setPlanOpen(true) }}>
        <View className='list-line'>
          <View style={{ display: 'flex', alignItems: 'center' }}>
            <View className='mp-dot' />
            <Text className='line-label'>{MY_PAGE_TODAY_TITLE}</Text>
          </View>
          <Text className='hint'>{MY_PAGE_TODAY_HINT}</Text>
        </View>
        <View className='stat-grid' style={{ padding: '0 12px 12px', margin: 0 }}>
          <View className='stat'>
            <Text className='stat-l'>{MY_PAGE_TODAY_LABELS.calories}</Text>
            <Text className='stat-v'>{todayTarget.calories}<Text className='stat-unit'>{MY_PAGE_TODAY_UNITS.kcal}</Text></Text>
          </View>
          <View className='stat'>
            <Text className='stat-l'>{MY_PAGE_TODAY_LABELS.weight}</Text>
            <Text className='stat-v'>{todayTarget.weight}<Text className='stat-unit'>{MY_PAGE_TODAY_UNITS.kg}</Text></Text>
          </View>
          <View className='stat'>
            <Text className='stat-l'>{MY_PAGE_TODAY_LABELS.protein}</Text>
            <Text className='stat-v'>{todayTarget.protein}<Text className='stat-unit'>{MY_PAGE_TODAY_UNITS.g}</Text></Text>
          </View>
          <View className='stat'>
            <Text className='stat-l'>{MY_PAGE_TODAY_LABELS.carbFat}</Text>
            <View className='stat-v stat-v--pair'>
              <Text className='stat-pair'>{todayTarget.carb}<Text className='stat-unit'>g</Text></Text>
              <Text className='stat-sep'>/</Text>
              <Text className='stat-pair'>{todayTarget.fat}<Text className='stat-unit'>g</Text></Text>
            </View>
          </View>
        </View>
      </View>

      {/* mini 端既有独立入口：全部保留，收进记录与设置区，不删功能 */}
      <View className='card'>
        <View className='list-line' onClick={() => {
          void openManageSubscriptions().then((ok) => {
            if (!ok) Taro.showToast({ title: '暂时打不开会员与订阅，请稍后重试', icon: 'none' })
          })
        }}>
          <Text className='line-label'>👑 会员与订阅</Text>
          <Text className='line-val'>管理权益 <Text className='arrow'>›</Text></Text>
        </View>
        <View className='list-line' onClick={goRecipes}>
          <Text className='line-label'>🍱 我的食谱</Text>
          <Text className='line-val'>一键复记常吃的一餐 <Text className='arrow'>›</Text></Text>
        </View>
        <View className='list-line' onClick={goLeaderboard}>
          <Text className='line-label'>🏆 自律榜单</Text>
          <Text className='line-val'>看看大家坚持了多久 <Text className='arrow'>›</Text></Text>
        </View>
      </View>

      {/* 体重打卡 */}
      <View className='section-title'><Text>体重打卡</Text></View>
      <View className='card'>
        <View className='weight-row'>
          <Input
            type='digit'
            value={weightInput}
            onInput={(e) => { setWeightInput(sanitizeNumeric(e.detail.value, { decimals: WEIGHT_LIMIT.decimals })); setWeightErr('') }}
            onBlur={(e) => setWeightInput(clampNumeric(e.detail.value, WEIGHT_LIMIT))}
            className='weight-input'
            placeholder='今天的体重（kg）'
          />
          <Button className='btn' onClick={() => void submitWeight()} disabled={savingWeight}>
            {savingWeight ? '记录中…' : '记录'}
          </Button>
        </View>
        {weightErr ? <View className='notice err'><Text>{weightErr}</Text></View> : null}
        {weightMsg ? <View className='notice ok'><Text>{weightMsg}</Text></View> : null}

        {weights.length > 0 ? (
          <View className='weight-list'>
            {weights.slice(0, 8).map((w) => (
              <View key={w.id ?? w.log_date} className='list-line'>
                <Text className='weight-date'>{w.log_date}</Text>
                <Text className='line-val'>{w.weight_kg} kg</Text>
              </View>
            ))}
          </View>
        ) : null}
      </View>

      {barriers.length > 0 ? (
        <>
          <View className='section-title'><Text>你在意的问题</Text></View>
          <View className='card'>
            <View className='chips'>
              {barriers.map((b) => <Text key={b} className='chip'>{b}</Text>)}
            </View>
          </View>
        </>
      ) : null}

      {isHealthConnectable() ? (
        <>
          <View className='section-title'><Text>健康数据源</Text></View>
          <View className='card'>
            {/* 对齐主端 ProfileScreen:578-604：连接 / 已连接重连 / 解除连接 / 状态提示 */}
            <View className='list-line' onClick={() => void handleConnectHealth()}>
              <View className='line-label-wrap'>
                <Text className='line-label'>{healthVendor.label}</Text>
              </View>
              <Text className='line-val'>
                {healthBusy ? '处理中…' : healthConnected ? '已连接 · 点击重新授权' : healthVendor.canSync ? '连接' : '查看'}
                <Text className='arrow'>›</Text>
              </Text>
            </View>
            {healthConnected ? (
              <View className='list-line' onClick={() => void handleDisconnectHealth()}>
                <View className='line-label-wrap'>
                  <Text className='line-label'>解除连接</Text>
                </View>
                <Text className='arrow'>›</Text>
              </View>
            ) : null}
            {healthMsg ? <Text className='hint'>{healthMsg}</Text> : null}
            <Text className='hint'>{healthVendor.tip}</Text>
          </View>
        </>
      ) : null}

      {/* 通知提醒 */}
      <View className='section-title'><Text>通知提醒</Text></View>
      <View className='card'>
        <View className='list-line'>
          <View className='line-label-wrap'>
            <Text className='line-label'>每日打卡提醒</Text>
          </View>
          <Switch
            checked={notifCheckin}
            color='#F2A93B'
            onChange={(e) => void toggleNotif('checkin', e.detail.value)}
          />
        </View>
        <View className='list-line list-line-noborder'>
          <View className='line-label-wrap'>
            <Text className='line-label'>饮水提醒</Text>
          </View>
          <Switch
            checked={notifWater}
            color='#F2A93B'
            onChange={(e) => void toggleNotif('water', e.detail.value)}
          />
        </View>
        {/* 🔴 2026-11-15：订阅消息未接入前如实告知「只存偏好、不会推送」。
            对齐主端 ProfileScreen:689 的思路（宁可不显示假开关，也不让用户点了没反应）；
            此处按用户拍板选「保留开关 + 加说明」—— 偏好本身对未来接入有意义，
            删掉反而丢了用户意图。isNotifyPushAvailable 变 true（模板 ID 回填）后本行自动消失。 */}
        {!isNotifyPushAvailable ? (
          <View className='card-note'>
            <Text className='hint'>{NOTIFY_UNAVAILABLE_NOTE}</Text>
          </View>
        ) : null}
      </View>

      <View className='section-title'><Text>意见反馈</Text></View>
      <View className='card'>
        <Textarea
          value={feedbackText}
          maxlength={500}
          placeholder='记录、会员或使用上哪里不顺手'
          onInput={(ev) => setFeedbackText(ev.detail.value)}
        />
        <Text className='helper'>{FEEDBACK_SLA}</Text>
        <Button
          className='btn'
          disabled={!feedbackText.trim() || feedbackSending}
          loading={feedbackSending}
          onClick={() => {
            void (async () => {
              const text = feedbackText.trim()
              if (!text || feedbackSending) return
              setFeedbackSending(true)
              try {
                const res = await submitFeedback(text)
                if (res.ok) {
                  setFeedbackText('')
                  void Taro.showToast({ title: res.message, icon: 'none', duration: 2600 })
                } else {
                  void Taro.showToast({ title: res.message, icon: 'none', duration: 2600 })
                }
              } finally {
                setFeedbackSending(false)
              }
            })()
          }}
        >
          {feedbackSending ? '提交中…' : '提交反馈'}
        </Button>
        <Text className='helper'>会直接发给 {SITE.contactEmail}，你不需要自己发邮件。</Text>
      </View>

      {/* 数据与隐私 */}
      <View className='section-title'><Text>数据与隐私</Text></View>
      <View className='card'>
        {/* 🔴 P2-A + 11-08 四端对齐：非 Pro 显示「Pro ›」并在点击时拉付费墙
            （与主端 ProfileScreen 一致）；Pro 且导出未实装时置灰 + 「即将上线」角标，
            与 legal.ts §五口径一致。刻意**不禁用点击** —— 点下去仍会给出「可通过邮箱
            申请副本」的提示，那是 PIPL 第 45 条复制权的真实兜底路径，不能因补了
            Pro 门控反而把这条权利入口藏掉。 */}
        <View className={pro && !isExportAvailable ? 'list-line list-line-muted' : 'list-line'} onClick={() => void doExport()}>
          <View className='line-label-wrap'>
            <IconDownload size={16} />
            <Text className='line-label'>导出全部数据（JSON）</Text>
          </View>
          {!pro
            ? <Text className='line-val'>Pro <Text className='arrow'>›</Text></Text>
            : isExportAvailable
              ? <Text className='line-val'>{exporting ? '导出中…' : '导出'}</Text>
              : <Text className='line-badge'>即将上线</Text>}
        </View>
        <View className={pro && !isExportAvailable ? 'list-line list-line-muted' : 'list-line'} onClick={() => void doExportCsv()}>
          <View className='line-label-wrap'>
            <IconDownload size={16} />
            <Text className='line-label'>导出饮食记录（CSV）</Text>
          </View>
          {!pro
            ? <Text className='line-val'>Pro <Text className='arrow'>›</Text></Text>
            : isExportAvailable
              ? <Text className='line-val'>{exporting ? '导出中…' : '导出'}</Text>
              : <Text className='line-badge'>即将上线</Text>}
        </View>
        <View className='list-line' onClick={() => !confirmClear && setConfirmClear(true)}>
          <View className='line-label-wrap'>
            <IconTrash size={16} />
            <Text className='line-label'>清空全部记录</Text>
          </View>
          <Text className='line-val'>
            {confirmClear ? (
              <View className='confirm-row'>
                <Button className='btn-text danger' onClick={() => void doClear()} disabled={clearing}>
                  {clearing ? '清空中…' : '确认清空'}
                </Button>
                <Button className='btn-text' onClick={() => setConfirmClear(false)}>取消</Button>
              </View>
            ) : (
              <Text>饮食 / 体重 / 饮水 / 运动 <Text className='arrow'>›</Text></Text>
            )}
          </Text>
        </View>
        {confirmClear ? (
          <View className='helper danger'><Text>⚠️ 将删除你的全部记录且不可恢复（账号与身体数据保留）。再点一次「确认清空」执行。</Text></View>
        ) : null}
        {dataMsg ? <View className='notice ok'><Text>{dataMsg}</Text></View> : null}
        {dataErr ? <View className='notice err'><Text>{dataErr}</Text></View> : null}
      </View>

      {/* 退出登录 */}
      {confirmSignOut ? (
        <View className='signout-row'>
          <Button className='btn btn-ghost' onClick={() => setConfirmSignOut(false)}>取消</Button>
          <Button className='btn btn-ghost danger-btn' onClick={() => void doSignOut()}>确认退出</Button>
        </View>
      ) : (
        <Button className='btn btn-ghost signout-btn' onClick={() => setConfirmSignOut(true)}>退出登录</Button>
      )}

      {/* 账号管理 */}
      <View className='section-title' style={{ marginTop: 24 }}><Text>账号管理</Text></View>
      <View className='card'>
        <View className='list-line' onClick={() => setConfirmDeleteAcct(true)}>
          <View className='line-label-wrap'>
            <IconTrash size={16} color='#d05c4e' />
            <Text className='line-label danger-text'>注销账号</Text>
          </View>
          <Text className='line-val'>
            {confirmDeleteAcct ? (
              <View className='confirm-row'>
                <Button className='btn-text danger' onClick={() => void doDeleteAccount()} disabled={deletingAcct}>
                  {deletingAcct ? '注销中…' : '确认注销'}
                </Button>
                <Button className='btn-text' onClick={() => setConfirmDeleteAcct(false)}>取消</Button>
              </View>
            ) : (
              <Text className='arrow'>›</Text>
            )}
          </Text>
        </View>
        {confirmDeleteAcct ? (
          <View className='helper danger'><Text>{DELETE_ACCOUNT_CONFIRM_WARNING}</Text></View>
        ) : null}
        <RefundRequest honeyUndoAllowed={pro} onRefunded={() => { void loadEntitlement() }} />
      </View>

      {/* P1.6 数据权与退款 / P1.4 已有能力 / P1.5 次数规则：与主端共用 @dbee/shared 文案真源。
          🔴 额度文案用 MINI_RECORDING_CAPS（本端不读包装营养表）。 */}
      <TransparencyNotes title='你的数据与退款' notes={DATA_RIGHTS_NOTES} />
      <TransparencyNotes title='这些能力怎么算' notes={CAPABILITY_NOTES} />
      <TransparencyNotes title='次数怎么算' notes={quotaNotes(MINI_RECORDING_CAPS)} />

      <LegalLinks footer />

      <View className='bottom-space' />

      {/* 身体数据编辑弹层 */}
      {editing ? (
        <View className='sheet-mask' onClick={() => setEditing(false)}>
          <View className='sheet-panel' onClick={(e) => e.stopPropagation()}>
            <View className='sheet-head'>
              <Text className='sheet-title'>身体数据与目标</Text>
              <Text className='sheet-close' onClick={() => setEditing(false)}>×</Text>
            </View>
            <View className='sheet-body'>
              {err ? <View className='notice err'><Text>{err}</Text></View> : null}

              <View className='field'>
                <Text className='field-label'>昵称</Text>
                <Input
                  value={nickname}
                  maxlength={NICKNAME_RULE.max}
                  onInput={(e) => { setNickname(e.detail.value); if (fieldErr.nick) setFieldErr((p) => ({ ...p, nick: '' })) }}
                  placeholder='怎么称呼你'
                  className='field-input'
                />
                {fieldErr.nick ? <Text className='field-err'>{fieldErr.nick}</Text> : null}
              </View>

              <View className='field'>
                <Text className='field-label'>目标</Text>
                <View className='chips'>
                  {(Object.keys(GOAL_LABELS) as Array<keyof typeof GOAL_LABELS>).map((g) => (
                    <Button key={g} className={`chip ${goal === g ? 'active' : ''}`} onClick={() => setGoal(g)}>{GOAL_LABELS[g]}</Button>
                  ))}
                </View>
              </View>

              <View className='field'>
                <Text className='field-label'>性别</Text>
                <View className='chips'>
                  <Button className={`chip ${gender === 'female' ? 'active' : ''}`} onClick={() => setGender('female')}>女</Button>
                  <Button className={`chip ${gender === 'male' ? 'active' : ''}`} onClick={() => setGender('male')}>男</Button>
                </View>
              </View>

              <View className='field'>
                <Text className='field-label'>年龄</Text>
                <Input
                  type='number'
                  value={age}
                  onInput={(e) => typeNum(e.detail.value, AGE_LIMIT, setAge, 'age')}
                  onBlur={(e) => blurNum(e.detail.value, AGE_LIMIT, setAge, 'age')}
                  className='field-input'
                />
                {fieldErr.age ? <Text className='field-err'>{fieldErr.age}</Text> : null}
              </View>

              <View className='field'>
                <Text className='field-label'>身高（cm）</Text>
                <Input
                  type='digit'
                  value={height}
                  onInput={(e) => typeNum(e.detail.value, HEIGHT_LIMIT, setHeight, 'height')}
                  onBlur={(e) => blurNum(e.detail.value, HEIGHT_LIMIT, setHeight, 'height')}
                  className='field-input'
                />
                {fieldErr.height ? <Text className='field-err'>{fieldErr.height}</Text> : null}
              </View>

              <View className='field'>
                <Text className='field-label'>当前体重（kg）</Text>
                <Input
                  type='digit'
                  value={weight}
                  onInput={(e) => typeNum(e.detail.value, WEIGHT_LIMIT, setWeight, 'weight')}
                  onBlur={(e) => blurNum(e.detail.value, WEIGHT_LIMIT, setWeight, 'weight')}
                  className='field-input'
                />
                {fieldErr.weight ? <Text className='field-err'>{fieldErr.weight}</Text> : null}
              </View>

              {goal !== 'keep' ? (
                <View className='field'>
                  <Text className='field-label'>目标体重（kg）</Text>
                  <Input
                    type='digit'
                    value={targetWeight}
                    onInput={(e) => typeNum(e.detail.value, WEIGHT_LIMIT, setTargetWeight, 'tw')}
                    onBlur={(e) => blurNum(e.detail.value, WEIGHT_LIMIT, setTargetWeight, 'tw')}
                    className='field-input'
                  />
                  {fieldErr.tw ? <Text className='field-err'>{fieldErr.tw}</Text> : null}
                </View>
              ) : null}

              <View className='field'>
                <Text className='field-label'>活动水平</Text>
                <View className='chips'>
                  {(Object.keys(ACTIVITY_LABELS) as Array<keyof typeof ACTIVITY_LABELS>).map((a) => (
                    <Button key={a} className={`chip ${activity === a ? 'active' : ''}`} onClick={() => setActivity(a)}>{ACTIVITY_LABELS[a].split('，')[0]}</Button>
                  ))}
                </View>
              </View>

              <View className='field'>
                <Text className='field-label'>每日步数目标</Text>
                <Input
                  type='number'
                  value={stepGoal}
                  onInput={(e) => typeNum(e.detail.value, STEP_GOAL_LIMIT, setStepGoal, 'stepGoal')}
                  onBlur={(e) => blurNum(e.detail.value, STEP_GOAL_LIMIT, setStepGoal, 'stepGoal')}
                  className='field-input'
                />
                {fieldErr.stepGoal ? <Text className='field-err'>{fieldErr.stepGoal}</Text> : null}
              </View>

              <Text className='helper'>{HEALTH_PLAN_EDIT_CURRENT_PREFIX}{GOAL_LABELS[profile?.goal ?? 'lose']}{HEALTH_PLAN_EDIT_CONFIRM_TAIL}</Text>
              <Text className='helper'>{HEALTH_PLAN_EDIT_WILL_PREFIX}{HEALTH_PLAN_CHANGE_WILL}</Text>
              <Text className='helper'>{HEALTH_PLAN_EDIT_WONT_PREFIX}{HEALTH_PLAN_CHANGE_WONT}</Text>
              <Text className='helper'>保存后会按新数据重新计算每日热量与营养素目标。历史记录不会被改动。</Text>
              <Button className='btn' onClick={() => void submitBody()} disabled={saving}>
                {saving ? '保存中…' : '保存并重新计算'}
              </Button>
            </View>
          </View>
        </View>
      ) : null}

      {adviceConsentOpen ? (
        <AiConsent
          kind='advice'
          onAgree={async () => {
            await grantAiConsent(profile)
            setAdviceConsentOpen(false)
            void regenerateAdvice()
          }}
          onDecline={() => setAdviceConsentOpen(false)}
        />
      ) : null}

      {planOpen && profile ? (
        <HealthPlanSheet
          profile={profile}
          mode='normal'
          updatedLabel={planUpdated}
          aiAdvice={aiAdvice}
          regenerating={regenBusy}
          adviceError={regenErr}
          onRegenerateAdvice={() => void regenerateAdvice()}
          onClose={() => { setPlanOpen(false); setPlanUpdated('') }}
          onChangeGoal={() => { setPlanOpen(false); setPlanUpdated(''); setEditing(true) }}
        />
      ) : null}

      {activeSheet === 'record' && profile ? <HealthRecordSheet profile={profile} onClose={() => setActiveSheet(null)} /> : null}
      {activeSheet === 'food' ? <MyFoodSheet onClose={() => setActiveSheet(null)} /> : null}
      {activeSheet === 'week' ? <WeekRecipeSheet onClose={() => setActiveSheet(null)} /> : null}
      {activeSheet === 'device' && profile ? (
        <SmartDeviceSheet
          onClose={() => setActiveSheet(null)}
          connected={!!healthConnected}
          connectable={isHealthConnectable()}
          vendorLabel={healthVendor.label}
          vendorKey={healthVendor.vendor}
          steps={healthSteps}
          weightKg={profile.current_weight_kg}
          heightCm={profile.height_cm}
          onConnect={() => void handleConnectHealth()}
          onDisconnect={() => void handleDisconnectHealth()}
        />
      ) : null}
      <View style={{ height: '120px' }} />
      <AppTabBar active='me' />
    </View>
  )
}
