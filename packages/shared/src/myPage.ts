/**
 * 「我的」页 · 智能设备 · 我的食物 · 本周食谱 —— 四端共享文案与纯展示模型（2026-11-14）。
 *
 * 设计约束：只放无环境依赖的纯逻辑（常量 / 纯函数 / 纯类型）。
 * 禁止 import React / DOM / Capacitor / wx / fetch 封装。
 * 数值只在展示层插值这一刻舍入，统一走 numfmt.roundTo()，不自写 toFixed / Math.round(n*f)/f。
 */
import { roundTo } from './numfmt'

/* ── 「我的」页结构 ───────────────────────────────────────────── */

export const MY_PAGE_SECTION_GRID = '常用功能'
export const MY_PAGE_SECTION_LIST = '我的管理'
export const MY_PAGE_SECTION_RECORDS = '记录与设置'

export const MY_PAGE_GRID_ITEMS = [
  { key: 'personal', label: '个人信息' },
  { key: 'honey', label: '蜜糖积分' },
  { key: 'food', label: '我的食物' },
  { key: 'device', label: '智能设备' },
] as const
export type MyPageGridKey = (typeof MY_PAGE_GRID_ITEMS)[number]['key']

export const MY_PAGE_LIST_ITEMS = [
  { key: 'plan', label: '体重管理方案', arrow: '›' },
  { key: 'record', label: '健康档案', arrow: '›' },
  { key: 'week', label: '本周食谱', arrow: '›' },
  { key: 'report', label: '查看完整报告', arrow: '↗' },
] as const
export type MyPageListKey = (typeof MY_PAGE_LIST_ITEMS)[number]['key']

/** 收敛 1：账户区只承担邀请动作，积分余额归宫格「蜜糖积分」 */
export const MY_PAGE_INVITE_LABEL = '邀请好友'
export const MY_PAGE_INVITE_VIEW = '查看'
export function inviteCountText(count: number): string {
  return `已邀 ${count} 人`
}

/** 收敛 2：列表第 4 项是报告 tab 的深链，不是另一个功能 */
export const MY_PAGE_REPORT_ARIA = '查看完整报告，切换到报告页'

/** 收敛 3：4 格数值 → 今日目标只读摘要，与体重管理方案共用同一展示模型 */
export const MY_PAGE_TODAY_TITLE = '今日目标'
export const MY_PAGE_TODAY_HINT = '摘要 · 点按进方案'
export const MY_PAGE_TODAY_ARIA = '今日目标摘要，点按打开体重管理方案'
export const MY_PAGE_TODAY_LABELS = {
  calories: '每日热量预算',
  weight: '当前体重',
  protein: '蛋白质目标',
  carbFat: '碳水 / 脂肪',
} as const
export const MY_PAGE_TODAY_UNITS = { kcal: 'kcal', kg: 'kg', g: 'g' } as const

export interface TodayTargetView {
  calories: string
  weight: string
  protein: string
  carb: string
  fat: string
}

/** 入参必须是落库派生字段（HealthPlanView 的 calories/protein/carb/fat），不得传 calcTarget() 结果。 */
export function buildTodayTargetCore(input: {
  calories: number | null
  currentWeightKg: number | null
  protein: number | null
  carb: number | null
  fat: number | null
}): TodayTargetView {
  const shown = (n: number | null, decimals: number): string =>
    n == null || !Number.isFinite(n) ? '—' : String(roundTo(n, decimals))
  return {
    calories: shown(input.calories, 0),
    weight: shown(input.currentWeightKg, 1),
    protein: shown(input.protein, 0),
    carb: shown(input.carb, 0),
    fat: shown(input.fat, 0),
  }
}

/* ── 智能设备 ─────────────────────────────────────────────────── */

export type DeviceStatus = 'available' | 'in_progress' | 'guided' | 'planned'
export const DEVICE_STATUS_LABEL: Record<DeviceStatus, string> = {
  available: '现在可连接',
  in_progress: '接入中',
  guided: '引导查看',
  planned: '规划中',
}
export interface DeviceCatalogItem {
  key: string
  label: string
  status: DeviceStatus
  note: string
}

