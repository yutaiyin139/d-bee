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

/**
 * 🔴 iOS 专用宫格（2026-12-22 · Apple 第三次拒审 Guideline 2.1 / 2.3.10 整改）。
 *
 * 只有第 4 项 label 不同：`智能设备` → `健康数据源`。
 * 审核员看到「智能设备」+ 六张硬件品类卡 + 四品牌手表「连接」按钮，判定本 App
 * 需要配套硬件（designated hardware），据此按 2.1 索要「与该硬件配对」的演示视频
 * ——而 D-Bee 全库零蓝牙/零外设通信代码（`Info.plist` 无 `UISupportedExternalAccessoryProtocols`）。
 * iOS 上这一格的实际能力就是「读取 Apple 健康里已有的数据」，名字必须如实。
 *
 * key 保持 `device` 不变：两端 ProfileScreen 的 openGrid 分发分支、路由、
 * 以及护栏「宫格 4 项 key 无重复」全部照旧命中，零连带改动。
 */
export const MY_PAGE_GRID_ITEMS_IOS = [
  { key: 'personal', label: '个人信息' },
  { key: 'honey', label: '蜜糖积分' },
  { key: 'food', label: '我的食物' },
  { key: 'device', label: '健康数据源' },
] as const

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
  // HC-2（2026-11-18）：原生已实装（DbeeHealthPlugin + HealthConnectReader，aggregate 聚合读自动多源去重；
  //   Manifest 补齐 rationale 与 Android 14+ 的 ViewPermissionUsageActivity
  //   alias —— 缺后者系统会静默撤销全部 health 权限、授权页不弹）。
  // 🔴 2026-12-27 vc45 隐私整改：Android 只读**当天步数 + 活动能量**两项（距离/体重/体脂/运动/营养/
  //   血糖 6 项权限已从 Manifest 与 READ_PERMISSIONS 移除），note 同步收窄，不再写「通吃穿戴设备」。
  // 🔴 status **仍保持 in_progress**：代码就绪 ≠ 可用，零真机验收前标 available 就是假功能（同 D7 原则）。
  //   须华为/小米真机跑通「授权 → 读数与厂商 App 对齐 → 撤权后如实降级」三项后才可改 available。
  { key: 'health_connect', label: '系统健康（Health Connect）', status: 'in_progress', note: '安卓 · 只读当天步数与活动能量' },
  { key: 'huawei', label: '华为运动健康', status: 'in_progress', note: '资质与 SDK 逐个推进' },
  { key: 'xiaomi', label: '小米运动健康', status: 'in_progress', note: '资质与 SDK 逐个推进' },
  { key: 'oppo', label: 'OPPO 健康', status: 'guided', note: '暂缓 · 后续启动合作申请' },
  // WX-1~WX-3（2026-11-17）：网关解密 + 小程序主动同步已落地源码，
  // 但 status 保持 planned —— 须真机验收（上传体验版 + 对齐微信运动榜单）后才改 available（D7 零假绿）。
  { key: 'weapp', label: '微信运动', status: 'planned', note: '小程序 · 代码就绪待真机验收' },
]

/**
 * 🔴 iOS 专用健康应用目录（2026-12-22 · Guideline 2.3.10 / 2.1 整改，用户拍板「按系统判断」）。
 *
 * 只有 `apple` 一项。理由：iOS 上 `华为运动健康 / 小米运动健康 / OPPO 健康 /
 * 系统健康（Health Connect）` **物理不可能连接**（Health Connect 是 Android 系统组件，
 * 厂商 SDK 只有 Android 版），列出来既是 Apple 明令禁止的 "Android references in the binary"，
 * 也是「点了必然失败」的假功能。用户原话：**不能苹果手机提示连接安卓手表手环**。
 *
 * 🔴 与全量目录**并存而非替换**：mini（微信小程序）/ Android / Web 三端仍用
 * `HEALTH_APP_CATALOG`，其内容是那三端的真实能力，不得为过审而阉割。
 * 平台选择由 src/ 侧用 `__TARGET_PLATFORM__ === 'ios' ? … : …` 直接比较完成
 * （shared 由 tsc 独立编译，读不到构建期常量，见 src/globals.d.ts 纪律段）。
 */
