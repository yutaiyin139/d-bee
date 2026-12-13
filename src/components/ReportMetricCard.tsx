import type { ReactNode } from 'react'

/**
 * 报告页统一指标卡壳。
 *
 * 洞察页的六张卡共享同一套结构（标题 / 摘要 / 展开 / 图区 / 失败态），
 * 抽出来是为了让「按卡独立判空、独立失败」这条规则只有一处实现：
 * 任何一路数据异常或为空，都只影响本卡，不会把整页短路。
 */
export interface ReportMetricCardProps {
  title: string
  /** 卡头右侧的概括数字，如「日均 1650 kcal」 */
  summary?: string
  /** 概括数字的语义色（沿用 trend-good / trend-bad） */
  summaryTone?: string
  /** 图区下方的辅助说明，如「虚线为每日预算」 */
  hint?: string
  onFocus?: () => void
  /** 卡片右上角的操作（如体重卡的「记录」） */
  action?: ReactNode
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
  action,
  error,
  onRetry,
  children,
  footer,
}: ReportMetricCardProps) {
  return (
    <section className="metric-card">
      <div className="metric-head">
        <div className="metric-head-main">
          <span className="metric-title">{title}</span>
          {summary && <span className={`metric-summary${summaryTone ? ` trend-${summaryTone}` : ''}`}>{summary}</span>}
        </div>
        <div className="metric-head-actions">
          {action}
          {onFocus && (
            <button className="metric-focus" type="button" aria-label={`展开${title}明细`} onClick={onFocus}>
              ⤢
            </button>
          )}
        </div>
      </div>
      <div className="card metric-body">
        {error ? (
          <button className="metric-retry" type="button" onClick={onRetry}>
            {error}，点此重试
          </button>
        ) : (
          children
        )}
        {hint && !error && <div className="helper metric-hint">{hint}</div>}
        {!error && footer}
      </div>
    </section>
  )
}