/**
 * 健康应用目录。status 是唯一扩展点：未来接 SDK 只改状态，不改 UI 结构。
 * 🔴 2026-11-15 用户拍板：Apple 已真机验证 → available；华为/小米资质与 SDK
 *    逐个推进中 → in_progress（零假功能，不标「现在可连接」）；OPPO 暂缓合作申请。
 *    2026-11-28：vivo 健康卡片四端删除，目录不再列出。
 */
export const HEALTH_APP_CATALOG: DeviceCatalogItem[] = [
  { key: 'apple', label: 'Apple 健康', status: 'available', note: '真同步 · iOS · 已真机验证' },
  // HC-1（2026-11-18 D1-A 拍板）：Health Connect 是 Android 跨品牌统一层，一行可匹配所有安卓机型。
  // HC-2（2026-11-18）：原生已实装（DbeeHealthPlugin + HealthConnectReader，只读步数/活动能量/距离，
  //   aggregate 聚合读自动多源去重；Manifest 补齐 rationale 与 Android 14+ 的 ViewPermissionUsageActivity
  //   alias —— 缺后者系统会静默撤销全部 health 权限、授权页不弹）。
  // 🔴 status **仍保持 in_progress**：代码就绪 ≠ 可用，零真机验收前标 available 就是假功能（同 D7 原则）。
  //   须华为/小米真机跑通「授权 → 读数与厂商 App 对齐 → 撤权后如实降级」三项后才可改 available。
  { key: 'health_connect', label: '系统健康（Health Connect）', status: 'in_progress', note: '安卓 · 一次连接通吃穿戴设备' },
  { key: 'huawei', label: '华为运动健康', status: 'in_progress', note: '资质与 SDK 逐个推进' },
  { key: 'xiaomi', label: '小米运动健康', status: 'in_progress', note: '资质与 SDK 逐个推进' },
  { key: 'oppo', label: 'OPPO 健康', status: 'guided', note: '暂缓 · 后续启动合作申请' },
  // WX-1~WX-3（2026-11-17）：网关解密 + 小程序主动同步已落地源码，
  // 但 status 保持 planned —— 须真机验收（上传体验版 + 对齐微信运动榜单）后才改 available（D7 零假绿）。
  { key: 'weapp', label: '微信运动', status: 'planned', note: '小程序 · 代码就绪待真机验收' },
]

/** 当前机型 vendor → 健康应用目录 key；无对应项返回空串（不显示连接按钮）。 */
export function healthCatalogKeyForVendor(vendor: string): string {
  const key = vendor === 'wechat-miniprogram' ? 'weapp' : vendor
  return HEALTH_APP_CATALOG.some((d) => d.key === key) ? key : ''
}

/**
 * 更多设备。不在应用里逐个配对硬件，只读系统健康里已经同步的当天读数。
 * status 用 guided：能读、能把体重和跳绳记入今天，但不是「现在可连接」的直连。
 */
export const FUTURE_DEVICE_CATALOG: DeviceCatalogItem[] = [
  { key: 'body-fat-scale', label: '智能体脂秤', status: 'guided', note: '读取系统健康里的今日体重' },
  { key: 'nutrition-scale', label: '智能营养秤', status: 'guided', note: '读取系统健康里的今日饮食能量' },
  { key: 'jump-rope', label: '智能跳绳', status: 'guided', note: '读取系统健康里的今日跳绳' },
  { key: 'band', label: '智能腕带', status: 'guided', note: '读取系统健康里的今日步数' },
  { key: 'third-party-scale', label: '第三方智能秤', status: 'guided', note: '读取系统健康里的今日体重' },
  { key: 'glucose-app', label: '血糖仪应用', status: 'guided', note: '读取今日读数，只在本机展示，不上传' },
]

