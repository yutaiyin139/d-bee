/**
 * 小程序「我的 → 意见反馈」提交（2026-12-13）。
 *
 * 为什么不再复制到剪贴板：
 *   原来的路径是「复制内容 → 用户自己去邮箱 App 粘贴发送」，小程序里还要用户
 *   退出微信、打开邮箱、找地址 —— 实际几乎没人发得出去。
 *   现在直接调网关，落库 + 代发客服邮箱，用户点一下就完事。
 *
 * 端点契约与主端共用（server/lib/feedback.mjs）：
 *   POST {endpoint}/.cloud/feedback  Bearer + { text, client }
 *   200 { ok: true, id }
 *   注意：邮件发送失败不会变成错误码 —— 反馈已入库即算收到。
 */
import { FEEDBACK_SUBMITTED_MSG } from '@dbee/shared'
import { gatewayPost, GatewayError } from './gateway'

export interface FeedbackResult {
  ok: boolean
  /** 可直接给用户看的中文文案 */
  message: string
}

export async function submitFeedback(text: string): Promise<FeedbackResult> {
  const body = text.trim()
  if (!body) return { ok: false, message: '请先写下你的反馈内容' }
  try {
    await gatewayPost<{ ok: boolean; id: number }>('/.cloud/feedback', { text: body, client: 'mini' })
    return { ok: true, message: FEEDBACK_SUBMITTED_MSG }
  } catch (e) {
    if (e instanceof GatewayError) {
      // 429 = 当天条数用尽，服务端 message 已写清楚，直接透传
      return { ok: false, message: e.message }
    }
    return { ok: false, message: '提交失败，请稍后重试' }
  }
}
