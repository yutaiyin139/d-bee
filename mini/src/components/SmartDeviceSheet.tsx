import { useEffect, useState } from 'react'
import { View, Text, Image, ScrollView } from '@tarojs/components'
import {
  SMART_DEVICE_SECTION_STATUS, SMART_DEVICE_NOT_CONNECTED,
  SMART_DEVICE_CONNECTED, SMART_DEVICE_LABEL_STEPS, SMART_DEVICE_LABEL_ACTIVITY,
  SMART_DEVICE_WEB_HINT,
  DEVICE_STATUS_LABEL, HEALTH_APP_CATALOG, FUTURE_DEVICE_CATALOG, healthCatalogKeyForVendor,
  healthAppsVisibleForVendor,
  HEALTH_RECORD_LOAD_ERROR, HEALTH_RECORD_LABELS, HEALTH_RECORD_UNITS,
  DEVICE_LIST_TITLE, DEVICE_SECTION_APPS, DEVICE_SECTION_READONLY,
  DEVICE_BACK, DEVICE_GUIDE_LINK, DEVICE_STATUS_LINE, DEVICE_TODAY_LINE,
  DEVICE_DISCONNECT_ACTION, DEVICE_PLANNED_HINT,
  DEVICE_SYNCED_MSG, DEVICE_CURRENT_VENDOR_PREFIX, DEVICE_BRAND_MARK,
  deviceChannelDetail, deviceCta, type DeviceCta, smartDeviceLine,
} from '@dbee/shared'
import { syncFromHealth, estimateActivityKcal } from '../lib/health'
import { deviceIconAsset } from '../lib/deviceIcons'
import './MyPageSheets.scss'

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
}

/**
 * 智能设备与应用：列表宫格 + 渠道详情页两级，与主端同构（2026-12-14 拍板）。
 *
 * 🔴 2026-12-22：手表分组四端全删（Apple Guideline 2.1 / 2.3.1(a) 整改）。
 * mini **不做**平台分叉，继续用全量目录 —— 微信小程序不是 App Store 提交物，
 * 且安卓厂商渠道在小程序用户群里是真实存在的接入路径。
 */
