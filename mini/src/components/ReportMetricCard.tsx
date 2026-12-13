import type { ReactNode } from 'react'
import { View, Text, Button } from '@tarojs/components'

/**
 * 报告页统一指标卡壳（小程序端，对齐主工程 src/components/ReportMetricCard.tsx）。
 *
 * 六张卡共享同一套结构（标题 / 摘要 / 展开 / 图区 / 失败态），
 * 让「按卡独立判空、独立失败」这条规则只有一处实现。
 */
export interface ReportMetricCardProps {
  title: string
  /** 卡头右侧的概括数字，如「日均 1650 kcal」 */
  summary?: string
  /** 概括数字的语义色（good / warn / flat） */
  summaryTone?: string
  /** 图区下方的辅助说明，如「虚线为每日预算」 */
  hint?: string
  onFocus?: () => void
  error?: string
  onRetry?: () => void
  children: ReactNode
  footer?: ReactNode
}

export function ReportMetricCard({
  title,
  summary,
  summaryTone,
  hint,
  onFocus,
  error,
  onRetry,
  children,
  footer,
}: ReportMetricCardProps) {
  return (
    <View className='metric-card'>
      <View className='metric-head'>
        <View className='metric-head-main'>
          <Text className='metric-title'>{title}</Text>
          {summary ? (
            <Text className={`metric-summary${summaryTone ? ` trend-${summaryTone}` : ''}`}>{summary}</Text>
          ) : null}
        </View>
        {onFocus ? (
          <Button className='metric-focus' onClick={onFocus} aria-label={`展开${title}明细`}>
            ⤢
          </Button>
        ) : null}
      </View>
      <View className='card metric-body'>
        {error ? (
          <Button className='metric-retry' onClick={onRetry}>
            {error}，点此重试
          </Button>
        ) : (
          children
        )}
        {hint && !error ? <Text className='helper metric-hint'>{hint}</Text> : null}
        {!error ? footer : null}
      </View>
    </View>
  )
}