/** 系统健康当天读数。没有样本用 null，不用 0 冒充「读到了」。 */
export interface SmartDeviceSample {
  weightKg: number | null
  bodyFatPct: number | null
  nutritionKcal: number | null
  jumpCount: number | null
  jumpMinutes: number | null
  glucoseMmol: number | null
  weightGranted: boolean
  ropeGranted: boolean
  nutritionGranted: boolean
  glucoseGranted: boolean
}

export type SmartDeviceAction = 'save-weight' | 'save-rope' | null

export interface SmartDeviceLine {
  value: string
  action: SmartDeviceAction
  actionLabel: string
}

const DEVICE_EMPTY = '系统健康里还没有今天的读数'
const DEVICE_NEED_AUTH = '尚未授权读取。请重新连接，并勾选这项权限'
const DEVICE_MINI = '小程序不能直接读取这台设备。请在手机 App 连接系统健康后读取'
const DEVICE_WAIT = '连接系统健康后读取'

/**
 * 每一台设备在面板上显示什么、能不能记入今天。
 * mini：腕带用已同步的步数，其余设备不假装读到了。
 */
export function smartDeviceLine(
  key: string,
  sample: SmartDeviceSample | null,
  steps: number | null,
  platform: 'app' | 'mini',
): SmartDeviceLine {
  const none: SmartDeviceLine = { value: '', action: null, actionLabel: '' }
  if (platform === 'mini' && key !== 'band') return { value: DEVICE_MINI, action: null, actionLabel: '' }
  if (platform === 'app' && sample == null && key !== 'band') return { value: DEVICE_WAIT, action: null, actionLabel: '' }
  switch (key) {
    case 'band':
      if (steps == null) return { value: '连接系统健康后读取今日步数', action: null, actionLabel: '' }
      return { value: `今日 ${steps} 步`, action: null, actionLabel: '' }
    case 'body-fat-scale': {
      if (sample && !sample.weightGranted) return { value: DEVICE_NEED_AUTH, action: null, actionLabel: '' }
      if (sample?.weightKg == null) {
        if (sample?.bodyFatPct != null) return { value: `体脂 ${sample.bodyFatPct}%`, action: null, actionLabel: '' }
        return { value: DEVICE_EMPTY, action: null, actionLabel: '' }
      }
      const fat = sample.bodyFatPct != null ? `，体脂 ${sample.bodyFatPct}%` : ''
      return { value: `${sample.weightKg} kg${fat}`, action: 'save-weight', actionLabel: '记入今日体重' }
    }
    case 'third-party-scale':
      if (sample && !sample.weightGranted) return { value: DEVICE_NEED_AUTH, action: null, actionLabel: '' }
      if (sample?.weightKg == null) return { value: DEVICE_EMPTY, action: null, actionLabel: '' }
      return { value: `${sample.weightKg} kg`, action: 'save-weight', actionLabel: '记入今日体重' }
    case 'jump-rope':
      if (sample && !sample.ropeGranted) return { value: DEVICE_NEED_AUTH, action: null, actionLabel: '' }
      if (sample?.jumpCount == null || (sample.jumpMinutes ?? 0) <= 0) return { value: DEVICE_EMPTY, action: null, actionLabel: '' }
      return {
        value: `今日跳绳 ${sample.jumpMinutes ?? 0} 分钟（${sample.jumpCount} 段）`,
        action: 'save-rope',
        actionLabel: '记入运动',
      }
    case 'nutrition-scale':
      if (sample && !sample.nutritionGranted) return { value: DEVICE_NEED_AUTH, action: null, actionLabel: '' }
      if (sample?.nutritionKcal == null) return { value: DEVICE_EMPTY, action: null, actionLabel: '' }
      return { value: `今日饮食能量 ${sample.nutritionKcal} kcal，不会自动记进餐次`, action: null, actionLabel: '' }
    case 'glucose-app':
      if (sample && !sample.glucoseGranted) return { value: DEVICE_NEED_AUTH, action: null, actionLabel: '' }
      if (sample?.glucoseMmol == null) return { value: `${DEVICE_EMPTY}。读数只在本机显示，不上传`, action: null, actionLabel: '' }
      return { value: `今日最近 ${sample.glucoseMmol} mmol/L。只展示，不上传，不下结论`, action: null, actionLabel: '' }
    default:
      return none
  }
}

