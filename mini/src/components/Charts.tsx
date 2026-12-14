/**
 * 轻量图表组件（小程序端，SVG → base64 data URI）。
 *
 * 小程序没有内联 svg。折线和柱状图用 View 按同一套坐标画：
 * 微信 image 换 data URI 时经常不重绘，今日页改完饮水、运动、餐次后图会停在旧的那张。
 *
 * 颜色：主工程用 CSS 变量（var(--honey) 等），小程序无 CSS 变量运行时，
 * 这里直接落成对应十六进制色值（见 tokens.scss）。
 */
import { View, Text } from '@tarojs/components'
import { HEALTH_PLAN_BMI_ARIA_PREFIX, HEALTH_PLAN_BMI_ARIA_TAIL, HEALTH_PLAN_BMI_BANDS, bmiCursor, roundTo } from '@dbee/shared'

const W = 340

// 设计 token 色值（与 tokens.scss 对齐）
const C_HONEY = '#f2a93b'
const C_BLUE = '#3d7bb8'
const C_RED = '#d05c4e'
const C_GREEN = '#3f9463'
const C_LINE = 'rgba(42,39,35,0.09)'
const C_LINE2 = 'rgba(42,39,35,0.16)'
const C_INK3 = '#a39c90'
const C_SURFACE = '#ffffff'
const C_INK = '#2a2723'

function px(n: number, total: number): string {
  return `${(n / total) * 100}%`
}

export interface LinePoint {
  label: string
  value: number
}

interface LineChartProps {
  points: LinePoint[]
  target?: number | null
  fmt?: (v: number) => string
  height?: number
  unit?: string
  color?: string
  emptyText?: string
  targetLabel?: string
}

export function LineChart({
  points,
  target,
  fmt = (v) => String(Math.round(v * 10) / 10),
  height = 168,
  unit = '',
  color = C_HONEY,
  emptyText = '还没有数据',
  targetLabel = '目标',
}: LineChartProps) {
  if (points.length === 0) {
    return <View className='chart-empty'><Text>{emptyText}</Text></View>
  }

  const values = points.map((p) => p.value)
  const all = target != null && Number.isFinite(target) ? [...values, target] : values
  let lo = Math.min(...all)
  let hi = Math.max(...all)
  if (hi - lo < 0.2) { lo -= 0.5; hi += 0.5 }
  const pad = (hi - lo) * 0.15
  lo -= pad
  hi += pad

  const padL = 36
  const padR = 12
  const padT = 14
  const padB = 24
  const plotW = W - padL - padR
  const plotH = height - padT - padB

  const x = (i: number) => padL + (points.length === 1 ? plotW / 2 : (i * plotW) / (points.length - 1))
  const y = (v: number) => padT + (1 - (v - lo) / (hi - lo)) * plotH

  const gridVals = [hi, (hi + lo) / 2, lo]
  const last = points[points.length - 1]
  const labelIdx = points.length <= 3 ? points.map((_, i) => i) : [0, Math.floor((points.length - 1) / 2), points.length - 1]
  const segments = points.slice(1).map((p, i) => {
    const x1 = x(i)
    const y1 = y(points[i].value)
    const x2 = x(i + 1)
    const y2 = y(p.value)
    const len = Math.hypot(x2 - x1, y2 - y1)
    const angle = Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI
    return { i, x1, y1, len, angle }
  })

  return (
    <View style={{ position: 'relative', width: '100%', height: 0, paddingBottom: `${(height / W) * 100}%` }}>
      <View style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }}>
        {gridVals.map((v) => (
          <View key={`g${v}`}>
            <View style={{ position: 'absolute', left: px(padL, W), width: px(W - padR - padL, W), top: px(y(v), height), height: '1px', background: C_LINE }} />
            <Text style={{ position: 'absolute', left: 0, width: px(padL - 4, W), top: px(y(v) - 6, height), textAlign: 'right', fontSize: '18rpx', color: C_INK3 }}>{fmt(v)}</Text>
          </View>
        ))}
        {target != null && Number.isFinite(target) && target >= lo && target <= hi ? (
          <View>
            <View style={{ position: 'absolute', left: px(padL, W), width: px(W - padR - padL, W), top: px(y(target), height), borderTop: `1px dashed ${C_BLUE}` }} />
            <Text style={{ position: 'absolute', right: px(padR, W), top: px(y(target) - 14, height), fontSize: '18rpx', color: C_BLUE }}>{targetLabel} {fmt(target)}{unit}</Text>
          </View>
        ) : null}
        {segments.map((s) => (
          <View
            key={`s${s.i}`}
            style={{
              position: 'absolute',
              left: px(s.x1, W),
              top: `calc(${px(s.y1, height)} - 1px)`,
              width: px(s.len, W),
              height: '2px',
              background: color,
              transformOrigin: 'left center',
              transform: `rotate(${s.angle}deg)`,
            }}
          />
        ))}
        {points.length <= 20 ? points.map((p, i) => (
          <View
            key={`d${i}`}
            style={{
              position: 'absolute',
              left: px(x(i), W),
              top: px(y(p.value), height),
              width: '10rpx',
              height: '10rpx',
              marginLeft: '-5rpx',
              marginTop: '-5rpx',
              borderRadius: '50%',
              background: C_SURFACE,
              border: `2rpx solid ${color}`,
            }}
          />
        )) : null}
        {points.length === 1 ? (
          <Text style={{ position: 'absolute', left: px(x(0), W), top: px(y(points[0].value) - 14, height), fontSize: '18rpx', color: C_INK3, transform: 'translateX(-50%)' }}>{fmt(points[0].value)}{unit}</Text>
        ) : (
          <Text style={{ position: 'absolute', left: px(x(points.length - 1), W), top: px(y(last.value) - 14, height), fontSize: '18rpx', color: C_INK3, fontWeight: 600, transform: 'translateX(-100%)' }}>{fmt(last.value)}{unit}</Text>
        )}
        {labelIdx.map((i) => (
          <Text
            key={`l${i}`}
            style={{
              position: 'absolute',
              left: px(x(i), W),
              top: px(height - 16, height),
              fontSize: '18rpx',
              color: C_INK3,
              transform: i === 0 ? 'none' : i === points.length - 1 ? 'translateX(-100%)' : 'translateX(-50%)',
            }}
          >{points[i].label}</Text>
        ))}
      </View>
    </View>
  )
}

