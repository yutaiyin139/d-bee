import { useEffect, useState } from 'react'
import {
  REFUND_APPLE_BODY,
  REFUND_APPLE_BUTTON,
  REFUND_BUTTON,
  REFUND_DONE,
  REFUND_HONEY_BUTTON,
  REFUND_PENDING,
  REFUND_RULE_SUMMARY,
  REFUND_WORKING,
  refundConfirmText,
} from '@dbee/shared'
import { fetchRefundPreview, submitRefund, type RefundPreview } from '../lib/payment/refundClient'

/**
 * 会员页的退款入口。有微信支付或支付宝订单时可以自己申请；
 * 苹果订单只展示去 App Store 申请的步骤。
 */
export function RefundRequest({ onRefunded }: { onRefunded: () => void }) {
  const [view, setView] = useState<RefundPreview | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const [appleOpen, setAppleOpen] = useState(false)

  useEffect(() => {
    let cancelled = false
    void fetchRefundPreview().then((res) => {
      if (cancelled || !res.ok || !res.data) return
      setView(res.data)
    }).catch(() => {})
    return () => { cancelled = true }
  }, [])

  if (!view || (!view.refundable && view.channel !== 'apple')) return null

  async function apply() {
    if (!view?.refundable || busy) return
    if (!window.confirm(refundConfirmText(view.message, view.amount_cents))) return
    setBusy(true)
    setNote('')
    try {
      const res = await submitRefund()
      const message = res.data?.message
        || (res.data?.pending ? REFUND_PENDING : res.data?.refunded ? REFUND_DONE : '退款没有完成，请稍后重试')
      setNote(message)
      if (res.ok) {
        setView((prev) => prev ? { ...prev, refundable: false } : prev)
        onRefunded()
      }
    } catch {
      setNote('退款没有完成，请稍后重试')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="card" style={{ marginBottom: 14 }}>
      {view.refundable ? (
        <button type="button" className="btn btn-ghost" style={{ width: '100%' }} disabled={busy} onClick={() => void apply()}>
          {busy ? REFUND_WORKING : view.channel === 'honey' ? REFUND_HONEY_BUTTON : REFUND_BUTTON}
        </button>
      ) : (
        <button type="button" className="btn btn-ghost" style={{ width: '100%' }} onClick={() => setAppleOpen((v) => !v)}>
          {REFUND_APPLE_BUTTON}
        </button>
      )}
      {view.refundable && (
        <div className="helper" style={{ marginTop: 8 }}>{REFUND_RULE_SUMMARY}</div>
      )}
      {appleOpen && (
        <div className="helper" style={{ marginTop: 8 }}>{view.message || REFUND_APPLE_BODY}</div>
      )}
      {note && <div className="notice info" style={{ marginTop: 8, marginBottom: 0 }}>{note}</div>}
    </div>
  )
}
