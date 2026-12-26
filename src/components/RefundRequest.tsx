import { useEffect, useState } from 'react'
import {
  REFUND_APPLE_BODY,
  REFUND_BUTTON,
  REFUND_DONE,
  REFUND_FAILED,
  REFUND_HONEY_BUTTON,
  REFUND_PENDING,
  REFUND_RULE_SUMMARY,
  REFUND_WORKING,
  refundConfirmText,
} from '@dbee/shared'
import { fetchRefundPreview, submitRefund, type RefundPreview } from '../lib/payment/refundClient'
import { IOS_APPLE_REFUND_POLICY } from '../content/iosRefund'
import { usePlan } from '../state/plan'

/**
 * 「我的 → 账号管理」里的退款行。默认只显示一行灰色「退款」，
 * 点开后才看到规则和申请动作。苹果订单只说明去 App Store 申请。
 */
export function RefundRequest({ onRefunded }: { onRefunded: () => void }) {
  const { pro, ready } = usePlan()
  const [view, setView] = useState<RefundPreview | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const [open, setOpen] = useState(false)

  useEffect(() => {
    let cancelled = false
    void fetchRefundPreview().then((res) => {
      if (cancelled || !res.ok || !res.data) return
      setView(res.data)
    }).catch(() => {})
    return () => { cancelled = true }
  }, [])

  // 过期蜜糖会员在页面上是免费版。服务端也会拒绝，这里不再画出「退回蜜糖」。
  const honeyBlocked = view?.channel === 'honey' && ready && !pro
  const refundable = !!view?.refundable && !honeyBlocked
  const visible = !!view && (refundable || view.channel === 'apple' || !!note)
  if (!visible || !view) return null

  async function apply() {
    if (!refundable || busy) return
    if (!window.confirm(refundConfirmText(view.message, view.amount_cents))) return
    setBusy(true)
    setNote('')
    try {
      const res = await submitRefund()
      const message = res.data?.message
        || (res.data?.pending ? REFUND_PENDING : res.data?.refunded ? REFUND_DONE : REFUND_FAILED)
      setNote(message)
      if (res.ok) {
        setView((prev) => prev ? { ...prev, refundable: false } : prev)
        onRefunded()
      }
    } catch {
      setNote(REFUND_FAILED)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <div
        className="list-line"
        role="button"
        tabIndex={0}
        aria-expanded={open}
        style={{ borderBottom: 'none' }}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            setOpen((v) => !v)
          }
        }}
      >
        <span style={{ color: 'var(--ink-3)' }}>退款</span>
        <span className="arrow">{open ? '▾' : '›'}</span>
      </div>
      {open && (
        <div style={{ paddingBottom: 4 }}>
          {refundable && (
            <div className="helper">
              {__TARGET_PLATFORM__ !== 'ios'
                ? REFUND_RULE_SUMMARY
                : view.channel === 'honey'
                  ? view.message
                  : `以下规则只适用于此笔自营订单，不适用于 App Store 购买。${REFUND_RULE_SUMMARY}`}
            </div>
          )}
          {!refundable && view.channel === 'apple' && (
            <div className="helper">
              {__TARGET_PLATFORM__ === 'ios' ? IOS_APPLE_REFUND_POLICY : (view.message || REFUND_APPLE_BODY)}
            </div>
          )}
          {refundable && (
            <button
              type="button"
              className="btn-text"
              style={{ color: 'var(--ink-2)', marginTop: 8 }}
              disabled={busy}
              onClick={() => void apply()}
            >
              {busy ? REFUND_WORKING : view.channel === 'honey' ? REFUND_HONEY_BUTTON : REFUND_BUTTON}
            </button>
          )}
          {note && <div className="notice info" style={{ marginTop: 8, marginBottom: 0 }}>{note}</div>}
        </div>
      )}
    </>
  )
}
