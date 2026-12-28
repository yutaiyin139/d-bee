import { useEffect, useState } from 'react'
import { Sheet } from './Sheet'
import {
  SMART_DEVICE_SECTION_STATUS, SMART_DEVICE_NOT_CONNECTED,
  SMART_DEVICE_CONNECTED, SMART_DEVICE_LABEL_STEPS, SMART_DEVICE_LABEL_ACTIVITY,
  SMART_DEVICE_WEB_HINT,
  DEVICE_STATUS_LABEL, healthCatalogKeyForVendorIn, healthAppsVisibleForVendor,
  HEALTH_RECORD_LOAD_ERROR, HEALTH_RECORD_LABELS, HEALTH_RECORD_UNITS,
  DEVICE_LIST_TITLE, DEVICE_LIST_TITLE_IOS, DEVICE_SECTION_APPS,
  DEVICE_SECTION_READONLY, DEVICE_SECTION_READONLY_IOS,
  DEVICE_BACK, DEVICE_GUIDE_LINK, DEVICE_STATUS_LINE, DEVICE_TODAY_LINE,
  DEVICE_DISCONNECT_ACTION, DEVICE_PLANNED_HINT,
  DEVICE_SYNCED_MSG, DEVICE_CURRENT_VENDOR_PREFIX, DEVICE_RECORD_LINE, DEVICE_BRAND_MARK,
  DEVICE_SAVED_WEIGHT_MSG, DEVICE_SAVED_ROPE_MSG, DEVICE_RECORD_FAILED_MSG,
  DEVICE_KEPT_WEIGHT_MSG, DEVICE_KEPT_ROPE_MSG,
  DEVICE_ROPE_EXERCISE_NAME, DEVICE_WEIGHT_NOTE,
  deviceIcon, deviceChannelDetailIn, deviceCta, type DeviceCta,
  smartDeviceLine, type SmartDeviceSample,
  // 🔴 平台分叉的两套目录/详情真源（2026-12-22 · Guideline 2.3.10 / 2.1 整改）。
  // 全量版含安卓厂商渠道，iOS 版只含 Apple —— 选择一律用**与字面量直接比较**，
  // 让 rollup 摇掉未选中一侧（见 src/globals.d.ts 的 __TARGET_PLATFORM__ 纪律段）。
  HEALTH_APP_CATALOG, HEALTH_APP_CATALOG_IOS,
  FUTURE_DEVICE_CATALOG, FUTURE_DEVICE_CATALOG_IOS, FUTURE_DEVICE_CATALOG_STEPS_ONLY,
  DEVICE_CHANNEL_DETAILS, DEVICE_CHANNEL_DETAILS_IOS,
  DEVICE_READONLY_DETAIL, DEVICE_READONLY_DETAIL_IOS, DEVICE_READONLY_DETAIL_STEPS_ONLY,
  DEVICE_SECTION_READONLY_STEPS_ONLY,
} from '@dbee/shared'
import { syncFromHealth, estimateActivityKcal, fetchSmartDeviceReadings } from '../lib/health'
import { isAndroid } from '../lib/platform'
import { addExercise, deleteExercise, listExerciseByDate, saveProfile } from '../lib/api'
import { saveExerciseOrKeep, saveWeightOrKeep } from '../lib/outboxQueue'
import { exerciseKcal, todayKey } from '../lib/nutrition'
import type { Profile } from '../types'

interface SmartDeviceSheetProps {
  onClose: () => void
  connected: boolean
  connectable: boolean
  vendorLabel: string
  /** 当前机型 vendor；真实连接只对命中当前机型的渠道开放 */
  vendorKey: string
  steps: number | null
  weightKg: number | null
  heightCm: number | null
  onConnect: () => void
  onDisconnect: () => void
  /** 记入体重后同步档案，让热量目标按新体重重算 */
  onProfileChanged?: (profile: Profile) => void
}

const ICON_BASE = '/brand-icons/'

