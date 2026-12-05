import { useEffect, useState } from 'react'
import { Button, Text, View } from '@tarojs/components'
import Taro from '@tarojs/taro'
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
import { fetchRefundPreview, submitRefund, type RefundPreview } from '../lib/refund'
import { GatewayError } from '../lib/gateway'

/** 小程序「我的」页的退款入口，文案与主端同一套。 */
export function RefundRequest({ onRefunded }: { onRefunded: () => void }) {
  const [view, setView] = useState<RefundPreview | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const [appleOpen, setAppleOpen] = useState(false)

  useEffect(() => {
    let cancelled = false
    void fetchRefundPreview().then((data) => {
      if (!cancelled) setView(data)
    }).catch(() => {})
    return () => { cancelled = true }
  }, [])

  if (!view || (!view.refundable && view.channel !== 'apple')) return null

  async function apply() {
    if (!view?.refundable || busy) return
    const modal = await Taro.showModal({
      title: REFUND_BUTTON,
      content: refundConfirmText(view.message, view.amount_cents),
      confirmText: '确认退款',
    })
    if (!modal.confirm) return
    setBusy(true)
    setNote('')
    try {
      const data = await submitRefund()
      setNote(data.pending ? REFUND_PENDING : data.message || REFUND_DONE)
      setView((prev) => prev ? { ...prev, refundable: false } : prev)
      onRefunded()
    } catch (e) {
      const message = e instanceof GatewayError ? e.message : '退款没有完成，请稍后重试'
      setNote(message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <View className='card' style={{ marginBottom: 28 }}>
      {view.refundable ? (
        <Button className='btn btn-ghost' disabled={busy} onClick={() => void apply()}>
          {busy ? REFUND_WORKING : view.channel === 'honey' ? REFUND_HONEY_BUTTON : REFUND_BUTTON}
        </Button>
      ) : (
        <Button className='btn btn-ghost' onClick={() => setAppleOpen((v) => !v)}>
          {REFUND_APPLE_BUTTON}
        </Button>
      )}
      {view.refundable ? <Text className='mp-muted'>{REFUND_RULE_SUMMARY}</Text> : null}
      {appleOpen ? <Text className='mp-muted'>{view.message || REFUND_APPLE_BODY}</Text> : null}
      {note ? <Text className='mp-muted'>{note}</Text> : null}
    </View>
  )
}
