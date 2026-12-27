import { useEffect, useMemo, useState } from 'react'
import { Sheet } from '../components/Sheet'
import { SiteFooter } from '../components/SiteFooter'
import { LineChart } from '../components/Charts'
import { SITE, type DocId } from '../content/legal'
import { submitFeedback } from '../lib/feedbackClient'
import { IconCrown, IconDownload, IconRun, IconTrash } from '../components/Icons'
import {
  buildMealsCsv,
  clearAllRecords,
  deleteAccount,
  exportAllData,
  listWeightLogs,
  saveProfile,
} from '../lib/api'
import { saveWeightOrKeep } from '../lib/outboxQueue'
import { CAPABILITY_NOTES, DATA_RIGHTS_NOTES, FEEDBACK_SLA, FULL_RECORDING_CAPS, memberSubText, quotaNotes } from '../lib/entitlement'
import { TransparencyNotes } from '../components/TransparencyNotes'
import {
  ACTIVITY_LABELS,
  GOAL_LABELS,
  calcTarget,
  todayKey,
} from '../lib/nutrition'
import { usePlan } from '../state/plan'
import { exportJSON, exportText } from '../lib/share'
import { connectHealth, disconnectHealth, getHealthVendor, healthConnectInstallOffered, isHealthConnectable, isHealthConnectAvailable, openHealthConnect, probeHealthConnectAvailability } from '../lib/health'
import { isAndroid } from '../lib/platform'
import { onActivateKey } from '../lib/a11y'
import { getNotifyPrefs, setNotifyPrefs, syncLocalNotifications, isNotificationsSupported, getNotificationPermission } from '../lib/notifications'
import {
  AGE_LIMIT,
  HEIGHT_LIMIT,
  NICKNAME_RULE,
  WEIGHT_LIMIT,
  STEP_GOAL_LIMIT,
  type NumLimit,
  checkNumber,
  checkTargetWeightDiff,
  checkText,
  clampNumeric,
  firstError,
  rangeText,
  sanitizeNumeric,
} from '../lib/validate'
import type { Profile, WeightLog } from '../types'
import { InviteCenter } from './InviteCenter'
import { RefundRequest } from '../components/RefundRequest'
import { errText } from '../lib/errmsg'
import { generatePlan, LlmFeatureError } from '../lib/ai'
import { AiConsent } from '../components/AiConsent'
import { grantAiConsent, hasAiConsent } from '../lib/aiConsent'
import { PLAN_REGEN_REASON } from '../lib/entitlement'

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
import { HealthPlanSheet } from '../components/HealthPlanSheet'
import { HEALTH_PLAN_CHANGE_WILL, HEALTH_PLAN_CHANGE_WONT, HEALTH_PLAN_EDIT_CURRENT_PREFIX, HEALTH_PLAN_EDIT_CONFIRM_TAIL, HEALTH_PLAN_EDIT_WILL_PREFIX, HEALTH_PLAN_EDIT_WONT_PREFIX, HEALTH_PLAN_UPDATED_PREFIX } from '../lib/healthPlan'
import {
  MY_PAGE_SECTION_GRID, MY_PAGE_SECTION_LIST, MY_PAGE_SECTION_RECORDS,
  MY_PAGE_GRID_ITEMS, MY_PAGE_GRID_ITEMS_IOS, MY_PAGE_LIST_ITEMS, MY_PAGE_INVITE_LABEL, MY_PAGE_INVITE_VIEW,
  MY_PAGE_REPORT_ARIA, MY_PAGE_TODAY_TITLE, MY_PAGE_TODAY_HINT, MY_PAGE_TODAY_ARIA,
  MY_PAGE_TODAY_LABELS, MY_PAGE_TODAY_UNITS,
  isVendorConnected, healthVendorToDb, weightChangeText,
  DELETE_ACCOUNT_CONFIRM_WARNING, FEEDBACK_SUBMITTED_MSG,
  HEALTH_CONNECT_FAILED_MSG, HEALTH_DISCONNECTED_MSG, HEALTH_DISCONNECT_FAILED_MSG,
  type MyPageGridKey, type MyPageListKey,
} from '@dbee/shared'
import { buildTodayTarget } from '../lib/myPage'
import { HealthRecordSheet } from '../components/HealthRecordSheet'
import { MyFoodSheet } from '../components/MyFoodSheet'
import { WeekRecipeSheet } from '../components/WeekRecipeSheet'
import { SmartDeviceSheet } from '../components/SmartDeviceSheet'

/**
 * 🔴 构建期平台分叉的宫格数组（2026-12-22 · Guideline 2.1 整改）。
 * iOS 上第 4 项 label 为「健康数据源」，其余三端为「智能设备」。
 * 用**与字面量直接比较**（不先赋值给变量），rollup 折叠后只保留一侧、
 * 另一侧的 import 被摇掉。key 全平台相同（都是 device），分发分支零改动。
 */
const GRID_ITEMS = __TARGET_PLATFORM__ === 'ios' ? MY_PAGE_GRID_ITEMS_IOS : MY_PAGE_GRID_ITEMS

interface ProfileScreenProps {
  profile: Profile
  account: string
  onOpenLegal: (id: DocId) => void
  onProfileChanged: (p: Profile) => void
  onSignOut: () => void
  onOpenReport: () => void
}

