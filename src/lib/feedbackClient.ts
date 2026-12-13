/**
 * 「我的 → 意见反馈」提交到网关（2026-12-13）。
 *
 * 为什么不再用 mailto:
 *   主端跑在 WKWebView / Android WebView 里，`mailto:` 要么无响应要么跳出去打开
 *   邮件 App —— 用户写完还得自己复制、自己填地址、自己发，多数人直接放弃。
 *   现在改成「点一下 → 网关落库 + 代发到客服邮箱」，用户零配置。
 *
 * 端点契约（server/lib/feedback.mjs）：
 *   POST {endpoint}/.cloud/feedback   Bearer + { text, client }
 *   200 { ok: true, id }
 *   401 unauthorized / 400 empty_text|text_too_long / 429 feedback_quota / 500 insert_failed
 *   注意：邮件发送失败**不会**变成错误码 —— 反馈已入库即算收到（真相源在库）。
 */
import { cloud } from '../cloud'
import { publicConfig } from '../cloudConfig'
import { createNativeFetch } from './originProxy'
import { platformName } from './platform'

export interface FeedbackResult {
  ok: boolean
  status: number
  /** 可直接展示给用户的中文文案（服务端 message 或本地兜底） */
  message: string
  id?: number
}

/** 客户端标识：服务端据此在邮件正文里标明来源端 */
function clientTag(): string {
  const p = platformName()
  if (p === 'ios') return 'ios'
  if (p === 'android') return 'android'
  return 'web'
}

export async function submitFeedback(text: string): Promise<FeedbackResult> {
  const body = text.trim()
  if (!body) return { ok: false, status: 400, message: '请先写下你的反馈内容' }

  const { data: session } = await cloud.auth.getSession()
  const accessToken = session?.accessToken
  if (!accessToken) {
    return { ok: false, status: 401, message: '登录已过期，请重新登录后再提交' }
  }

  const doFetch = createNativeFetch() ?? fetch
  let resp: Response
  try {
    resp = await doFetch(`${publicConfig.endpoint}/.cloud/feedback`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ text: body, client: clientTag() }),
    })
  } catch {
    return { ok: false, status: 0, message: '网络连接失败，请检查网络后重试' }
  }

  const data = (await resp.json().catch(() => null)) as
    | { ok?: boolean; id?: number; message?: string }
    | null

  if (resp.ok && data?.ok) return { ok: true, status: resp.status, message: '已收到', id: data.id }
  return {
    ok: false,
    status: resp.status,
    message: data?.message || `提交失败（${resp.status}），请稍后重试`,
  }
}