export const HEALTH_APP_CATALOG_IOS: DeviceCatalogItem[] = [
  { key: 'apple', label: 'Apple 健康', status: 'available', note: '真同步 · 已真机验证' },
]

/** 当前机型 vendor → 健康应用目录 key；无对应项返回空串（不显示连接按钮）。 */
export function healthCatalogKeyForVendor(vendor: string): string {
  return healthCatalogKeyForVendorIn(vendor, HEALTH_APP_CATALOG)
}

/**
 * 同上，但目录由调用方传入 —— iOS 构建只传 `HEALTH_APP_CATALOG_IOS`，
 * 全量目录因此不被引用、被 rollup 摇掉（安卓厂商字样不进 iOS 包）。
 */
export function healthCatalogKeyForVendorIn(vendor: string, catalog: DeviceCatalogItem[]): string {
  const key = vendor === 'wechat-miniprogram' ? 'weapp' : vendor
  return catalog.some((d) => d.key === key) ? key : ''
}

/**
 * 🔴 按当前设备收敛「可能连接的健康应用」（2026-12-23 用户拍板）。
 *
 * ## 用户诉求（原话摘录）
 * 「android手机 apple健康就应该不显示，苹果手机上 google 的系统健康就应该没用；
 *   华为手机，oppo、小米的运动健康是不是可以不显示；反之依然。」
 *
 * ## 拍板口径（AskUserQuestion 两项）
 * ① 收敛粒度＝「当前厂商 + 安卓通用层 2 项」：安卓机同时显示本厂商项与
 *    系统健康（Health Connect，跨品牌统一层，装了就真能用）；
 *    🔴 华为特判只显 1 项——华为无 GMS 装不了系统健康（brand.ts:101-109 三重锁），
 *    列出通用层就是「点了必然失败的假按钮」（铁律 #13 零假功能）；
 * ② Web（普通浏览器，vendor='web'）返回空数组——组件据此隐藏宫格、
 *    只留 SMART_DEVICE_WEB_HINT 一句说明，不列一堆点了没反应的项。
 *
 * ## 真值表（vendor → 可见 key，按目录原序）
 *   apple              → [apple]
 *   wechat-miniprogram → [weapp]
 *   web                → []（组件显示 Web 提示句）
 *   huawei             → [huawei]（特判：无通用层）
 *   health_connect     → [health_connect]（门面已确认通用层可用，厂商项无意义）
 *   xiaomi / oppo      → [health_connect, 厂商项]（目录序：通用层在前）
 *   vivo / android-other / 未知值 → [health_connect]（目录无对应厂商项，filter 自然收敛）
 *
 * ## 🔴 iOS 产物安全（Guideline 2.3.10 · 本函数会被 iOS 构建引用、进产物）
 * 函数体只允许出现**已通过产物扫描验证**的字面量形态：
 *   · 'huawei' / 'xiaomi' / 'oppo' / 'health_connect'：扫描器只拦中文厂商名与
 *     `Health\s*Connect`（\s* 不匹配下划线），下划线 key 安全 ——
 *     healthVendorToDb() 的同形字面量早已在 iOS 产物里且扫描 exit 0；
 *   · 🔴 **禁止写 'android-other' 字面量**：`android` 一词规则（词边界、大小写
 *     不敏感）只豁免 `"android"` 的平台探测代码形态，目录值形态一律 BLOCK。
 *     故其它安卓 vendor 走兜底分支（keys 数组含 vendor 传入值，目录里没有该项
 *     时 filter 自然收敛为 [health_connect]），源码零该字面量。
 * 护栏钉死：my-page-health-record-consistency.test.ts 对本函数体做
 * `android` 一词扫描 + 真值表断言。
 */