export function ProfileScreen({ profile, account, onOpenLegal, onProfileChanged, onSignOut, onOpenReport }: ProfileScreenProps) {
  const { pro, lifetime, aiRemaining, openPaywall, entitlement, refresh } = usePlan()
  // 「我的」页每次进入都重读会员状态。订阅成功后如果只靠登录时那一次读取，
  // 用户回到本页仍可能看到旧的免费版或旧的「有效期至」。
  useEffect(() => {
    void refresh().catch(() => {})
  }, [refresh])
  const [regenBusy, setRegenBusy] = useState(false)
  const [regenErr, setRegenErr] = useState('')
  const [adviceConsentOpen, setAdviceConsentOpen] = useState(false)
  const aiAdvice = useMemo(() => readAdvice(profile.plan_summary), [profile.plan_summary])
  const todayTarget = useMemo(() => buildTodayTarget(profile), [profile])
  // 四个新弹层共用一个状态：少一个状态就少一处分叉，四端更易对齐
  const [activeSheet, setActiveSheet] = useState<'record' | 'food' | 'week' | 'device' | null>(null)
  const [editing, setEditing] = useState(false)
  // 体重管理方案：单态 Sheet（只读 profile.goal）；改目标确认写库后自动回到新目标态
  const [planOpen, setPlanOpen] = useState(false)

  async function regenerateAdvice() {
    if (!pro) {
      openPaywall(PLAN_REGEN_REASON)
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
      onProfileChanged(saved)
    } catch (e) {
      if (e instanceof LlmFeatureError && e.code === 'pro_required') openPaywall(PLAN_REGEN_REASON)
      else if (e instanceof LlmFeatureError && e.code === 'gate_unavailable') setRegenErr('AI 服务暂不可用，请稍后重试')
      else setRegenErr(errText(e, '生成建议失败，请稍后重试'))
    } finally {
      setRegenBusy(false)
    }
  }
  const [planUpdated, setPlanUpdated] = useState('')
  const [barriers] = useState<string[]>(() => (profile.barriers ? profile.barriers.split(',') : []))

  // 数据与隐私
  const [exporting, setExporting] = useState(false)
  const [feedbackText, setFeedbackText] = useState('')
  // 反馈提交：直接打网关（2026-12-13 起不再走 mailto —— WKWebView/WebView 里
  // mailto 常无响应，用户写完还得自己找邮箱发送）
  const [feedbackSending, setFeedbackSending] = useState(false)
  const [feedbackMsg, setFeedbackMsg] = useState('')
  const [feedbackErr, setFeedbackErr] = useState('')
  const [confirmClear, setConfirmClear] = useState(false)
  const [clearing, setClearing] = useState(false)
  const [dataMsg, setDataMsg] = useState('')
  const [dataErr, setDataErr] = useState('')

  // 注销账号（Apple 5.1.1(v) 合规入口）：两步确认
  const [confirmDeleteAcct, setConfirmDeleteAcct] = useState(false)
  const [deletingAcct, setDeletingAcct] = useState(false)
  // 退出登录与「清空记录 / 注销账号」保持同一标准：两步确认，防误触登出
  const [confirmSignOut, setConfirmSignOut] = useState(false)

  // 健康数据源（可重连 / 可解除连接；连接意图存云端 profiles.health_connected）
  // HC probe 时序：Health Connect 可用性是异步跨进程探测，缓存未热时 getHealthVendor()
  // 读到保守 false。挂载时 probe 一次，完成后置 hcReady 触发 useMemo 重算。
  // 非 Android 恒不触发（零开销）；probe 幂等且结果缓存，重复挂载不重复打跨进程查询。
  const [hcEpoch, setHcEpoch] = useState(0)
  useEffect(() => {
    if (!isAndroid()) return
    let alive = true
    const bump = () => {
      void probeHealthConnectAvailability(true).then(() => {
        if (alive) setHcEpoch((n) => n + 1)
      })
    }
    bump()
    const onVisible = () => {
      if (document.visibilityState === 'visible') bump()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      alive = false
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])
  const healthVendor = useMemo(() => getHealthVendor(), [hcEpoch])
  // WX-4 防串台：按来源判定（反向：小程序连了微信运动后，本端不误显示 Apple 已连接）
  const healthConnected = useMemo(() => {
    if (!profile) return false
    const expect = healthVendorToDb(healthVendor.vendor)
    if (!expect) return profile.health_connected === true // Web 等无来源端退布尔
    return isVendorConnected(profile.health_connected, profile.health_vendor, expect)
  }, [profile, healthVendor.vendor])

  // 通知提醒偏好（本地 kv）；P0.7 首帧默认关，随后由 useEffect 读 kv 覆盖（老用户已存 '1' 仍显示为开）
  const [notifCheckin, setNotifCheckin] = useState(false)
  const [notifWater, setNotifWater] = useState(false)
  // 原生包未装 LocalNotifications 插件（或 Web 端）→ 隐藏整个区块，
  // 不显示点了没反应的假开关
  const notifSupported = useMemo(() => isNotificationsSupported(), [])
  const [notifDenied, setNotifDenied] = useState(false)
  useEffect(() => {
    void getNotifyPrefs().then((p) => {
      setNotifCheckin(p.checkin)
      setNotifWater(p.water)
    })
    if (notifSupported) {
      void getNotificationPermission().then((perm) => setNotifDenied(perm === 'denied'))
    }
  }, [notifSupported])

  async function toggleNotif(kind: 'checkin' | 'water', enabled: boolean) {
    if (kind === 'checkin') setNotifCheckin(enabled)
    else setNotifWater(enabled)
    await setNotifyPrefs(kind, enabled)
    // syncLocalNotifications 内部「先取消全部 → 再按开关排程」，
    // 全关时只取消不排程，无需在这里单独调 cancel
    const res = await syncLocalNotifications()
    setNotifDenied(res.reason === 'denied')
  }

  // 步数为 0 时的排查引导，按机型给对应路径（苹果走系统设置，华为/小米走各自健康 App，
  // Health Connect 走系统「健康连接」应用；default 兜底 iOS 文案）
  // 🔴 华为/小米分支**不得出现厂商品牌字样**：华为《HUAWEI Health 授权使用规范》把
  //   「在入口或提示消息中显示 Huawei / 华为运动健康 等字样」列为资质申请**驳回理由**
  //   （Incorrect Brand Icon Usage）。未获授权前用品牌名，将来申报 Health Kit 会被这条卡住。
  //   同时这两条原文案还在教用户「去厂商健康 App 登录并同步」—— 而该通道恒返回 not_ready、
  //   同步过来也读不到，属**不可执行的错误引导**（2026-11-18 华为 P40 实测）。
  const healthHint = useMemo(() => {
    // 🔴 构建期门（2026-12-22 · Guideline 2.3.10）：huawei/xiaomi/health_connect 三个分支
    //   的文案含「Health Connect」「Google Play」等安卓侧英文专名，扫描器（check-ios-binary.mjs
    //   的 `Health\s*Connect` / `Google\s*Play`）大小写不敏感命中，iOS 包里出现即拒审。
    //   运行时 iOS 上 healthVendor.vendor 恒为 'apple'（brand.ts 安卓识别块已折叠），
    //   这三条 case 走不到——但**字符串照样打进二进制**，必须构建期消除（铁律 #13）。
    //   写法纪律见 src/globals.d.ts。iOS 构建下只剩 default 那条 Apple 健康路径文案。
    if (__TARGET_PLATFORM__ === 'ios') {
      return '步数一直为 0？到 iOS「设置 > 健康 > 数据访问权限 > 自律蜜蜂」确认已勾选步数与活动能量。'
    }
    switch (healthVendor.vendor) {
      case 'huawei':
        return '本机型暂不支持自动同步步数：没有 Health Connect（该系统组件依赖 Google Play 服务），厂商健康数据接口仍在申请资质。请手动记录运动，数据同样计入热量缺口。'
      case 'xiaomi':
        return '本机未检测到 Health Connect，厂商健康数据接口仍在申请资质，暂不支持自动同步步数。请手动记录运动，数据同样计入热量缺口。'
      case 'health_connect':
        return '步数一直为 0？到系统「健康连接（Health Connect）」> 应用权限 > 自律蜜蜂，确认已授权步数与活动能量，且穿戴/健康类 App 正在向其写入数据。'
      default:
        return '步数一直为 0？到 iOS「设置 > 健康 > 数据访问权限 > 自律蜜蜂」确认已勾选步数与活动能量。'
    }
  }, [healthVendor.vendor])
  const [healthTip, setHealthTip] = useState('')
  const [healthBusy, setHealthBusy] = useState(false)
  async function handleConnectHealth() {
    if (healthBusy) return
    setHealthBusy(true)
    try {
      const res = await connectHealth()
      if (res.message) setHealthTip(res.message)
      if (res.ok) {
        onProfileChanged({
          ...profile, health_connected: true, health_connected_at: new Date().toISOString(),
          health_vendor: healthVendorToDb(healthVendor.vendor),
        })
      }
    } catch {
      setHealthTip(HEALTH_CONNECT_FAILED_MSG)
    } finally {
      setHealthBusy(false)
    }
  }
  async function handleDisconnectHealth() {
    if (healthBusy) return
    setHealthBusy(true)
    try {
      await disconnectHealth()
      onProfileChanged({ ...profile, health_connected: false, health_connected_at: null, health_vendor: null })
      setHealthTip(HEALTH_DISCONNECTED_MSG)
    } catch {
      setHealthTip(HEALTH_DISCONNECT_FAILED_MSG)
    } finally {
      setHealthBusy(false)
    }
  }

  // 蜜糖积分中心
  const [inviteOpen, setInviteOpen] = useState(false)

  /** 宫格 4 项：全部复用既有入口，零新建页面 / 零新建状态 */
  function openGrid(key: MyPageGridKey) {
    if (key === 'personal') setEditing(true)
    else if (key === 'honey') setInviteOpen(true)
    else if (key === 'food') setActiveSheet('food')
    else setActiveSheet('device')
  }

  /** 列表 4 项：第 4 项是报告 tab 的深链，不是另一个功能 */
  function openList(key: MyPageListKey) {
    if (key === 'plan') { setPlanUpdated(''); setPlanOpen(true) }
    else if (key === 'record') setActiveSheet('record')
    else if (key === 'week') setActiveSheet('week')
    else onOpenReport()
  }

  // 收敛项标记：6px 琥珀点必须同时配文字说明，不靠颜色单独传达信息
  const convergeDot = <span aria-hidden="true" style={{ width: 6, height: 6, borderRadius: 99, background: 'var(--honey)', flexShrink: 0 }} />

  const [weights, setWeights] = useState<WeightLog[]>([])
  const [weightInput, setWeightInput] = useState(String(profile.current_weight_kg ?? ''))
  const [weightMsg, setWeightMsg] = useState('')
  const [weightErr, setWeightErr] = useState('')
  const [savingWeight, setSavingWeight] = useState(false)

  // 体重趋势：把降序列表反转成升序给折线图，目标体重作参考线
  const weightPoints = useMemo(
    () =>
      weights
        .slice()
        .reverse()
        .map((w) => ({ label: w.log_date.slice(5), value: Number(w.weight_kg) || 0 })),
    [weights],
  )

  // 减重里程碑：当前体重 vs 起始体重
  const weightMilestone = useMemo(() => {
    const text = weightChangeText(profile.start_weight_kg, profile.current_weight_kg)
    if (!text) return null
    return { text, good: text.startsWith('已减重') }
  }, [profile.start_weight_kg, profile.current_weight_kg])

  // 身体数据编辑
  const [nickname, setNickname] = useState(profile.nickname ?? '')
  const [gender, setGender] = useState<'male' | 'female'>(profile.gender ?? 'female')
  const [age, setAge] = useState(String(profile.age ?? 28))
  const [height, setHeight] = useState(String(profile.height_cm ?? 165))
  const [weight, setWeight] = useState(String(profile.current_weight_kg ?? 62))
  const [targetWeight, setTargetWeight] = useState(String(profile.target_weight_kg ?? 55))
  const [stepGoal, setStepGoal] = useState(String(profile.step_goal ?? 6000))
  const [activity, setActivity] = useState<keyof typeof ACTIVITY_LABELS>(
    (profile.activity_level as keyof typeof ACTIVITY_LABELS) ?? 'light',
  )
  const [goal, setGoal] = useState<'lose' | 'keep' | 'gain'>(profile.goal ?? 'lose')
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')
  /** 身体数据字段的行内校验提示 */
  const [fieldErr, setFieldErr] = useState<Record<string, string>>({})

  useEffect(() => {
    void (async () => {
      try {
        setWeights(await listWeightLogs(30))
      } catch {
        /* 静默：体重列表失败不阻塞页面 */
      }
    })()
  }, [])

  const num = (v: string, fb: number) => {
    const n = Number(v)
    return Number.isFinite(n) && n > 0 ? n : fb
  }

  /** 输入过程：过滤非法字符 */
  function typeNum(raw: string, limit: NumLimit, set: (v: string) => void, field: string) {
    set(sanitizeNumeric(raw, { int: limit.int, decimals: limit.decimals }))
    if (fieldErr[field]) setFieldErr((p) => ({ ...p, [field]: '' }))
  }

  /** 失焦：夹回边界，并在发生纠正时说明原因 */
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

  /** 校验身体数据表单，写回行内提示并返回第一条错误 */
  function validateBody(): string {
    const a = checkNumber(age, AGE_LIMIT)
    const h = checkNumber(height, HEIGHT_LIMIT)
    const w = checkNumber(weight, WEIGHT_LIMIT)
    const tw = goal === 'keep' ? { ok: true, value: w.value, error: '' } : checkNumber(targetWeight, WEIGHT_LIMIT)
    const sg = checkNumber(stepGoal, STEP_GOAL_LIMIT)
    const diff = goal === 'keep' ? { ok: true, error: '' } : checkTargetWeightDiff(tw.value, w.value)
    // 昵称允许留空（云端存 null），只在填了内容时校验长度
    const nick = nickname.trim() === '' ? { ok: true, error: '' } : checkText(nickname, NICKNAME_RULE)
    setFieldErr({
      age: a.error,
      height: h.error,
      weight: w.error,
      tw: tw.error || diff.error,
      nick: nick.error,
      stepGoal: sg.error,
    })
    return firstError(a.error, h.error, w.error, tw.error, diff.error, nick.error, sg.error)
  }

  async function submitBody() {
    const vErr = validateBody()
    if (vErr) {
      setErr(vErr)
      return
    }
    setSaving(true)
    setErr('')
    try {
      const w = num(weight, 62)
      const tw = goal === 'keep' ? w : num(targetWeight, w)
      const weeklyRate = goal === 'keep' ? 0 : Math.min(0.75, Math.max(0.25, w * 0.0075))
      const t = calcTarget({
        gender,
        age: num(age, 28),
        heightCm: num(height, 165),
        weightKg: w,
        activity,
        goal,
        weeklyRateKg: weeklyRate,
      })
      const saved = await saveProfile({
        nickname: nickname.trim() || null,
        gender,
        age: num(age, 28),
        height_cm: num(height, 165),
        current_weight_kg: w,
        target_weight_kg: tw,
        activity_level: activity,
        goal,
        weekly_rate_kg: weeklyRate,
        daily_calorie_target: t.calories,
        protein_target_g: t.protein_g,
        carb_target_g: t.carb_g,
        fat_target_g: t.fat_g,
        step_goal: num(stepGoal, 6000),
        // 仅改目标时重置方案起始日；仅改身高/体重/活动量不重置（第 N 天连续）
        ...(profile.goal !== goal ? { plan_started_at: new Date().toISOString() } : {}),
      })
      onProfileChanged(saved)
      setEditing(false)
      // 确认后自动回到体重管理方案：父级 profile 已更新，Sheet 以新目标态重渲染
      setPlanOpen(true)
      setPlanUpdated(`${HEALTH_PLAN_UPDATED_PREFIX}${GOAL_LABELS[saved.goal ?? goal]}`)
    } catch (e) {
      setErr(errText(e, '保存失败'))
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
      onProfileChanged(saved)
      setWeights(await listWeightLogs(30))
      setWeightMsg('已记录今天的体重')
    } catch (e) {
      setWeightErr(errText(e, '记录失败'))
    } finally {
      setSavingWeight(false)
    }
  }

  /**
   * 提交意见反馈：网关落库 + 代发客服邮箱。
   * 成功后清空输入并提示「已收到」；失败保留原文，避免用户白写一遍。
   */
  async function sendFeedback() {
    const text = feedbackText.trim()
    if (!text || feedbackSending) return
    setFeedbackSending(true)
    setFeedbackMsg('')
    setFeedbackErr('')
    try {
      const res = await submitFeedback(text)
      if (res.ok) {
        setFeedbackText('')
        // 与 FEEDBACK_SLA 的口径一致：2 个工作日内回复
        setFeedbackMsg(FEEDBACK_SUBMITTED_MSG)
      } else {
        setFeedbackErr(res.message)
      }
    } catch (e) {
      setFeedbackErr(errText(e, '提交失败，请稍后重试'))
    } finally {
      setFeedbackSending(false)
    }
  }

  async function doExport() {
    setExporting(true)
    setDataErr('')
    setDataMsg('')
    try {
      const bundle = await exportAllData()
      // 导出通道由 lib/share 决定：Web 走浏览器下载，原生走 Filesystem + 分享面板
      const res = await exportJSON(bundle, `d-bee-export-${todayKey()}.json`, {
        title: 'D-Bee 数据导出',
        text: '这是你在 D-Bee 里记录的全部数据。',
      })
      setDataMsg(res.message)
    } catch (e) {
      setDataErr(errText(e, '导出失败'))
    } finally {
      setExporting(false)
    }
  }

  /** 饮食记录 CSV 导出：供用户用 Excel 做营养结构综合分析（自律茄子坑 3 的补位） */
  async function doExportCsv() {
    setExporting(true)
    setDataErr('')
    setDataMsg('')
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
      setDataErr(errText(e, '导出失败'))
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
      setDataErr(errText(e, '清空失败'))
    } finally {
      setClearing(false)
    }
  }

  /**
   * 注销账号（真删号，Apple Guideline 5.1.1(v)）。
   *
   * 2026-11-07 整改前这里是**降级实现**：只 `clearAllRecords()` + 清空档案字段 +
   * 登出 + 提示「彻底注销请联系客服」，身份行仍在库里，用户甚至能用同一手机号
   * 重新登录。云库时期 SDK 无 deleteUser 尚可解释；切自建 PG 后网关同样没有删号
   * 端点，转客服不满足 Apple 5.1.1(v) 的「App 内删除账号」要求。
   *
   * 现在改为调用 `deleteAccount()` → 0045 SECURITY DEFINER RPC，在数据库事务内
   * 删除 17 张业务表 + `app_users` 身份行。成功后**只** `onSignOut()` 清本地会话：
   * 🔴 绝不能再调 `clearAllRecords()` / `saveProfile()` —— 后者会 INSERT 一条新的
   * `profiles` 档案，等于把刚删掉的账号又重建回来（护栏 9 专门守这一点）。
   *
   * 失败时保持登录态并如实报错（不假装已注销），由用户决定是否重试。
   */
  async function doDeleteAccount() {
    setDeletingAcct(true)
    setDataErr('')
    setDataMsg('')
    try {
      await deleteAccount()
      setConfirmDeleteAcct(false)
      onSignOut()
    } catch (e) {
      setDataErr(errText(e, '注销失败，请重试'))
    } finally {
      setDeletingAcct(false)
    }
  }

  return (
    <div className="page">
      <div className="page-top" />
      <div className="hero" style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <div aria-hidden="true" style={{ width: 44, height: 44, borderRadius: 99, background: 'var(--honey-soft)', color: 'var(--honey-dark)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 18, flexShrink: 0 }}>
          {(profile.nickname || '蜂').slice(0, 1)}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <h1 style={{ margin: 0 }}>{profile.nickname || '自律蜜蜂用户'}</h1>
          <p style={{ margin: 0 }}>{account}</p>
        </div>
        <span className="chip" style={{ flexShrink: 0 }}>{GOAL_LABELS[profile.goal ?? 'lose']}</span>
      </div>

      {/* 会员状态 */}
      <div className={`member-card ${pro ? 'is-pro' : ''}`}>
        <div className="member-left">
          <IconCrown color={pro ? '#6b4a08' : 'var(--ink-2)'} size={20} />
          <div>
            <div className="member-title">
              {lifetime ? 'D-Bee 终身会员' : pro ? 'D-Bee Pro' : '免费版'}
            </div>
            <div className="member-sub">
              {/* 2026-11-03 四端一致性：四分支文案下沉到 shared memberSubText，
                  与小程序端「我的」页共用同一实现（此前两端各写一份且已分叉）。
                  主端 aiRemaining 非 Pro 时恒为数字，输出与下沉前逐字一致。 */}
              {memberSubText(entitlement, aiRemaining)}
            </div>
          </div>
        </div>
        {!lifetime && (
          <button className="member-btn" onClick={() => openPaywall()}>
            {pro ? '续费升级' : '升级'}
          </button>
        )}
      </div>

      {/* 收敛 1：账户区只承担邀请动作，积分余额与明细归宫格「蜜糖积分」 */}
      <div className="card" style={{ marginBottom: 14, cursor: 'pointer' }} onClick={() => setInviteOpen(true)} onKeyDown={onActivateKey(() => setInviteOpen(true))} role="button" tabIndex={0}>
        <div className="list-line">
          <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {convergeDot} {MY_PAGE_INVITE_LABEL}
          </span>
          <span className="val">
            {MY_PAGE_INVITE_VIEW}
            <span className="arrow" style={{ marginLeft: 6 }}>›</span>
          </span>
        </div>
      </div>

      <div className="section-title">{MY_PAGE_SECTION_GRID}</div>
      <div className="card" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 8, padding: 12, marginBottom: 14 }}>
        {GRID_ITEMS.map((item) => (
          <div
            key={item.key}
            role="button"
            tabIndex={0}
            aria-label={item.label}
            onClick={() => openGrid(item.key)}
            onKeyDown={onActivateKey(() => openGrid(item.key))}
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 56, borderRadius: 8, background: 'var(--bg-2)', fontSize: 12, cursor: 'pointer' }}
          >
            {item.label}
          </div>
        ))}
      </div>

      <div className="section-title">{MY_PAGE_SECTION_LIST}</div>
      <div className="card" style={{ marginBottom: 14 }}>
        {MY_PAGE_LIST_ITEMS.map((item, i) => (
          <div
            key={item.key}
            className="list-line"
            role="button"
            tabIndex={0}
            aria-label={item.key === 'report' ? MY_PAGE_REPORT_ARIA : item.label}
            onClick={() => openList(item.key)}
            onKeyDown={onActivateKey(() => openList(item.key))}
            style={i === MY_PAGE_LIST_ITEMS.length - 1 ? { borderBottom: 0 } : undefined}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              {item.key === 'report' && convergeDot}
              {item.label}
            </span>
            <span className="val">
              {item.key === 'plan' ? GOAL_LABELS[profile.goal ?? 'lose'] : ''}
              <span className="arrow" style={{ marginLeft: 6 }}>{item.arrow}</span>
            </span>
          </div>
        ))}
      </div>

      <div className="section-title">{MY_PAGE_SECTION_RECORDS}</div>
      <div
        className="card"
        role="button"
        tabIndex={0}
        aria-label={MY_PAGE_TODAY_ARIA}
        onClick={() => { setPlanUpdated(''); setPlanOpen(true) }}
        onKeyDown={onActivateKey(() => { setPlanUpdated(''); setPlanOpen(true) })}
        style={{ marginBottom: 14, cursor: 'pointer' }}
      >
        <div className="list-line" style={{ borderBottom: 0 }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {convergeDot} {MY_PAGE_TODAY_TITLE}
          </span>
          <span className="val" style={{ fontSize: 12, color: 'var(--ink-3)' }}>{MY_PAGE_TODAY_HINT}</span>
        </div>
        <div className="stat-grid" style={{ padding: '0 12px 12px', margin: 0 }}>
          <div className="stat">
            <div className="l">{MY_PAGE_TODAY_LABELS.calories}</div>
            <div className="v">{todayTarget.calories}<small>{MY_PAGE_TODAY_UNITS.kcal}</small></div>
          </div>
          <div className="stat">
            <div className="l">{MY_PAGE_TODAY_LABELS.weight}</div>
            <div className="v">{todayTarget.weight}<small>{MY_PAGE_TODAY_UNITS.kg}</small></div>
          </div>
          <div className="stat">
            <div className="l">{MY_PAGE_TODAY_LABELS.protein}</div>
            <div className="v">{todayTarget.protein}<small>{MY_PAGE_TODAY_UNITS.g}</small></div>
          </div>
          <div className="stat">
            <div className="l">{MY_PAGE_TODAY_LABELS.carbFat}</div>
            <div className="v">
              {todayTarget.carb}<small>{MY_PAGE_TODAY_UNITS.g}</small> / {todayTarget.fat}<small>{MY_PAGE_TODAY_UNITS.g}</small>
            </div>
          </div>
        </div>
      </div>

      <div className="section-title">体重打卡</div>
      <div className="card">
        {weightMilestone && (
          <div className={`milestone-banner ${weightMilestone.good ? 'is-good' : ''}`} style={{ marginBottom: 12 }}>
            {weightMilestone.good ? '🎉' : '📈'} {weightMilestone.text}
            {weightMilestone.good && ' · 继续保持'}
          </div>
        )}
        {weightPoints.length >= 2 && (
          <div style={{ marginBottom: 12 }}>
            <LineChart
              points={weightPoints}
              target={profile.target_weight_kg != null ? Number(profile.target_weight_kg) : null}
              unit="kg"
              color="var(--green)"
              fmt={(v) => String(Math.round(v * 10) / 10)}
            />
          </div>
        )}
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <input
            type="number"
            inputMode="decimal"
            min={WEIGHT_LIMIT.min}
            max={WEIGHT_LIMIT.max}
            value={weightInput}
            onChange={(e) => {
              setWeightInput(sanitizeNumeric(e.target.value, { decimals: WEIGHT_LIMIT.decimals }))
              setWeightErr('')
            }}
            onBlur={(e) => setWeightInput(clampNumeric(e.target.value, WEIGHT_LIMIT))}
            style={{
              flex: 1,
              minWidth: 0,
              height: 48,
              borderRadius: 14,
              border: '1px solid var(--line-2)',
              background: 'var(--surface)',
              padding: '0 14px',
              outline: 'none',
            }}
            placeholder="今天的体重（kg）"
          />
          <button className="btn" style={{ width: 108, flexShrink: 0 }} disabled={savingWeight} onClick={submitWeight}>
            {savingWeight ? <span className="spinner" /> : '记录'}
          </button>
        </div>
        {weightErr && <div className="notice err" style={{ marginTop: 12, marginBottom: 0 }}>{weightErr}</div>}
        {weightMsg && <div className="notice ok" style={{ marginTop: 12, marginBottom: 0 }}>{weightMsg}</div>}

        {weights.length > 0 && (
          <div style={{ marginTop: 14 }}>
            {weights.slice(0, 8).map((w) => (
              <div key={w.id ?? w.log_date} className="list-line">
                <span style={{ color: 'var(--ink-2)', fontSize: 13 }}>{w.log_date}</span>
                <span className="val">{w.weight_kg} kg</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {barriers.length > 0 && (
        <>
          <div className="section-title">你在意的问题</div>
          <div className="card">
            <div className="chips">
              {barriers.map((b) => (
                <span key={b} className="chip" style={{ pointerEvents: 'none' }}>{b}</span>
              ))}
            </div>
          </div>
        </>
      )}

      {isHealthConnectable() && (
        <>
          <div className="section-title">健康数据源</div>
          <div className="card">
            <div className="list-line" onClick={handleConnectHealth} onKeyDown={onActivateKey(() => void handleConnectHealth())} role="button" tabIndex={0} aria-disabled={healthBusy}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <IconRun color="var(--green)" size={16} />
                {healthVendor.label}
              </span>
              <span className="val" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ color: 'var(--ink-3)', fontSize: 13 }}>
                  {/* 🔴 构建期门（Guideline 2.3.10）：「安装健康连接」＝安卓系统层组件中文名，
                      iOS 上恒不可达但字符串仍进二进制 → 一并消除（纪律见 src/globals.d.ts）。 */}
                  {healthBusy ? '处理中…' : healthConnected ? '已连接 · 点击重新授权' : __TARGET_PLATFORM__ !== 'ios' && healthConnectInstallOffered() ? '安装健康连接' : healthVendor.canSync ? '连接' : '查看'}
                </span>
                <span className="arrow">›</span>
              </span>
            </div>
            {/* 🔴 warn 修饰类不可省：`.notice` 基类虽已补默认可见底色，但这条是
                「点击后的操作结果反馈」，需要比常驻说明更强的视觉权重 —— 否则它插在
                下方一条语义雷同的常驻 hint 上方，用户看不出任何变化（2026-11-18
                华为 P40 实测反馈「点击连接没有任何反应」的直接原因）。 */}
            {healthTip && <div className="notice warn" style={{ margin: 10, fontSize: 13 }}>{healthTip}</div>}
            {healthConnected && (
              <div className="list-line" onClick={handleDisconnectHealth} onKeyDown={onActivateKey(() => void handleDisconnectHealth())} role="button" tabIndex={0} aria-disabled={healthBusy}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: 16 }}>解除连接</span>
                </span>
                <span className="val">
                  <span style={{ color: 'var(--ink-3)', fontSize: 13 }}>{healthBusy ? '处理中…' : ''}</span>
                  <span className="arrow">›</span>
                </span>
              </div>
            )}
            <div className="hint" style={{ padding: '0 16px 12px' }}>
              {healthHint}
            </div>
            {/* 🔴 构建期门（2026-12-22 · Guideline 2.3.10）：本入口指向安卓系统层组件
                （Health Connect 的中文名「健康连接」），iOS 上 vendor 恒为 apple → 不渲染，
                但文案与 openHealthConnect 调用点仍会进二进制，故构建期一并消除。
                理由与写法纪律见 src/globals.d.ts 与 Dashboard 同处注释。 */}
            {__TARGET_PLATFORM__ !== 'ios' && healthVendor.vendor === 'health_connect' && isHealthConnectAvailable() && (
              <div className="list-line" onClick={() => void openHealthConnect('settings')} onKeyDown={onActivateKey(() => void openHealthConnect('settings'))} role="button" tabIndex={0}>
                <span>打开健康连接，核对步数共享</span>
                <span className="arrow">›</span>
              </div>
            )}
          </div>
        </>
      )}

      {notifSupported && (
        <>
          <div className="section-title">通知提醒</div>
          <div className="card">
            {notifDenied && (
              <div className="notice err" style={{ margin: '10px 10px 0' }}>
                系统通知权限已关闭，提醒不会送达。请到系统设置 &gt; 通知 &gt; 自律蜜蜂 中开启。
              </div>
            )}
            <label className="list-line" style={{ cursor: 'pointer' }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                每日打卡提醒
                <span className="sub" style={{ fontSize: 12, color: 'var(--ink-3)' }}>每天 20:00 提醒记录饮食</span>
              </span>
              <input
                type="checkbox"
                checked={notifCheckin}
                onChange={(e) => void toggleNotif('checkin', e.target.checked)}
              />
            </label>
            <label className="list-line" style={{ cursor: 'pointer' }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                饮水提醒
                <span className="sub" style={{ fontSize: 12, color: 'var(--ink-3)' }}>9:00~21:00 每 2 小时，未达标时提醒</span>
              </span>
              <input
                type="checkbox"
                checked={notifWater}
                onChange={(e) => void toggleNotif('water', e.target.checked)}
              />
            </label>
          </div>
        </>
      )}

      <div className="section-title">意见反馈</div>
      <div className="card" style={{ padding: 14 }}>
        <textarea
          value={feedbackText}
          maxLength={500}
          placeholder="记录、会员或使用上哪里不顺手"
          onChange={(ev) => {
            setFeedbackText(ev.target.value)
            // 改动内容即视为新的一次反馈，清掉上次的结果提示
            if (feedbackMsg) setFeedbackMsg('')
            if (feedbackErr) setFeedbackErr('')
          }}
          style={{ width: '100%', minHeight: 72, borderRadius: 12, border: '1px solid var(--line-2)', padding: 8, background: 'var(--surface)' }}
        />
        <div className="helper" style={{ marginTop: 8 }}>{FEEDBACK_SLA}</div>
        {feedbackMsg && <div className="notice ok" style={{ marginTop: 10 }}>{feedbackMsg}</div>}
        {feedbackErr && <div className="notice err" style={{ marginTop: 10 }}>{feedbackErr}</div>}
        <button
          type="button"
          className="btn"
          style={{ marginTop: 10 }}
          disabled={!feedbackText.trim() || feedbackSending}
          onClick={() => void sendFeedback()}
        >
          {feedbackSending ? '提交中…' : '提交反馈'}
        </button>
        <div className="helper" style={{ marginTop: 6 }}>会直接发给 {SITE.contactEmail}，你不需要自己发邮件。</div>
      </div>

      <div className="section-title">数据与隐私</div>
      <div className="card">
        <div className="list-line" onClick={() => !pro && openPaywall('数据导出是 Pro 功能，升级后可随时打包带走全部记录。')} onKeyDown={onActivateKey(() => { if (!pro) openPaywall('数据导出是 Pro 功能，升级后可随时打包带走全部记录。') })} role="button" tabIndex={0}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <IconDownload size={16} />
            导出全部数据（JSON）
          </span>
          <span className="val" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {pro ? (
              <button className="btn-text" disabled={exporting} onClick={(e) => { e.stopPropagation(); void doExport() }}>
                {exporting ? '导出中…' : '导出'}
              </button>
            ) : (
              <>
                Pro
                <span className="arrow">›</span>
              </>
            )}
          </span>
        </div>
        <div className="list-line" onClick={() => !pro && openPaywall('数据导出是 Pro 功能，升级后可随时打包带走全部记录。')} onKeyDown={onActivateKey(() => { if (!pro) openPaywall('数据导出是 Pro 功能，升级后可随时打包带走全部记录。') })} role="button" tabIndex={0}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <IconDownload size={16} />
            导出饮食记录（CSV）
          </span>
          <span className="val" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {pro ? (
              <button className="btn-text" disabled={exporting} onClick={(e) => { e.stopPropagation(); void doExportCsv() }}>
                {exporting ? '导出中…' : '导出'}
              </button>
            ) : (
              <>
                Pro
                <span className="arrow">›</span>
              </>
            )}
          </span>
        </div>
        <div className="list-line" onClick={() => !confirmClear && setConfirmClear(true)} onKeyDown={onActivateKey(() => { if (!confirmClear) setConfirmClear(true) })} role="button" tabIndex={0}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <IconTrash size={16} />
            清空全部记录
          </span>
          <span className="val">
            {confirmClear ? (
              <span style={{ display: 'flex', gap: 8 }}>
                <button className="btn-text" style={{ color: 'var(--red)' }} disabled={clearing} onClick={(e) => { e.stopPropagation(); void doClear() }}>
                  {clearing ? '清空中…' : '确认清空'}
                </button>
                <button className="btn-text" style={{ color: 'var(--ink-3)' }} onClick={(e) => { e.stopPropagation(); setConfirmClear(false) }}>
                  取消
                </button>
              </span>
            ) : (
              <>
                饮食 / 体重 / 饮水 / 运动
                <span className="arrow" style={{ marginLeft: 6 }}>›</span>
              </>
            )}
          </span>
        </div>
        {confirmClear && (
          <div className="helper" style={{ color: 'var(--red)', marginBottom: 4 }}>
            ⚠️ 将删除你的全部记录且不可恢复（账号与身体数据保留）。再点一次「确认清空」执行。
          </div>
        )}
        {dataMsg && <div className="notice ok" style={{ marginTop: 12, marginBottom: 0 }}>{dataMsg}</div>}
        {dataErr && <div className="notice err" style={{ marginTop: 12, marginBottom: 0 }}>{dataErr}</div>}
      </div>

      {confirmSignOut ? (
        <div style={{ display: 'flex', gap: 10, marginTop: 8 }}>
          <button className="btn btn-ghost" style={{ flex: 1 }} onClick={() => setConfirmSignOut(false)}>
            取消
          </button>
          <button className="btn btn-ghost" style={{ flex: 1, color: 'var(--red)', borderColor: 'var(--red)' }} onClick={onSignOut}>
            确认退出
          </button>
        </div>
      ) : (
        <button className="btn btn-ghost" style={{ marginTop: 8 }} onClick={() => setConfirmSignOut(true)}>
          退出登录
        </button>
      )}

      <div className="section-title" style={{ marginTop: 24 }}>账号管理</div>
      <div className="card">
        <div className="list-line" onClick={() => setConfirmDeleteAcct(true)} onKeyDown={onActivateKey(() => setConfirmDeleteAcct(true))} role="button" tabIndex={0}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--red)' }}>
            <IconTrash size={16} />
            注销账号
          </span>
          <span className="val" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {confirmDeleteAcct ? (
              <span style={{ display: 'flex', gap: 8 }}>
                <button className="btn-text" style={{ color: 'var(--red)' }} disabled={deletingAcct} onClick={(e) => { e.stopPropagation(); void doDeleteAccount() }}>
                  {deletingAcct ? '注销中…' : '确认注销'}
                </button>
                <button className="btn-text" style={{ color: 'var(--ink-3)' }} onClick={(e) => { e.stopPropagation(); setConfirmDeleteAcct(false) }}>
                  取消
                </button>
              </span>
            ) : (
              <span className="arrow" style={{ marginLeft: 6 }}>›</span>
            )}
          </span>
        </div>
        {confirmDeleteAcct && (
          <div className="helper" style={{ color: 'var(--red)', marginBottom: 4 }}>
            {DELETE_ACCOUNT_CONFIRM_WARNING}
          </div>
        )}
        <RefundRequest onRefunded={() => { void refresh() }} />
      </div>

      {/* P1.6：数据权与退款「可找到」。只指路，不替代法务条款；不改 LEGAL_UPDATED。 */}
      <TransparencyNotes title="你的数据与退款" notes={DATA_RIGHTS_NOTES} />

      {/* P1.4：已经实现、但此前只写在代码注释里的能力，让用户在「我的」页看得见。 */}
      <TransparencyNotes title="这些能力怎么算" notes={CAPABILITY_NOTES} />

      {/* P1.5：额度规则在「我的」页也可见，避免只在定价页/官网才找得到。 */}
      <TransparencyNotes title="次数怎么算" notes={quotaNotes(FULL_RECORDING_CAPS)} />

      <SiteFooter onOpen={onOpenLegal} />

      {inviteOpen && <InviteCenter onClose={() => setInviteOpen(false)} />}

      {editing && (
        <Sheet title="身体数据与目标" onClose={() => setEditing(false)}>
          {err && <div className="notice err">{err}</div>}
          <div className="field">
            <label htmlFor="nick">昵称</label>
            <input
              id="nick"
              value={nickname}
              maxLength={NICKNAME_RULE.max}
              onChange={(e) => {
                setNickname(e.target.value)
                if (fieldErr.nick) setFieldErr((p) => ({ ...p, nick: '' }))
              }}
              placeholder="怎么称呼你"
            />
            {fieldErr.nick && <div className="err">{fieldErr.nick}</div>}
          </div>
          <div className="field">
            <label>目标</label>
            <div className="chips">
              {(Object.keys(GOAL_LABELS) as Array<keyof typeof GOAL_LABELS>).map((g) => (
                <button key={g} className={`chip ${goal === g ? 'active' : ''}`} onClick={() => setGoal(g)}>
                  {GOAL_LABELS[g]}
                </button>
              ))}
            </div>
          </div>
          <div className="field">
            <label>性别</label>
            <div className="chips">
              <button className={`chip ${gender === 'female' ? 'active' : ''}`} onClick={() => setGender('female')}>女</button>
              <button className={`chip ${gender === 'male' ? 'active' : ''}`} onClick={() => setGender('male')}>男</button>
            </div>
          </div>
          <div className="field">
            <label htmlFor="e-age">年龄</label>
            <input
              id="e-age"
              type="number"
              inputMode="numeric"
              min={AGE_LIMIT.min}
              max={AGE_LIMIT.max}
              value={age}
              onChange={(e) => typeNum(e.target.value, AGE_LIMIT, setAge, 'age')}
              onBlur={(e) => blurNum(e.target.value, AGE_LIMIT, setAge, 'age')}
            />
            {fieldErr.age && <div className="err">{fieldErr.age}</div>}
          </div>
          <div className="field">
            <label htmlFor="e-height">身高（cm）</label>
            <input
              id="e-height"
              type="number"
              inputMode="decimal"
              min={HEIGHT_LIMIT.min}
              max={HEIGHT_LIMIT.max}
              value={height}
              onChange={(e) => typeNum(e.target.value, HEIGHT_LIMIT, setHeight, 'height')}
              onBlur={(e) => blurNum(e.target.value, HEIGHT_LIMIT, setHeight, 'height')}
            />
            {fieldErr.height && <div className="err">{fieldErr.height}</div>}
          </div>
          <div className="field">
            <label htmlFor="e-weight">当前体重（kg）</label>
            <input
              id="e-weight"
              type="number"
              inputMode="decimal"
              min={WEIGHT_LIMIT.min}
              max={WEIGHT_LIMIT.max}
              value={weight}
              onChange={(e) => typeNum(e.target.value, WEIGHT_LIMIT, setWeight, 'weight')}
              onBlur={(e) => blurNum(e.target.value, WEIGHT_LIMIT, setWeight, 'weight')}
            />
            {fieldErr.weight && <div className="err">{fieldErr.weight}</div>}
          </div>
          {goal !== 'keep' && (
            <div className="field">
              <label htmlFor="e-tw">目标体重（kg）</label>
              <input
                id="e-tw"
                type="number"
                inputMode="decimal"
                min={WEIGHT_LIMIT.min}
                max={WEIGHT_LIMIT.max}
                value={targetWeight}
                onChange={(e) => typeNum(e.target.value, WEIGHT_LIMIT, setTargetWeight, 'tw')}
                onBlur={(e) => blurNum(e.target.value, WEIGHT_LIMIT, setTargetWeight, 'tw')}
              />
              {fieldErr.tw && <div className="err">{fieldErr.tw}</div>}
            </div>
          )}
          <div className="field">
            <label>活动水平</label>
            <div className="chips">
              {(Object.keys(ACTIVITY_LABELS) as Array<keyof typeof ACTIVITY_LABELS>).map((a) => (
                <button key={a} className={`chip ${activity === a ? 'active' : ''}`} onClick={() => setActivity(a)}>
                  {ACTIVITY_LABELS[a].split('，')[0]}
                </button>
              ))}
            </div>
          </div>
          <div className="field">
            <label htmlFor="e-step-goal">每日步数目标</label>
            <input
              id="e-step-goal"
              type="number"
              inputMode="numeric"
              min={STEP_GOAL_LIMIT.min}
              max={STEP_GOAL_LIMIT.max}
              value={stepGoal}
              onChange={(e) => typeNum(e.target.value, STEP_GOAL_LIMIT, setStepGoal, 'stepGoal')}
              onBlur={(e) => blurNum(e.target.value, STEP_GOAL_LIMIT, setStepGoal, 'stepGoal')}
            />
            {fieldErr.stepGoal && <div className="err">{fieldErr.stepGoal}</div>}
          </div>
          <div className="helper" style={{ marginBottom: 12 }}>
            {HEALTH_PLAN_EDIT_CURRENT_PREFIX}{GOAL_LABELS[profile.goal ?? 'lose']}{HEALTH_PLAN_EDIT_CONFIRM_TAIL}
          </div>
          <div className="helper" style={{ marginBottom: 12 }}>
            {HEALTH_PLAN_EDIT_WILL_PREFIX}{HEALTH_PLAN_CHANGE_WILL}<br />
            {HEALTH_PLAN_EDIT_WONT_PREFIX}{HEALTH_PLAN_CHANGE_WONT}
          </div>
          <div className="helper" style={{ marginBottom: 16 }}>
            保存后会按新数据重新计算每日热量与营养素目标。历史记录不会被改动。
          </div>
          <button className="btn" disabled={saving} onClick={submitBody}>
            {saving ? <span className="spinner" /> : '保存并重新计算'}
          </button>
        </Sheet>
      )}

      {planOpen && (
        <HealthPlanSheet
          profile={profile}
          mode="normal"
          updatedLabel={planUpdated}
          aiAdvice={aiAdvice}
          regenerating={regenBusy}
          adviceError={regenErr}
          onRegenerateAdvice={() => void regenerateAdvice()}
          onClose={() => { setPlanOpen(false); setPlanUpdated('') }}
          onChangeGoal={() => { setPlanOpen(false); setPlanUpdated(''); setEditing(true) }}
        />
      )}

      {adviceConsentOpen && (
        <AiConsent
          kind="advice"
          onAgree={async () => {
            await grantAiConsent(profile)
            setAdviceConsentOpen(false)
            void regenerateAdvice()
          }}
          onDecline={() => setAdviceConsentOpen(false)}
        />
      )}
      {activeSheet === 'record' && <HealthRecordSheet profile={profile} onClose={() => setActiveSheet(null)} />}
      {activeSheet === 'food' && <MyFoodSheet onClose={() => setActiveSheet(null)} />}
      {activeSheet === 'week' && <WeekRecipeSheet onClose={() => setActiveSheet(null)} />}
      {activeSheet === 'device' && (
        <SmartDeviceSheet
          onClose={() => setActiveSheet(null)}
          connected={!!healthConnected}
          connectable={isHealthConnectable()}
          vendorLabel={healthVendor.label}
          vendorKey={healthVendor.vendor}
          steps={null}
          weightKg={profile.current_weight_kg}
          heightCm={profile.height_cm}
          onConnect={() => void handleConnectHealth()}
          onDisconnect={() => void handleDisconnectHealth()}
          onProfileChanged={onProfileChanged}
        />
      )}
    </div>
  )
}
