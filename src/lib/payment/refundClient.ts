/**
 * 「我的 → 账号管理」里的退款。四端打同一个网关入口，服务端按订单渠道退款或返回苹果说明。
 */
import { cloud } from '../../cloud'
import { publicConfig } from '../../cloudConfig'
import { createNativeFetch } from '../originProxy'

export interface RefundPreview {
  refundable: boolean
  channel: string | null
  message?: string
  product_id?: string | null
  plan?: string | null
  amount_cents?: number | null
  refund_cents?: number | null
  error?: string
  refunded?: boolean
  pending?: boolean
}

async function post(path: string): Promise<{ ok: boolean; status: number; data: RefundPreview | null }> {
  const { data: session } = await cloud.auth.getSession()
  const accessToken = session?.accessToken
  if (!accessToken) return { ok: false, status: 401, data: null }
  const doFetch = createNativeFetch() ?? fetch
  const resp = await doFetch(`${publicConfig.endpoint}${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${accessToken}`,
    },
    body: '{}',
  })
  const data = (await resp.json().catch(() => null)) as RefundPreview | null
  return { ok: resp.ok, status: resp.status, data }
}

export function fetchRefundPreview(): Promise<{ ok: boolean; status: number; data: RefundPreview | null }> {
  return post('/.cloud/payment/refund/preview')
}

export function submitRefund(): Promise<{ ok: boolean; status: number; data: RefundPreview | null }> {
  return post('/.cloud/payment/refund')
}