export interface Bar {
  label: string
  value: number
  tone?: 'normal' | 'over'
  /** false 表示当天没有记录；与真实记录的 0 分开处理 */
  logged?: boolean
}

interface BarChartProps {
  bars: Bar[]
  target?: number | null
  height?: number
  fmt?: (v: number) => string
  emptyText?: string
  color?: string
  targetLabel?: string
  unit?: string
}

export function BarChart({
  bars,
  target,
  height = 160,
  fmt = (v) => String(Math.round(v)),
  emptyText = '还没有数据',
  color = C_HONEY,
  targetLabel = '目标',
  unit = '',
}: BarChartProps) {
  const maxVal = Math.max(0, ...bars.map((b) => b.value), target ?? 0)
  // 只有真实记录日才算「有数据」：全窗没记录时图区显示引导，而不是空坐标系
  const loggedBars = bars.filter((b) => b.logged === true || (b.logged == null && b.value > 0))
  if (bars.length === 0 || loggedBars.length === 0) {
    return <View className='chart-empty'><Text>{emptyText}</Text></View>
  }

  const padL = 36
  const padR = 10
  const padT = 14
  const padB = 24
  const plotW = W - padL - padR
  const plotH = height - padT - padB
  const hi = maxVal * 1.12

  const y = (v: number) => padT + (1 - v / hi) * plotH
  const slot = plotW / bars.length
  const barW = Math.max(2, Math.min(slot * 0.66, 18))
  const labelIdx = bars.length <= 4 ? bars.map((_, i) => i) : [0, Math.floor((bars.length - 1) / 2), bars.length - 1]

  const columns = bars.map((b, i) => {
    const cx = padL + slot * i + slot / 2
    const h = Math.max(b.value > 0 ? 2 : 0, (b.value / hi) * plotH)
    return {
      i,
      left: cx - barW / 2,
      top: padT + plotH - h,
      h,
      fill: b.tone === 'over' ? C_RED : color,
      opacity: b.logged === false ? 0.12 : b.value > 0 ? 1 : 0.25,
    }
  })

  return (
    <View style={{ position: 'relative', width: '100%', height: 0, paddingBottom: `${(height / W) * 100}%` }}>
      <View style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }}>
        {[hi, hi / 2].map((v, i) => (
          <View key={`g${i}`}>
            <View style={{ position: 'absolute', left: px(padL, W), width: px(plotW, W), top: px(y(v), height), height: '1px', background: C_LINE }} />
            <Text style={{ position: 'absolute', left: 0, width: px(padL - 4, W), top: px(y(v) - 6, height), textAlign: 'right', fontSize: '18rpx', color: C_INK3 }}>{fmt(v)}</Text>
          </View>
        ))}
        <View style={{ position: 'absolute', left: px(padL, W), width: px(plotW, W), top: px(y(0), height), height: '1px', background: C_LINE2 }} />
        {columns.map((c) => (
          <View
            key={`b${c.i}`}
            style={{
              position: 'absolute',
              left: px(c.left, W),
              top: px(c.top, height),
              width: px(barW, W),
              height: px(Math.max(c.h, 0), height),
              background: c.fill,
              opacity: c.opacity,
              borderRadius: '6rpx',
            }}
          />
        ))}
        {target != null && Number.isFinite(target) && target > 0 && target <= hi ? (
          <View>
            <View style={{ position: 'absolute', left: px(padL, W), width: px(plotW, W), top: px(y(target), height), borderTop: `1px dashed ${C_BLUE}` }} />
            <Text style={{ position: 'absolute', right: px(padR, W), top: px(y(target) - 14, height), fontSize: '18rpx', color: C_BLUE }}>{targetLabel} {fmt(target)}{unit}</Text>
          </View>
        ) : null}
        {labelIdx.map((i) => (
          <Text
            key={`l${i}`}
            style={{
              position: 'absolute',
              left: px(padL + slot * i + slot / 2, W),
              top: px(height - 16, height),
              fontSize: '18rpx',
              color: C_INK3,
              transform: 'translateX(-50%)',
            }}
          >{bars[i].label}</Text>
        ))}
      </View>
    </View>
  )
}