/* 🔴🔴 构建期平台分叉（2026-12-22 · Apple 第三次拒审 Guideline 2.3.10 / 2.1 整改）。
 *
 * ## 为什么必须在这里做，而不是运行时 if (isIOS())
 * Apple 的原话是 *"remove Android references from the **binary**"*。运行时隐藏只让
 * 界面看不到，字符串常量仍在 bundle 里，静态扫描照样命中 → 第四次拒审。
 * 只有构建期常量能让 rollup/terser 把未选中一侧**连同字符串一起**消除。
 *
 * ## 为什么用「与字面量直接比较」而不是先赋值给变量
 * `const IS_IOS = __TARGET_PLATFORM__ === 'ios'` 会让折叠依赖跨变量的常量传播，
 * 不保证成立；直接比较是 vite define + esbuild 折叠的确定形态（legal.ts 同纪律）。
 *
 * ## iOS 侧删掉了什么、为什么
 * ① 安卓厂商渠道（华为/小米/OPPO/Health Connect）：iOS 上物理不可能连接，
 *    列出来既是 Android reference 也是点了必然失败的假功能；
 * ② 六张只读卡改用**数据维度**措辞（体重与体脂/饮食能量/跳绳记录/步数/…）：
 *    核实 Swift 插件 `fetchDeviceReadings` 已真实实现读取，功能**保留**，
 *    只把「智能体脂秤」这类硬件品类词去掉 —— 那正是审核员索要
 *    「与 designated hardware 配对」演示视频的诱因；
 * ③ 手表分组：四端全删（「手表端蜜蜂健康 App」不存在，旧文案属虚假陈述）。
 */
const HEALTH_APPS = __TARGET_PLATFORM__ === 'ios' ? HEALTH_APP_CATALOG_IOS : HEALTH_APP_CATALOG
/* 🔴 2026-12-27 vc45：Android 只读目录收窄为 1 项（步数）。
 *   Android 端已移除体重/体脂/运动/营养/血糖/距离 6 项 HC 读权限，
 *   若仍渲染全量 6 张卡 → 全是读不到数的空卡 + 与隐私政策「不读取其他健康数据」矛盾。
 *   iOS 用 *_IOS 分叉；Web（普通浏览器）维持全量目录不变。
 *   🔴 嵌套条件沿用既有纪律：首判必须是 `__TARGET_PLATFORM__ === 'ios'`，非 iOS 再叠加运行时
 *      isAndroid() 区分原生安卓与 Web → iOS 构建时外层恒真，Android 分支连同字符串被折叠消除。 */
const READONLY_DEVICES =
  __TARGET_PLATFORM__ === 'ios'
    ? FUTURE_DEVICE_CATALOG_IOS
    : isAndroid()
      ? FUTURE_DEVICE_CATALOG_STEPS_ONLY
      : FUTURE_DEVICE_CATALOG
const CHANNEL_DETAILS = __TARGET_PLATFORM__ === 'ios' ? DEVICE_CHANNEL_DETAILS_IOS : DEVICE_CHANNEL_DETAILS
const READONLY_FALLBACK =
  __TARGET_PLATFORM__ === 'ios'
    ? DEVICE_READONLY_DETAIL_IOS
    : isAndroid()
      ? DEVICE_READONLY_DETAIL_STEPS_ONLY
      : DEVICE_READONLY_DETAIL
const SHEET_TITLE = __TARGET_PLATFORM__ === 'ios' ? DEVICE_LIST_TITLE_IOS : DEVICE_LIST_TITLE
const SECTION_READONLY =
  __TARGET_PLATFORM__ === 'ios'
    ? DEVICE_SECTION_READONLY_IOS
    : isAndroid()
      ? DEVICE_SECTION_READONLY_STEPS_ONLY
      : DEVICE_SECTION_READONLY

/**
 * 智能设备与健康数据源：列表宫格 + 渠道详情页两级（2026-12-14 拍板；
 * 2026-12-22 按平台分叉目录、删除手表分组）。
 * 真实可用：只有 available 且命中当前机型的渠道才有真实连接/同步动作，
 * 其余仅给进度说明与操作指引；官方 logo 取 public/brand-icons。
 */