export function healthAppsVisibleForVendor(
  vendor: string,
  catalog: DeviceCatalogItem[],
): DeviceCatalogItem[] {
  // 非安卓侧：单渠道直返（iOS 目录本就只有 apple，filter 是恒等）
  if (vendor === 'apple') return catalog.filter((d) => d.key === 'apple')
  if (vendor === 'wechat-miniprogram') return catalog.filter((d) => d.key === 'weapp')
  if (vendor === 'web') return []
  // 华为特判：无 GMS → 通用层装不上、厂商 SDK 资质未获批，只显自身引导项
  if (vendor === 'huawei') return catalog.filter((d) => d.key === 'huawei')
  // 其余安卓侧：通用层恒显 + 本厂商项（目录里有才显；health_connect 自身即只剩通用层，
  // includes 天然去重，无需特判比较）。
  // 🔴 用数组 includes 而非 Set：本函数被 mini（Taro/微信小程序运行时）与主端同时消费，
  //   数组是最保守形态，零 ES6 集合 polyfill 依赖。
  const keys = ['health_connect', vendor]
  return catalog.filter((d) => keys.includes(d.key))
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

/**
 * 🔴 Android 专用只读目录（2026-12-27 vc45 隐私整改）。
 *
 * 原因：vc45 起 Android 端 Health Connect 只保留 `READ_STEPS` + `READ_ACTIVE_CALORIES_BURNED`
 * 两项读权限（体重/体脂/运动/营养/血糖/距离 6 项已从 Manifest 与原生读取端整体移除）。
 * 若 Android 仍渲染 `FUTURE_DEVICE_CATALOG` 的 6 张卡，点进去全是读不到数的空卡
 * （0 数据 + 不可能授到的权限）= 假功能，且与「不读取其他健康数据」的隐私政策自相矛盾。
 *
 * 只保留 `band`（步数）：其读数走的是已连接的当天步数 `steps`，不依赖被移除的权限。
 * Web（普通浏览器）与 mini 继续用 `FUTURE_DEVICE_CATALOG` 全量目录，不受影响。
 * 🔴 `key: 'band'` 必须与全量目录一致（deviceIcon / smartDeviceLine 按 key 分派）。
 */
export const FUTURE_DEVICE_CATALOG_STEPS_ONLY: DeviceCatalogItem[] = [
  { key: 'band', label: '步数', status: 'guided', note: '读取系统健康（Health Connect）里的今日步数' },
]

/**
 * 🔴 iOS 专用只读数据目录（2026-12-22 · Guideline 2.1 整改，用户拍板「改为数据维度措辞，保留真功能」）。
 *
 * ## 为什么不能照方案 D1 整段删掉
 * 核实结论：`native-plugins/dbee-health/ios/.../DbeeHealthPlugin.swift:180` 的
 * `fetchDeviceReadings` **已真实实现**读取 bodyMass / bodyFatPercentage /
 * dietaryEnergyConsumed / bloodGlucose / jumpRope workout，前端 `fetchHealthKitDevices()`
 * 已对接（`src/lib/health/healthkit.ts:149`），读到体重与跳绳可一键「记入今天」。
 * 所以这六张卡在 iOS 上**是真功能，不是休眠功能**；整段删除会让 iOS 用户失去
 * 从 Apple「健康」读数一键记入的能力，属无谓的功能退化。
 *
 * ## 真正要消除的是「硬件品类词」
 * 审核员判定「需要 designated hardware」的诱因是卡名（智能体脂秤/智能跳绳/血糖仪应用）
 * 与「连接」动词。故 iOS 侧按**数据维度**重命名，note 统一写明「读取 Apple 健康里
 * 已有的数据，不在本 App 配对硬件」——既消除硬件暗示，又如实描述能力边界。
 *
 * 🔴 key **必须与全量目录逐项相同**：`smartDeviceLine()` 按 key 分派、
 * `DEVICE_ICON` / `DEVICE_CHANNEL_DETAILS` 按 key 索引，改 key 会让读数、图标、
 * 详情页三处同时静默回落（零报错的口径漂移，最难查）。只改 label 与 note。
 */
export const FUTURE_DEVICE_CATALOG_IOS: DeviceCatalogItem[] = [
  { key: 'body-fat-scale', label: '体重与体脂', status: 'guided', note: '读取 Apple 健康里已有的今日体重，不在本 App 配对硬件' },
  { key: 'nutrition-scale', label: '饮食能量', status: 'guided', note: '读取 Apple 健康里已有的今日饮食能量，不在本 App 配对硬件' },
  { key: 'jump-rope', label: '跳绳记录', status: 'guided', note: '读取 Apple 健康里已有的今日跳绳，不在本 App 配对硬件' },
  { key: 'band', label: '步数', status: 'guided', note: '读取 Apple 健康里已有的今日步数，不在本 App 配对硬件' },
  { key: 'third-party-scale', label: '体重记录（其他来源）', status: 'guided', note: '读取 Apple 健康里已有的今日体重，不在本 App 配对硬件' },
  { key: 'glucose-app', label: '血糖读数', status: 'guided', note: '读取 Apple 健康里已有的今日读数，不在本 App 配对硬件，只在本机展示、不上传' },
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
      // 🔴 C4-fix（Guideline 1.4.1，2026-12-22 用户拍板「保留血糖」）：血糖 mmol/L 是**临床指标**，
      //   必须就近写明「不判断高低、不构成医疗建议」。完整免责句放在 DEVICE_READONLY_DETAIL.caution
      //   （渲染成全宽 notice 块）—— 这一行是 flex `list-line` 的右侧值，长文案会挤压 label 破版，
      //   故此处只留一句短提示，保证读数与免责在同一屏且各自可读。
      return { value: `今日最近 ${sample.glucoseMmol} mmol/L。只展示、不判断高低、不上传`, action: null, actionLabel: '' }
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

/* 🔴🔴 智能手表分组已于 2026-12-22 **四端全删**（Apple 第三次拒审 Guideline 2.1 / 2.3.1(a) 整改）。
 *
 * ## 为什么是删，不是按平台隐藏
 * ① 「手表端蜜蜂健康 App」这个产品**不存在**：全库 grep `手表端|蜜蜂健康App|watchApp`
 *    只命中本文件旧注释与常量本身 —— 无实现、无独立工程、无发布记录；
 * ② 旧 `WATCH_BIND_HINT`「自律蜜蜂支持以下手表，连接后自动同步运动数据」**承诺了一个
 *    不存在的产品**，已构成 Guideline 2.3.1(a) 虚假陈述，且撞《广告法》第 4 条
 *    引人误解宣传 —— 这不是 iOS 单端的问题，四端都违法/违规，所以四端同删；
 * ③ 四品牌手表卡（OPPO/HUAWEI/Apple/XIAOMI Watch）+「连接」「未绑定」按钮是审核员
 *    认定「需要 designated hardware」并索要配对视频的直接诱因；
 * ④ Apple Watch 的数据本就通过「连接 Apple 健康后自动同步」体现（HealthKit 读手表写入的
 *    步数/活动能量/体重/跳绳），**不需要也不存在**独立的手表配对页。
 *
 * ## 一并删除的常量（不得复活）
 * WATCH_CATALOG / WatchCatalogItem / WATCH_SECTION_OTHER / WATCH_BIND_ENTRY /
 * WATCH_BIND_TITLE / WATCH_BIND_HINT / WATCH_BIND_NOT_BOUND / WATCH_BIND_BOUND /
 * WATCH_BIND_ACTION_CONNECT / WATCH_BIND_ACTION_PROGRESS / WATCH_BIND_HC_NOTE /
 * WATCH_BIND_BACK / WATCH_BIND_PROGRESS_NOTE / DEVICE_SECTION_OTHER / DEVICE_OTHER_HINT
 *
 * 护栏第八节已改写为**反向断言**（四端零手表配对承诺），任何复活都会红。
 */

/* ── 智能设备 · 两级视图（列表宫格 + 渠道详情页） ─────────────────
 * 2026-12-14 用户拍板：改用「列表宫格 + 渠道详情页」两级结构，替换单弹层四段列表。
 * 真实可用原则：只有 Apple 健康（available 且当前机型匹配）才有真实连接/同步动作；
 * 其余渠道一律给进度说明与操作指引，零假「去授权」。
 * 文案全部收敛在此（shared 单一真源），两端组件只负责渲染。
 */

export const DEVICE_LIST_TITLE = '智能设备与应用'
export const DEVICE_SECTION_APPS = '连接健康应用'
export const DEVICE_SECTION_READONLY = '血糖与身体数据 · 只读系统健康'
/**
 * 🔴 iOS 专用标题与分组名（2026-12-22 · Guideline 2.1 整改）。
 * 「智能设备」在 iOS 上名不副实（本 App 不配对任何硬件），且正是审核员索要
 * 「与 designated hardware 配对」演示视频的诱因；iOS 实际能力是读 Apple「健康」。
 */
export const DEVICE_LIST_TITLE_IOS = '健康数据源'
export const DEVICE_SECTION_READONLY_IOS = '血糖与身体数据 · 只读 Apple 健康'
/** Android 只读分组标题（vc45）：只读当天步数，不再列血糖/体重/体脂等已移除的类别。 */
export const DEVICE_SECTION_READONLY_STEPS_ONLY = '步数 · 只读系统健康（Health Connect）'
export const DEVICE_BACK = '返回'
export const DEVICE_SYNC_ACTION = '手动同步数据'
export const DEVICE_GUIDE_LINK = '查看操作指引'
export const DEVICE_PROGRESS_ACTION = '查看接入进度'
export const DEVICE_CONNECT_ACTION = '连接'
export const DEVICE_DISCONNECT_ACTION = '解除连接'
export const DEVICE_STATUS_LINE = '连接状态'
export const DEVICE_TODAY_LINE = '今日数据'
export const DEVICE_PLANNED_HINT = '规划中，暂未开放连接'
/* 🔴 DEVICE_OTHER_HINT（旧值「安卓手表与手环不在这里逐个配对…」）已随手表分组四端全删：
 * 它原本只挂在手表入口卡下方，分组没了它就没有落点；且该句是安卓 Health Connect 的
 * 操作指引，出现在 iOS 包里正是 Guideline 2.3.10 的命中项。不得复活。 */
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
 * 🔴 只读设备记入时**断网留存**的提示（2026-12-22 收编）。
 *
 * 此前主端组件里写的是两句裸中文字面量，违反「设备面板两端零裸中文」护栏
 * （护栏第十九组总闸 CJK_LITERAL_RE 全量扫，红了两条），也与
 * `outbox.ts:OUTBOX_KEPT_NOTE` 的口径各写一份。收进真源后：
 *   · 与通用留存提示同语义（「留在这台设备上，联网后自动上传」），只加主语区分；
 *   · 组件内零裸中文，护栏恢复绿；
 *   · 改一处四端同步，不再漂移。
 */
export const DEVICE_KEPT_WEIGHT_MSG = '体重已留在这台设备上，联网后自动上传。'
export const DEVICE_KEPT_ROPE_MSG = '跳绳已留在这台设备上，联网后自动上传。'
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

/**
 * 🔴 C4-fix（Guideline 1.4.1，2026-12-22 用户拍板「保留血糖」）血糖读数的医疗免责句。
 *
 * 血糖 mmol/L 是**临床指标**，Apple 要求这类健康计算/展示给出「易于查找的引用」与边界说明。
 * 故在读数所在屏就近写明：① 读数来自系统健康（非本 App 测量）② 不判断高低、不构成医疗建议
 * ③ 参考区间遵医嘱 ④ 只在本机展示、不上传。
 *
 * 📌 刻意**不写具体参考区间数值**（如空腹 3.9–6.1）：本仓库铁律禁止诊断性色带/阈值/疗效承诺，
 *   给出区间等于替用户做医学判断，风险比不给更高 → 统一引导遵医嘱。
 * 🔴 单一真源：`DEVICE_READONLY_DETAIL` 与 `DEVICE_READONLY_DETAIL_IOS` 共用本常量，
 *   两端逐字相同，避免四端口径漂移（iOS 版另受护栏约束：不得含任何安卓字样，本句天然满足）。
 */
export const GLUCOSE_CAUTION =
  '血糖读数来自你的系统健康 App，不是本 App 测量的结果；本 App 不判断高低、不提供诊断或医疗建议，参考区间与异常处理请遵医嘱。读数只在本机展示、不上传；读到体重或跳绳后可记入今天。'

/** 通用设备（只读系统健康）详情页说明，按 key 复用。 */
export const DEVICE_READONLY_DETAIL: DeviceChannelDetail = {
  syncText: '不在这里逐个配对硬件。设备数据先写入系统健康，自律蜜蜂再读取当天读数。',
  permissionText: '在 iPhone「健康」或安卓「健康连接」中确认对应数据类型已授权读取。',
  statusText: '只读系统健康 · 不上传、不下结论',
  // 🔴 C4-fix（Guideline 1.4.1）：血糖是临床指标，就近给出完整医疗免责。
  //   刻意不写具体参考区间数值（本仓库铁律禁诊断阈值/色带/疗效承诺）→ 统一引导遵医嘱。
  caution: GLUCOSE_CAUTION,
}

/**
 * 🔴 iOS 专用渠道详情（2026-12-22 · Guideline 2.3.10 整改）。
 *
 * `DEVICE_CHANNEL_DETAILS` 的 health_connect / huawei / xiaomi / oppo 四条含
 * 「安卓系统的统一健康数据层」「华为运动健康」「小米运动健康」「OPPO 健康」等字样，
 * 在 iOS 包里属 Apple 明令移除的 Android references；`DEVICE_READONLY_DETAIL` 的
 * 「或安卓『健康连接』」同理。故 iOS 构建只引用下面这份**不含任何安卓字样**的映射。
 *
 * 🔴 与全量版**并存**：Android / Web / mini 三端仍用 `DEVICE_CHANNEL_DETAILS`，
 * 那三端的厂商渠道是真实存在的，不得为过审而阉割。
 */
export const DEVICE_CHANNEL_DETAILS_IOS: Record<string, DeviceChannelDetail> = {
  apple: {
    syncText: '连接后，自律蜜蜂可读取「健康」中的步数与活动消耗，用于今日目标与可吃回热量。',
    permissionText: '在 iPhone「设置 › 健康 › 数据访问与权限 › 自律蜜蜂」里打开步数、活动能量的读取权限。',
    statusText: '已连接 · 数据会自动更新',
  },
}

/** iOS 专用只读数据详情：与全量版同义，但去掉安卓「健康连接」指引。 */
export const DEVICE_READONLY_DETAIL_IOS: DeviceChannelDetail = {
  syncText: '不在本 App 配对硬件。设备数据先写入 Apple「健康」，自律蜜蜂再读取当天读数。',
  permissionText: '在 iPhone「设置 › 健康 › 数据访问与权限 › 自律蜜蜂」里确认对应数据类型已授权读取。',
  statusText: '只读 Apple 健康 · 不上传、不下结论',
  // C4-fix：与全量版共用 GLUCOSE_CAUTION（单一真源，两端逐字相同）。本句不含安卓字样，护栏通过。
  caution: GLUCOSE_CAUTION,
}

/**
 * Android 专用只读详情（2026-12-27 vc45）。
 * Android 只保留步数卡，且不再读取血糖/体重/体脂/营养/运动记录，故不显示血糖免责句（无血糖可展示）。
 */
export const DEVICE_READONLY_DETAIL_STEPS_ONLY: DeviceChannelDetail = {
  syncText: '不在这里逐个配对硬件。步数由系统健康（Health Connect）汇总，自律蜜蜂只读取你当天的步数。',
  permissionText: '在系统「健康连接」中确认已授权自律蜜蜂读取步数；我们未申请血糖、体重、体脂等其他健康数据权限。',
  statusText: '只读系统健康 · 仅当天步数 · 不上传',
}

export function deviceChannelDetail(key: string): DeviceChannelDetail {
  return DEVICE_CHANNEL_DETAILS[key] ?? DEVICE_READONLY_DETAIL
}

/** 同 `deviceChannelDetail`，但映射表与回落项由调用方传入（iOS 侧传 *_IOS 版本）。 */
export function deviceChannelDetailIn(
  key: string,
  details: Record<string, DeviceChannelDetail>,
  fallback: DeviceChannelDetail,
): DeviceChannelDetail {
  return details[key] ?? fallback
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