/** 横向占比条（营养素供能比） */
export function RatioBar({ segments }: { segments: { label: string; value: number; color: string }[] }) {
  const total = segments.reduce((s, x) => s + Math.max(x.value, 0), 0)
  if (total <= 0) return <View className='chart-empty'><Text>还没有数据</Text></View>

  return (
    <>
      <View className='ratio-bar'>
        {segments.map((s) => (
          <View key={s.label} style={{ width: `${(Math.max(s.value, 0) / total) * 100}%`, background: s.color }} />
        ))}
      </View>
      <View className='ratio-legend'>
        {segments.map((s) => (
          <View key={s.label} className='ratio-item'>
            <View className='dot' style={{ background: s.color }} />
            <Text className='nm'>{s.label}</Text>
            <Text className='vl'>{Math.round((Math.max(s.value, 0) / total) * 100)}%</Text>
          </View>
        ))}
      </View>
    </>
  )
}

/**
 * BMI 数值轴色带（15–40 连续刻度），与主工程 src/components/Charts.tsx 的 BmiBand 对齐。
 * 段宽按数值跨度比例而非等分，游标按数值连续定位；无有效值时不给游标。
 */
const BMI_BAND_EDGES = [15, 18.5, 24, 28, 40] as const

export function BmiBand({ bmi, showValue = true }: { bmi: number | null; showValue?: boolean }) {
  const cursor = bmiCursor(bmi)
  const band = HEALTH_PLAN_BMI_BANDS.find((b) => b.key === cursor.bandKey) ?? null
  const shown = bmi == null ? null : roundTo(bmi, 1)
  const aria =
    shown == null
      ? `${HEALTH_PLAN_BMI_ARIA_PREFIX}暂无数据`
      : `${HEALTH_PLAN_BMI_ARIA_PREFIX}${shown}，${band?.label ?? ''}${HEALTH_PLAN_BMI_ARIA_TAIL}`

  return (
    <View className='bmi-band'>
      {showValue && (
        <View className='bmi-band-head'>
          <Text className='bmi-band-value'>{shown == null ? '—' : String(shown)}</Text>
          <Text className='bmi-band-label'>{band ? band.label : '暂无数据'}</Text>
        </View>
      )}
      <View className='bmi-band-track'>
        <View className='bmi-band-scale'>
          {HEALTH_PLAN_BMI_BANDS.map((b, i) => (
            <View
              key={b.key}
              style={{ width: `${((BMI_BAND_EDGES[i + 1] - BMI_BAND_EDGES[i]) / 25) * 100}%`, background: b.color }}
            />
          ))}
        </View>
        {cursor.pct != null && (
          <View className='bmi-band-cursor' style={{ left: `${cursor.pct}%` }} />
        )}
      </View>
      <View className='bmi-band-ticks'>
        {BMI_BAND_EDGES.map((v) => (
          <Text key={v} className='bmi-band-tick' style={{ left: `${((v - 15) / 25) * 100}%` }}>
            {v}
          </Text>
        ))}
      </View>
    </View>
  )
}

export { C_HONEY, C_BLUE, C_GREEN }
