import { gatewayPost } from './gateway'

export interface RefundPreview {
  refundable: boolean
  channel: string | null
  refund_cents?: number | null
  message?: string
  amount_cents?: number | null
  error?: string
  refunded?: boolean
  pending?: boolean
}

export function fetchRefundPreview(): Promise<RefundPreview> {
  return gatewayPost<RefundPreview>('/.cloud/payment/refund/preview', {})
}

export function submitRefund(): Promise<RefundPreview> {
  return gatewayPost<RefundPreview>('/.cloud/payment/refund', {})
}