export function SmartDeviceSheet({
  onClose, connected, connectable, vendorLabel, vendorKey, steps, weightKg, heightCm, onConnect, onDisconnect,
  onProfileChanged,
}: SmartDeviceSheetProps) {
  const [liveSteps, setLiveSteps] = useState<number | null>(steps)
  const [liveActive, setLiveActive] = useState<number | null>(null)
  const [error, setError] = useState(false)
  const [detailKey, setDetailKey] = useState('')
  const [sample, setSample] = useState<SmartDeviceSample | null>(null)
  const [deviceMsg, setDeviceMsg] = useState('')
  const [deviceBusy, setDeviceBusy] = useState(false)

  useEffect(() => {
    if (!connected || steps != null) return
    let alive = true
    void syncFromHealth().then((h) => {
      if (!alive) return
      setLiveSteps(h.steps)
      setLiveActive(h.activeKcal)
    }).catch(() => { if (alive) setError(true) })
    return () => { alive = false }
  }, [connected, steps])

  useEffect(() => {
    if (!connected) return
    let alive = true
    void fetchSmartDeviceReadings().then((s) => { if (alive) setSample(s) })
    return () => { alive = false }
  }, [connected])

  async function recordDevice(action: 'save-weight' | 'save-rope') {
    if (!sample || deviceBusy) return
    setDeviceBusy(true)
    setDeviceMsg('')
    try {
      if (action === 'save-weight' && sample.weightKg != null) {
        const kg = sample.weightKg
        const weightKept = await saveWeightOrKeep(todayKey(), kg, DEVICE_WEIGHT_NOTE)
        if (weightKept === 'kept') {
          setDeviceMsg(DEVICE_KEPT_WEIGHT_MSG)
          return
        }
        const saved = await saveProfile({ current_weight_kg: kg })
        onProfileChanged?.(saved)
        setDeviceMsg(DEVICE_SAVED_WEIGHT_MSG)
      }
      if (action === 'save-rope' && sample.jumpMinutes != null && sample.jumpMinutes > 0) {
        const date = todayKey()
        const minutes = sample.jumpMinutes
        const existing = await listExerciseByDate(date)
        const oldIds = existing.filter((e) => e.name === DEVICE_ROPE_EXERCISE_NAME && e.id != null).map((e) => e.id as number)
        const ropeKept = await saveExerciseOrKeep({
          log_date: date,
          name: DEVICE_ROPE_EXERCISE_NAME,
          minutes,
          calories: exerciseKcal(DEVICE_ROPE_EXERCISE_NAME, minutes, sample.weightKg ?? weightKg),
        })
        if (ropeKept === 'kept') {
          setDeviceMsg(DEVICE_KEPT_ROPE_MSG)
          return
        }
        for (const id of oldIds) await deleteExercise(id, date)
        setDeviceMsg(DEVICE_SAVED_ROPE_MSG)
      }
    } catch {
      setDeviceMsg(DEVICE_RECORD_FAILED_MSG)
    } finally {
      setDeviceBusy(false)
    }
  }

  const deviceSteps = liveSteps ?? steps
  const shownSteps = deviceSteps ?? 0
  const estimated = estimateActivityKcal(shownSteps, weightKg, heightCm)
  const activeKcal = liveActive != null && liveActive > 0 ? Math.round(liveActive) : estimated

  const currentCatalogKey = healthCatalogKeyForVendorIn(vendorKey, HEALTH_APPS)
  /* 🔴 2026-12-23 用户拍板：健康应用宫格按当前设备收敛（安卓手机不列 Apple 健康，
   * 华为机不列 OPPO/小米/系统健康——无 GMS 装不了，反之依然）。
   * 过滤规则单一真源在 shared 的 healthAppsVisibleForVendor()；
   * Web（vendor='web'）返回空 → 宫格整体隐藏，只留 SMART_DEVICE_WEB_HINT 一句说明，
   * 不列一堆点了没反应的假项（铁律 #13 零假功能）。
   * iOS 构建下 HEALTH_APPS 本就是 *_IOS 目录（仅 apple），过滤是恒等，行为零变化。 */
  const visibleApps = healthAppsVisibleForVendor(vendorKey, HEALTH_APPS)
  const channel = HEALTH_APPS.find((d) => d.key === detailKey)
  const readonlyItem = READONLY_DEVICES.find((d) => d.key === detailKey)
  const detail = deviceChannelDetailIn(detailKey, CHANNEL_DETAILS, READONLY_FALLBACK)
  const readonlyLine = readonlyItem ? smartDeviceLine(detailKey, sample, deviceSteps, 'app') : null
  const title = channel ? channel.label : readonlyItem ? readonlyItem.label : SHEET_TITLE

  function runCta(cta: DeviceCta) {
    if (cta.kind === 'connect') onConnect()
    else if (cta.kind === 'sync') {
      void syncFromHealth().then((h) => {
        setLiveSteps(h.steps)
        setLiveActive(h.activeKcal)
        setDeviceMsg(DEVICE_SYNCED_MSG)
      }).catch(() => setError(true))
    }
  }

  return (
    <Sheet title={title} onClose={onClose}>
      {detailKey ? (
        <>
          <div className="list-line dev-back" onClick={() => setDetailKey('')} role="button" tabIndex={0}>
            <span>‹ {DEVICE_BACK}</span>
          </div>
          <div className="dev-detail-card">
            <div className="dev-link-logos">
              <span className="dev-brand">{DEVICE_BRAND_MARK}</span>
              <span className="dev-link">—</span>
              <img className="dev-logo" src={ICON_BASE + deviceIcon(detailKey)} alt="" width={48} height={48} />
            </div>
            <p className="dev-para">{detail.syncText}</p>
            <p className="dev-para">{detail.permissionText}</p>
          </div>

          {channel && (
            <div className="notice info" style={{ marginTop: 12 }}>
              {connected && currentCatalogKey === detailKey ? detail.statusText : `${DEVICE_STATUS_LABEL[channel.status]} · ${channel.note}`}
            </div>
          )}
          {detail.caution && <div className="notice warn" style={{ marginTop: 8 }}>{detail.caution}</div>}

          {channel && connected && currentCatalogKey === detailKey && (
            <div className="card" style={{ marginTop: 12 }}>
              <div className="section-title">{DEVICE_TODAY_LINE}</div>
              <div className="list-line"><span>{SMART_DEVICE_LABEL_STEPS}</span><span className="val">{shownSteps} {HEALTH_RECORD_UNITS.step}</span></div>
              <div className="list-line"><span>{SMART_DEVICE_LABEL_ACTIVITY}</span><span className="val">{activeKcal} {HEALTH_RECORD_UNITS.kcal}</span></div>
            </div>
          )}

          {readonlyLine && (
            <div className="card" style={{ marginTop: 12 }}>
              <div className="list-line">
                <span>{DEVICE_STATUS_LINE}</span>
                <span className="val" style={{ fontSize: 12, color: 'var(--ink-3)' }}>{readonlyLine.value || DEVICE_STATUS_LABEL[readonlyItem!.status]}</span>
              </div>
              {readonlyLine.action && (
                <div className="list-line">
                  <span>{DEVICE_RECORD_LINE}</span>
                  <button className="btn-text" disabled={deviceBusy} onClick={() => void recordDevice(readonlyLine.action!)}>
                    {readonlyLine.actionLabel}
                  </button>
                </div>
              )}
            </div>
          )}

          {channel && (() => {
            const isCurrentVendor = channel.key === currentCatalogKey
            const cta = deviceCta(channel.status, isCurrentVendor, connectable, connected)
            return (
              <>
                {cta.kind === 'connect' || cta.kind === 'sync' ? (
                  <button className="dev-cta" onClick={() => runCta(cta)}>{cta.label}</button>
                ) : cta.kind === 'hint' ? (
                  <div className="helper" style={{ textAlign: 'center', marginTop: 16 }}>{cta.label}</div>
                ) : (
                  <div className="dev-cta disabled">{cta.label}</div>
                )}
                {cta.kind === 'connect' && <div className="helper" style={{ textAlign: 'center', marginTop: 10 }}>{DEVICE_GUIDE_LINK}</div>}
                {cta.kind === 'sync' && (
                  <div className="list-line dev-back" onClick={onDisconnect} role="button" tabIndex={0} style={{ marginTop: 12 }}>
                    <span>{DEVICE_DISCONNECT_ACTION}</span><span className="val">›</span>
                  </div>
                )}
                {channel.status === 'planned' && <div className="helper" style={{ textAlign: 'center' }}>{DEVICE_PLANNED_HINT}</div>}
              </>
            )
          })()}
          {deviceMsg && <div className="notice info" style={{ marginTop: 8 }}>{deviceMsg}</div>}
          {error && <div className="notice err" style={{ marginTop: 8 }}>{HEALTH_RECORD_LOAD_ERROR}</div>}
        </>
      ) : (
        <>
          <div className="section-title">{SMART_DEVICE_SECTION_STATUS}</div>
          <div className="card">
            <div className="list-line">
              <span>{HEALTH_RECORD_LABELS.healthStatus}</span>
              <span className="val">{connected ? `${SMART_DEVICE_CONNECTED} · ${vendorLabel}` : SMART_DEVICE_NOT_CONNECTED}</span>
            </div>
            <div className="list-line"><span>{SMART_DEVICE_LABEL_STEPS}</span><span className="val">{connected ? `${shownSteps} ${HEALTH_RECORD_UNITS.step}` : '—'}</span></div>
            <div className="list-line"><span>{SMART_DEVICE_LABEL_ACTIVITY}</span><span className="val">{connected ? `${activeKcal} ${HEALTH_RECORD_UNITS.kcal}` : '—'}</span></div>
          </div>

          <div className="section-title">{DEVICE_SECTION_APPS}</div>
          {visibleApps.length > 0 ? (
            <div className="dev-grid">
              {visibleApps.map((d) => (
                <div className="dev-card" key={d.key} onClick={() => setDetailKey(d.key)} role="button" tabIndex={0}>
                  <img className="dev-icon" src={ICON_BASE + deviceIcon(d.key)} alt="" width={40} height={40} />
                  <div className="dev-card-main">
                    <span className="dev-card-name">{d.label}</span>
                    <span className={d.status === 'available' && d.key === currentCatalogKey ? 'dev-card-status ok' : 'dev-card-status'}>
                      {d.key === currentCatalogKey ? DEVICE_CURRENT_VENDOR_PREFIX : ''}{DEVICE_STATUS_LABEL[d.status]}
                    </span>
                  </div>
                  <span className="dev-arrow">›</span>
                </div>
              ))}
            </div>
          ) : (
            /* Web（普通浏览器）：本机连不了任何健康应用，宫格整体隐藏、只留一句说明。
             * 文案取 shared 真源 SMART_DEVICE_WEB_HINT，零裸中文（护栏第十九组总闸）。 */
            <div className="helper">{SMART_DEVICE_WEB_HINT}</div>
          )}

          <div className="section-title">{SECTION_READONLY}</div>
          <div className="dev-grid">
            {READONLY_DEVICES.map((d) => (
              <div className="dev-card" key={d.key} onClick={() => setDetailKey(d.key)} role="button" tabIndex={0}>
                <img className="dev-icon" src={ICON_BASE + deviceIcon(d.key)} alt="" width={40} height={40} />
                <div className="dev-card-main">
                  <span className="dev-card-name">{d.label}</span>
                  <span className="dev-card-status">{DEVICE_STATUS_LABEL[d.status]}</span>
                </div>
                <span className="dev-arrow">›</span>
              </div>
            ))}
          </div>
        </>
      )}
    </Sheet>
  )
}