export const SMART_DEVICE_TITLE = '智能设备'
export const SMART_DEVICE_SECTION_APPS = '健康应用 · 现在可连接'
export const SMART_DEVICE_SECTION_STATUS = '连接状态'
export const SMART_DEVICE_SECTION_FUTURE = '更多设备'
export const SMART_DEVICE_WEB_HINT = '在 App 中可连接健康应用'
export const SMART_DEVICE_NOT_CONNECTED = '暂未连接健康应用'
export const SMART_DEVICE_CONNECTED = '已连接'
export const SMART_DEVICE_LABEL_STEPS = '今日步数'
export const SMART_DEVICE_LABEL_ACTIVITY = '活动消耗'
export const SMART_DEVICE_FUTURE_NOTE = '不在这里逐个配对。设备数据先进入系统健康，这里再读取。读到体重或跳绳后可以记入今天。'

/**
 * 智能手表 · 手表端蜜蜂健康 App 绑定。
 *
 * 🔴 诚实原则：D-Bee 不直连手表硬件，只读系统健康平台（已拍板决策）。
 * 这里每个手表品牌的「绑定」= 连接其对应的系统健康应用（与 HEALTH_APP_CATALOG 同一真源），
 * 绝不提供「扫码绑定硬件」的假按钮。状态复用真目录。vivo 健康卡片已删除，手表列表不再单列 VIVO Watch。
 */
export interface WatchCatalogItem {
  /** 映射到 HEALTH_APP_CATALOG 的 key */
  key: string
  /** 手表展示名（对齐竞品图顺序与措辞） */
  label: string
  /** 该手表当前的具体进度说明（杜绝「规划中」三个字敷衍） */
  statusNote: string
}
export const WATCH_CATALOG: WatchCatalogItem[] = [
  { key: 'oppo', label: 'OPPO Watch', statusNote: '合作申请暂缓 · 生态对接待启动' },
  { key: 'huawei', label: 'HUAWEI WATCH', statusNote: '资质与 SDK 逐个推进中' },
  { key: 'apple', label: 'Apple Watch', statusNote: '连接 Apple 健康后自动同步手表数据' },
  { key: 'xiaomi', label: 'XIAOMI WATCH', statusNote: '资质与 SDK 逐个推进中' },
]

/** 智能设备页「其他」分组里的手表入口卡片文案 */
export const WATCH_SECTION_OTHER = '其他'
export const WATCH_BIND_ENTRY = '手表端蜜蜂健康App绑定'
export const WATCH_BIND_TITLE = '智能手表'
export const WATCH_BIND_HINT = '自律蜜蜂支持以下手表，连接后自动同步运动数据'
export const WATCH_BIND_NOT_BOUND = '未绑定'
export const WATCH_BIND_BOUND = '已绑定'
export const WATCH_BIND_ACTION_CONNECT = '连接'
export const WATCH_BIND_ACTION_PROGRESS = '查看进度'
export const WATCH_BIND_HC_NOTE = '安卓手表和手环不在这里逐个配对。请先在该设备自己的健康 App 里打开向「健康连接（Health Connect）」共享步数，再回「我的 → 健康数据源」点连接。没有健康连接的手机只能手动记录。'
export const WATCH_BIND_BACK = '返回'
export const WATCH_BIND_PROGRESS_NOTE = '该品牌健康数据的接入进度可在「健康应用」一栏查看；当前请先用手动记录运动。'

