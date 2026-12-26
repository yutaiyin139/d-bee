import { useEffect, useState } from 'react'
import { Button, Text, View } from '@tarojs/components'
import Taro from '@tarojs/taro'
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
import { fetchRefundPreview, submitRefund, type RefundPreview } from '../lib/refund'
import { GatewayError } from '../lib/gateway'
import './RefundRequest.scss'

/** 「我的 → 账号管理」里的退款行。默认收起，点开才看到规则和申请动作。 */
export function RefundRequest({ onRefunded, honeyUndoAllowed = true }: { onRefunded: () => void; honeyUndoAllowed?: boolean }) {
  const [view, setView] = useState<RefundPreview | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const [open, setOpen] = useState(false)

  useEffect(() => {
    let cancelled = false
    void fetchRefundPreview().then((data) => {
      if (!cancelled) setView(data)
    }).catch(() => {})
    return () => { cancelled = true }
  }, [])

  const honeyBlocked = view?.channel === 'honey' && !honeyUndoAllowed
  const refundable = !!view?.refundable && !honeyBlocked
  const visible = !!view && (refundable || view.channel === 'apple' || !!note)
  if (!visible || !view) return null

  async function apply() {
    if (!refundable || busy) return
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
      // 与主端同一口径：消息优先，pending/refunded 次之，兜底不得谎报「退款已处理」
      const message = data.message
        || (data.pending ? REFUND_PENDING : data.refunded ? REFUND_DONE : REFUND_FAILED)
      setNote(message)
      setView((prev) => prev ? { ...prev, refundable: false } : prev)
      onRefunded()
    } catch (e) {
      const message = e instanceof GatewayError ? e.message : REFUND_FAILED
      setNote(message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <View className='refund-entry'>
      <View className='refund-row' onClick={() => setOpen((v) => !v)}>
        <Text className='refund-label'>退款</Text>
        <Text className='refund-arrow'>{open ? '▾' : '›'}</Text>
      </View>
      {open ? (
        <View className='refund-panel'>
          {refundable ? <Text className='refund-rule'>{REFUND_RULE_SUMMARY}</Text> : null}
          {!refundable && view.channel === 'apple' ? (
            <Text className='refund-rule'>{view.message || REFUND_APPLE_BODY}</Text>
          ) : null}
          {refundable ? (
            <Button className='refund-action' disabled={busy} onClick={() => void apply()}>
              {busy ? REFUND_WORKING : view.channel === 'honey' ? REFUND_HONEY_BUTTON : REFUND_BUTTON}
            </Button>
          ) : null}
          {note ? <Text className='refund-note'>{note}</Text> : null}
        </View>
      ) : null}
    </View>
  )
}
