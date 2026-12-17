import { useEffect, useState } from 'react'
import { Sheet } from './Sheet'
import {
  SMART_DEVICE_SECTION_STATUS, SMART_DEVICE_NOT_CONNECTED,
  SMART_DEVICE_CONNECTED, SMART_DEVICE_LABEL_STEPS, SMART_DEVICE_LABEL_ACTIVITY,
  DEVICE_STATUS_LABEL, HEALTH_APP_CATALOG, FUTURE_DEVICE_CATALOG, healthCatalogKeyForVendor,
  HEALTH_RECORD_LOAD_ERROR, HEALTH_RECORD_LABELS, HEALTH_RECORD_UNITS,
  WATCH_CATALOG, WATCH_BIND_ENTRY, WATCH_BIND_TITLE,
  WATCH_BIND_HINT, WATCH_BIND_NOT_BOUND, WATCH_BIND_BOUND,
  WATCH_BIND_ACTION_CONNECT, WATCH_BIND_ACTION_PROGRESS, WATCH_BIND_HC_NOTE,
  WATCH_BIND_BACK, WATCH_BIND_PROGRESS_NOTE,
  DEVICE_LIST_TITLE, DEVICE_SECTION_APPS, DEVICE_SECTION_READONLY, DEVICE_SECTION_OTHER,
  DEVICE_BACK, DEVICE_GUIDE_LINK, DEVICE_STATUS_LINE, DEVICE_TODAY_LINE,
  DEVICE_OTHER_HINT, DEVICE_DISCONNECT_ACTION, DEVICE_PLANNED_HINT,
  DEVICE_SYNCED_MSG, DEVICE_CURRENT_VENDOR_PREFIX, DEVICE_RECORD_LINE, DEVICE_BRAND_MARK,
  DEVICE_SAVED_WEIGHT_MSG, DEVICE_SAVED_ROPE_MSG, DEVICE_RECORD_FAILED_MSG,
  DEVICE_ROPE_EXERCISE_NAME, DEVICE_WEIGHT_NOTE,
  deviceIcon, deviceChannelDetail, deviceCta, type DeviceCta,
  smartDeviceLine, type SmartDeviceSample,
} from '@dbee/shared'
import { syncFromHealth, estimateActivityKcal, fetchSmartDeviceReadings } from '../lib/health'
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

/**
 * 智能设备与应用：列表宫格 + 渠道详情页两级（2026-12-14 拍板）。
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
  const [watchView, setWatchView] = useState(false)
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
          setDeviceMsg('体重已留在这台设备上，联网后自动上传。')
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
          setDeviceMsg('跳绳已留在这台设备上，联网后自动上传。')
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

  // 手表品牌状态复用健康应用目录（单一真源），不另造状态机
  const healthFor = (key: string) => HEALTH_APP_CATALOG.find((d) => d.key === key)
  const currentCatalogKey = healthCatalogKeyForVendor(vendorKey)
  const channel = HEALTH_APP_CATALOG.find((d) => d.key === detailKey)
  const readonlyItem = FUTURE_DEVICE_CATALOG.find((d) => d.key === detailKey)
  const detail = deviceChannelDetail(detailKey)
  const readonlyLine = readonlyItem ? smartDeviceLine(detailKey, sample, deviceSteps, 'app') : null
  const title = watchView ? WATCH_BIND_TITLE : channel ? channel.label : readonlyItem ? readonlyItem.label : DEVICE_LIST_TITLE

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
      {watchView || detailKey ? (
        <>
          <div className="list-line dev-back" onClick={() => { setWatchView(false); setDetailKey('') }} role="button" tabIndex={0}>
            <span>‹ {watchView ? WATCH_BIND_BACK : DEVICE_BACK}</span>
          </div>
          {watchView ? (
            <>
              <div className="helper" style={{ marginTop: 8, marginBottom: 12 }}>{WATCH_BIND_HINT}</div>
              <div className="dev-grid single">
                {WATCH_CATALOG.map((w) => {
                  const app = healthFor(w.key)
                  const status = app?.status ?? 'planned'
                  const isApple = w.key === 'apple'
                  const canBindApple = isApple && connectable && !connected && healthCatalogKeyForVendor(vendorKey) === 'apple'
                  const boundApple = isApple && connected
                  return (
                    <div className="dev-card" key={w.key}>
                      <img className="dev-icon" src={ICON_BASE + deviceIcon(w.key)} alt="" width={40} height={40} />
                      <div className="dev-card-main">
                        <span className="dev-card-name">{w.label}</span>
                        <span className="dev-card-status">{app ? DEVICE_STATUS_LABEL[status] : WATCH_BIND_NOT_BOUND}</span>
                        <span className="dev-card-note">{w.statusNote}</span>
                      </div>
                      {canBindApple ? (
                        <button className="dev-mini-btn" onClick={onConnect}>{WATCH_BIND_ACTION_CONNECT}</button>
                      ) : boundApple ? (
                        <span className="dev-card-status ok">{WATCH_BIND_BOUND}</span>
                      ) : (
                        <span className="dev-card-note">{WATCH_BIND_ACTION_PROGRESS}</span>
                      )}
                    </div>
                  )
                })}
              </div>
              <div className="helper" style={{ marginTop: 12 }}>{WATCH_BIND_HC_NOTE}</div>
              <div className="helper" style={{ marginTop: 8 }}>{WATCH_BIND_PROGRESS_NOTE}</div>
            </>
          ) : (
            <>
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
          )}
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
          <div className="dev-grid">
            {HEALTH_APP_CATALOG.map((d) => (
              <div className="dev-card" key={d.key} onClick={() => setDetailKey(d.key)} role="button" tabIndex={0}>
                <img className="dev-icon" src={ICON_BASE + deviceIcon(d.key)} alt="" width={40} height={40} />
                <div className="dev-card-main">
                  <span className="dev-card-name">{d.label}</span>
                  <span className={d.status === 'available' && d.key === currentCatalogKey ? 'dev-card-status ok' : 'dev-card-status'}>
                    {d.key === healthCatalogKeyForVendor(vendorKey) ? DEVICE_CURRENT_VENDOR_PREFIX : ''}{DEVICE_STATUS_LABEL[d.status]}
                  </span>
                </div>
                <span className="dev-arrow">›</span>
              </div>
            ))}
          </div>

          <div className="section-title">{DEVICE_SECTION_READONLY}</div>
          <div className="dev-grid">
            {FUTURE_DEVICE_CATALOG.map((d) => (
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

          <div className="section-title">{DEVICE_SECTION_OTHER}</div>
          <div className="card">
            <div className="list-line" onClick={() => setWatchView(true)} role="button" tabIndex={0}>
              <span>{WATCH_BIND_ENTRY}</span><span className="val">›</span>
            </div>
          </div>
          <div className="helper" style={{ marginTop: 10 }}>{DEVICE_OTHER_HINT}</div>
        </>
      )}
    </Sheet>
  )
}