/* ── 智能设备 · 两级视图（列表宫格 + 渠道详情页） ─────────────────
 * 2026-12-14 用户拍板：改用「列表宫格 + 渠道详情页」两级结构，替换单弹层四段列表。
 * 真实可用原则：只有 Apple 健康（available 且当前机型匹配）才有真实连接/同步动作；
 * 其余渠道一律给进度说明与操作指引，零假「去授权」。
 * 文案全部收敛在此（shared 单一真源），两端组件只负责渲染。
 */

export const DEVICE_LIST_TITLE = '智能设备与应用'
export const DEVICE_SECTION_APPS = '连接健康应用'
export const DEVICE_SECTION_READONLY = '血糖与身体数据 · 只读系统健康'
export const DEVICE_SECTION_OTHER = WATCH_SECTION_OTHER
export const DEVICE_BACK = '返回'
export const DEVICE_SYNC_ACTION = '手动同步数据'
export const DEVICE_GUIDE_LINK = '查看操作指引'
export const DEVICE_PROGRESS_ACTION = '查看接入进度'
export const DEVICE_CONNECT_ACTION = '连接'
export const DEVICE_DISCONNECT_ACTION = '解除连接'
export const DEVICE_STATUS_LINE = '连接状态'
export const DEVICE_TODAY_LINE = '今日数据'
export const DEVICE_PLANNED_HINT = '规划中，暂未开放连接'
export const DEVICE_OTHER_HINT = '安卓手表与手环不在这里逐个配对，数据先进入系统健康，这里再读取。'
/** 手动同步成功后的提示。两端共用，不得各自硬编码。 */
export const DEVICE_SYNCED_MSG = '已同步今天的数据'
/** 「本机型 · 」前缀：标记当前手机所属的厂商健康渠道。两端共用，不得各自硬编码。 */
export const DEVICE_CURRENT_VENDOR_PREFIX = '本机型 · '
/** 只读设备「记入今天」行的标题。mini 端由 smartDeviceLine 恒返回 action=null 挡住不渲染。 */
export const DEVICE_RECORD_LINE = '记入今天'
/** 渠道详情页左侧自家品牌标识（与右侧厂商 logo 组成「蜜蜂 — 厂商」双 logo）。 */
export const DEVICE_BRAND_MARK = '蜜蜂'
/** 只读设备记入成功 / 失败提示。两端共用，不得各自硬编码。 */
export const DEVICE_SAVED_WEIGHT_MSG = '已把体重记入今天，并更新当前体重'
export const DEVICE_SAVED_ROPE_MSG = '已按今日跳绳读数记入运动'
export const DEVICE_RECORD_FAILED_MSG = '记入失败，请稍后重试'
/**
 * 只读设备记入运动时使用的运动名。🔴 必须与两端 `lib/nutrition.ts` 的 EXERCISES 表同名，
 * 否则 `exerciseKcal()` 查不到 MET 会静默回落到默认 4.5，热量口径就错了（护栏已钉死）。
 */
export const DEVICE_ROPE_EXERCISE_NAME = '跳绳'
/** 由系统健康读数写入的体重记录备注。 */
export const DEVICE_WEIGHT_NOTE = '系统健康'

/** 品牌图标文件名（官方 logo 或中性示意图），两端资源目录同名。 */
export const DEVICE_ICON: Record<string, string> = {
  apple: 'apple.png',
  health_connect: 'health_connect.png',
  huawei: 'huawei.png',
  xiaomi: 'xiaomi.png',
  oppo: 'oppo.png',
  weapp: 'weapp.png',
  'body-fat-scale': 'body-fat-scale.png',
  'nutrition-scale': 'nutrition-scale.png',
  'jump-rope': 'jump-rope.png',
  band: 'band.png',
  'third-party-scale': 'third-party-scale.png',
  'glucose-app': 'glucose-app.png',
}

export function deviceIcon(key: string): string {
  return DEVICE_ICON[key] ?? ''
}