export function SmartDeviceSheet({
  onClose, connected, connectable, vendorLabel, vendorKey, steps, weightKg, heightCm, onConnect, onDisconnect,
}: SmartDeviceSheetProps) {
  const [liveSteps, setLiveSteps] = useState<number | null>(steps)
  const [liveActive, setLiveActive] = useState<number | null>(null)
  const [error, setError] = useState(false)
  const [detailKey, setDetailKey] = useState('')
  const [deviceMsg, setDeviceMsg] = useState('')

  // 连接成功后父组件新步数要同步进 liveSteps（否则旧值盖住新值）
  useEffect(() => {
    if (steps != null) setLiveSteps(steps)
  }, [steps])

  useEffect(() => {
    if (!connected || steps != null) return
    let alive = true
    void syncFromHealth({ live: true }).then((h) => {
      if (!alive) return
      setLiveSteps(h.steps)
      setLiveActive(h.activeKcal)
    }).catch(() => { if (alive) setError(true) })
    return () => { alive = false }
  }, [connected, steps])

  const deviceSteps = liveSteps ?? steps
  const shownSteps = deviceSteps ?? 0
  const estimated = estimateActivityKcal(shownSteps, weightKg, heightCm)
  const activeKcal = liveActive != null && liveActive > 0 ? Math.round(liveActive) : estimated

  const currentCatalogKey = healthCatalogKeyForVendor(vendorKey)
  /* 🔴 2026-12-23 与主端同拍板：健康应用宫格按当前设备收敛（shared 单一真源）。
   * mini 端 vendorKey 恒为 'wechat-miniprogram'（门面 getHealthVendor() 硬编码），
   * 过滤后只剩「微信运动」一项 —— 小程序里 Apple 健康/安卓厂商渠道本就物理不可连，
   * 列出来就是点了必然失败的假项。'web' 分支在 mini 不可达，但保留同构写法，
   * 口径与主端逐字一致（护栏钉两端同函数同真源）。 */
  const visibleApps = healthAppsVisibleForVendor(vendorKey, HEALTH_APP_CATALOG)
  const channel = HEALTH_APP_CATALOG.find((d) => d.key === detailKey)
  const readonlyItem = FUTURE_DEVICE_CATALOG.find((d) => d.key === detailKey)
  const detail = deviceChannelDetail(detailKey)
  const readonlyLine = readonlyItem ? smartDeviceLine(detailKey, null, deviceSteps, 'mini') : null
  const title = channel ? channel.label : readonlyItem ? readonlyItem.label : DEVICE_LIST_TITLE

  function runCta(cta: DeviceCta) {
    if (cta.kind === 'connect') onConnect()
    else if (cta.kind === 'sync') {
      void syncFromHealth({ live: true }).then((h) => {
        setLiveSteps(h.steps)
        setLiveActive(h.activeKcal)
        setDeviceMsg(DEVICE_SYNCED_MSG)
      }).catch(() => setError(true))
    }
  }

  return (
    <View className='mp-mask' catchMove onClick={onClose}>
      <View className='mp-sheet' catchMove onClick={(e) => e.stopPropagation()}>
        <View className='mp-head'>
          <Text className='mp-title'>{title}</Text>
          <View className='mp-close' onClick={onClose}><Text>×</Text></View>
        </View>
        <ScrollView scrollY className='mp-body'>
          {detailKey ? (
            <>
              <View className='mp-line mp-dev-back' onClick={() => setDetailKey('')}>
                <Text className='mp-val'>‹ {DEVICE_BACK}</Text>
              </View>
              <View className='mp-dev-detail'>
                <View className='mp-dev-logos'>
                  <View className='mp-dev-brand'><Text>{DEVICE_BRAND_MARK}</Text></View>
                  <Text className='mp-dev-link'>—</Text>
                  <Image className='mp-dev-logo' src={deviceIconAsset(detailKey)} mode='aspectFit' />
                </View>
                <Text className='mp-dev-para'>{detail.syncText}</Text>
                <Text className='mp-dev-para'>{detail.permissionText}</Text>
              </View>

              {channel ? (
                <View className={connected && currentCatalogKey === detailKey ? 'mp-dev-banner ok' : 'mp-dev-banner'}>
                  <Text>{connected && currentCatalogKey === detailKey ? detail.statusText : `${DEVICE_STATUS_LABEL[channel.status]} · ${channel.note}`}</Text>
                </View>
              ) : null}
              {detail.caution ? <View className='mp-dev-banner warn'><Text>{detail.caution}</Text></View> : null}

              {channel && connected && currentCatalogKey === detailKey ? (
                <View className='mp-card'>
                  <Text className='mp-section'>{DEVICE_TODAY_LINE}</Text>
                  <View className='mp-line'><Text>{SMART_DEVICE_LABEL_STEPS}</Text><Text className='mp-val'>{shownSteps} {HEALTH_RECORD_UNITS.step}</Text></View>
                  <View className='mp-line'><Text>{SMART_DEVICE_LABEL_ACTIVITY}</Text><Text className='mp-val'>{activeKcal} {HEALTH_RECORD_UNITS.kcal}</Text></View>
                </View>
              ) : null}

              {readonlyLine ? (
                <View className='mp-card'>
                  <View className='mp-line'>
                    <Text>{DEVICE_STATUS_LINE}</Text>
                    <Text className='mp-muted'>{readonlyLine.value || DEVICE_STATUS_LABEL[readonlyItem!.status]}</Text>
                  </View>
                </View>
              ) : null}

              {channel ? (() => {
                const isCurrentVendor = channel.key === currentCatalogKey
                const cta = deviceCta(channel.status, isCurrentVendor, connectable, connected)
                return (
                  <>
                    {cta.kind === 'connect' || cta.kind === 'sync' ? (
                      <View className='mp-dev-cta' onClick={() => runCta(cta)}><Text>{cta.label}</Text></View>
                    ) : cta.kind === 'hint' ? (
                      <Text className='mp-helper center'>{cta.label}</Text>
                    ) : (
                      <View className='mp-dev-cta disabled'><Text>{cta.label}</Text></View>
                    )}
                    {cta.kind === 'connect' ? <Text className='mp-helper center'>{DEVICE_GUIDE_LINK}</Text> : null}
                    {cta.kind === 'sync' ? (
                      <View className='mp-line mp-dev-back' onClick={onDisconnect}>
                        <Text>{DEVICE_DISCONNECT_ACTION}</Text><Text className='mp-val'>›</Text>
                      </View>
                    ) : null}
                    {channel.status === 'planned' ? <Text className='mp-helper center'>{DEVICE_PLANNED_HINT}</Text> : null}
                  </>
                )
              })() : null}
              {deviceMsg ? <Text className='mp-helper'>{deviceMsg}</Text> : null}
              {error ? <Text className='mp-helper'>{HEALTH_RECORD_LOAD_ERROR}</Text> : null}
            </>
          ) : (
            <>
              <Text className='mp-section'>{SMART_DEVICE_SECTION_STATUS}</Text>
              <View className='mp-card'>
                <View className='mp-line'><Text>{HEALTH_RECORD_LABELS.healthStatus}</Text><Text className='mp-val'>{connected ? `${SMART_DEVICE_CONNECTED} · ${vendorLabel}` : SMART_DEVICE_NOT_CONNECTED}</Text></View>
                <View className='mp-line'><Text>{SMART_DEVICE_LABEL_STEPS}</Text><Text className='mp-val'>{connected ? `${shownSteps} ${HEALTH_RECORD_UNITS.step}` : '—'}</Text></View>
                <View className='mp-line'><Text>{SMART_DEVICE_LABEL_ACTIVITY}</Text><Text className='mp-val'>{connected ? `${activeKcal} ${HEALTH_RECORD_UNITS.kcal}` : '—'}</Text></View>
              </View>

              <Text className='mp-section'>{DEVICE_SECTION_APPS}</Text>
              {visibleApps.length > 0 ? (
                <View className='mp-dev-grid'>
                  {visibleApps.map((d) => (
                    <View className='mp-dev-card' key={d.key} onClick={() => setDetailKey(d.key)}>
                      <Image className='mp-dev-icon' src={deviceIconAsset(d.key)} mode='aspectFit' />
                      <View className='mp-dev-card-main'>
                        <Text className='mp-dev-name'>{d.label}</Text>
                        <Text className={d.status === 'available' && d.key === currentCatalogKey ? 'mp-dev-status ok' : 'mp-dev-status'}>
                          {d.key === currentCatalogKey ? DEVICE_CURRENT_VENDOR_PREFIX : ''}{DEVICE_STATUS_LABEL[d.status]}
                        </Text>
                      </View>
                      <Text className='mp-dev-arrow'>›</Text>
                    </View>
                  ))}
                </View>
              ) : (
                <Text className='mp-helper center'>{SMART_DEVICE_WEB_HINT}</Text>
              )}

              <Text className='mp-section'>{DEVICE_SECTION_READONLY}</Text>
              <View className='mp-dev-grid'>
                {FUTURE_DEVICE_CATALOG.map((d) => (
                  <View className='mp-dev-card' key={d.key} onClick={() => setDetailKey(d.key)}>
                    <Image className='mp-dev-icon' src={deviceIconAsset(d.key)} mode='aspectFit' />
                    <View className='mp-dev-card-main'>
                      <Text className='mp-dev-name'>{d.label}</Text>
                      <Text className='mp-dev-status'>{DEVICE_STATUS_LABEL[d.status]}</Text>
                    </View>
                    <Text className='mp-dev-arrow'>›</Text>
                  </View>
                ))}
              </View>
            </>
          )}
        </ScrollView>
      </View>
    </View>
  )
}