/**
 * 品牌图标官方主色（唯一真源）。色值逐字取自 simple-icons v15
 * `data/simple-icons.json` 的官方 hex 字段，来源 apple.com / partnermarketinghub.withgoogle.com /
 * e.huawei.com / mi.com / OPPO Media Kit / wechat.design。
 * 🔴 禁止「按印象填色」：2026-12-14 曾把 Apple/Huawei/OPPO 填成非官方色，已按此表校正并钉进护栏。
 * 底板统一用项目 --bg-2（#f4efe4），不另造品牌底色。
 */
export const DEVICE_BRAND_HEX: Record<string, string> = {
  apple: '000000',
  health_connect: '4285F4',
  huawei: 'FF0000',
  xiaomi: 'FF6900',
  oppo: '2D683D',
  weapp: '07C160',
}

/** 渠道详情页四段式内容：同步什么 / 权限在哪开 / 状态说明 / 特别说明。 */
export interface DeviceChannelDetail {
  syncText: string
  permissionText: string
  statusText: string
  caution?: string
}

export const DEVICE_CHANNEL_DETAILS: Record<string, DeviceChannelDetail> = {
  apple: {
    syncText: '连接后，自律蜜蜂可读取「健康」中的步数与活动消耗，用于今日目标与可吃回热量。',
    permissionText: '在 iPhone「设置 › 健康 › 数据访问与权限 › 自律蜜蜂」里打开步数、活动能量的读取权限。',
    statusText: '已连接 · 数据会自动更新',
  },
  health_connect: {
    syncText: 'Health Connect 是安卓系统的统一健康数据层，一次授权可读取多个穿戴设备写入的步数与活动消耗。',
    permissionText: '在系统「健康连接」中为自律蜜蜂打开步数与活动能量的读取权限。',
    statusText: '接入中 · 原生读取已实装，正在做真机读数对齐与撤权降级验收',
    caution: '验收通过前不开放连接。安卓手表和手环不在这里逐个配对，请先在其健康 App 里开启向「健康连接」共享步数。',
  },
  huawei: {
    syncText: '关联后，可同步华为运动健康里的步数与体重数据。',
    permissionText: '需在华为运动健康「我的 › 隐私管理 › 华为运动健康服务」中开启数据服务，并勾选步数、热量数据权限。',
    statusText: '接入中 · 资质与 SDK 逐个推进',
    caution: '暂未开放连接，当前请先用手动记录运动。',
  },
  xiaomi: {
    syncText: '关联后，可同步小米运动健康里的步数与运动数据。',
    permissionText: '在小米运动健康「第三方数据共享」里开启步数与运动数据权限。',
    statusText: '接入中 · 资质与 SDK 逐个推进',
    caution: '暂未开放连接，当前请先用手动记录运动。',
  },
  oppo: {
    syncText: '关联后，可同步 OPPO 健康里的步数、运动、热量消耗及睡眠数据。',
    permissionText: '需开启「读取日常活动数据」「读取云端日常活动数据」「读取睡眠数据」，并在 OPPO 健康开启「健康云同步」。',
    statusText: '接入中 · 合作申请暂缓',
    caution: '暂未开放连接，当前请先用手动记录运动。',
  },
  weapp: {
    syncText: '接入后可读取微信运动当日步数。',
    permissionText: '在小程序中授权微信运动后读取；只有步数，没有活动能量。',
    statusText: '规划中 · 代码就绪待真机验收',
    caution: '暂未开放连接，当前请先用手动记录运动。',
  },
}

/** 通用设备（只读系统健康）详情页说明，按 key 复用。 */
export const DEVICE_READONLY_DETAIL: DeviceChannelDetail = {
  syncText: '不在这里逐个配对硬件。设备数据先写入系统健康，自律蜜蜂再读取当天读数。',
  permissionText: '在 iPhone「健康」或安卓「健康连接」中确认对应数据类型已授权读取。',
  statusText: '只读系统健康 · 不上传、不下结论',
  caution: '血糖读数只在本机展示，不上传、不下结论；读到体重或跳绳后可记入今天。',
}

export function deviceChannelDetail(key: string): DeviceChannelDetail {
  return DEVICE_CHANNEL_DETAILS[key] ?? DEVICE_READONLY_DETAIL
}

/**
 * 详情页 CTA 分级（唯一真源，零假授权）。
 * 只有 available 且命中当前机型、且确实可连的渠道才产生真实动作。
 */
export type DeviceCtaKind = 'connect' | 'sync' | 'disconnect' | 'progress' | 'hint'
export interface DeviceCta {
  kind: DeviceCtaKind
  label: string
}

export function deviceCta(
  status: DeviceStatus,
  isCurrentVendor: boolean,
  connectable: boolean,
  connected: boolean,
): DeviceCta {
  if (status !== 'available' || !isCurrentVendor) {
    return { kind: 'progress', label: DEVICE_PROGRESS_ACTION }
  }
  if (!connectable) return { kind: 'hint', label: SMART_DEVICE_WEB_HINT }
  if (connected) return { kind: 'sync', label: DEVICE_SYNC_ACTION }
  return { kind: 'connect', label: DEVICE_CONNECT_ACTION }
}

/* ── 我的食物 ─────────────────────────────────────────────────── */

export const MY_FOOD_TITLE = '我的食物'
export const MY_FOOD_HINT = '这里是你存过的常吃一餐，可一键记到今天，也可删除'
export const MY_FOOD_EMPTY = '还没有保存常吃的一餐'
export const MY_FOOD_UNIT_COUNT = '项食物'
export const MY_FOOD_UNIT_KCAL = 'kcal'
/** 我的食物操作文案（两端同构，护栏取真值） */
export const MY_FOOD_ACTION_LOG = '记一餐'
export const MY_FOOD_ACTION_DELETE = '删除'
export const MY_FOOD_ACTION_DELETE_CONFIRM = '确认删除?'
export const MY_FOOD_ACTION_LOGGING = '记录中…'
export const MY_FOOD_LOGGED = (name: string, count: number): string => `已把「${name}」记入今天（${count} 项）`
export const MY_FOOD_LOG_ERROR = '记一餐失败，请重试'
export const MY_FOOD_DELETE_ERROR = '删除失败，请重试'
export interface MyFoodView { name: string; itemCount: number; calories: number }

export function buildMyFoodViewCore(
  recipes: { name: string; items: { calories: number }[] }[],
): MyFoodView[] {
  return recipes.map((r) => ({
    name: r.name,
    itemCount: r.items.length,
    calories: roundTo(r.items.reduce((s, it) => s + (Number.isFinite(it.calories) ? it.calories : 0), 0), 0),
  }))
}

/* ── 本周食谱（已记录餐次汇总，不是推荐食谱） ─────────────────── */

export const WEEK_RECIPE_TITLE = '本周食谱'
export const WEEK_RECIPE_SUBTITLE = '本周已记录餐次汇总'
export const WEEK_RECIPE_EMPTY = '本周还没有记录饮食'
export const WEEK_RECIPE_UNIT_MEAL = '餐'
export const WEEK_RECIPE_UNIT_KCAL = 'kcal'
export const WEEK_RECIPE_LABEL_TOTAL = '本周合计'
export const WEEK_RECIPE_LABEL_MEALS = '记录餐次'
export const WEEK_RECIPE_LABEL_KCAL = '记录热量'
export interface WeekDayView { date: string; label: string; count: number; kcal: number }

export function buildWeekRecipeViewCore(
  meals: { log_date: string; calories: number }[],
  weekDates: string[],
): WeekDayView[] {
  return weekDates.map((d) => {
    const rows = meals.filter((m) => m.log_date === d)
    return {
      date: d,
      label: d.slice(5).replace('-', '/'),
      count: rows.length,
      kcal: roundTo(rows.reduce((s, m) => s + (Number.isFinite(m.calories) ? m.calories : 0), 0), 0),
    }
  })
}
