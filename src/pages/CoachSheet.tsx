import { useEffect, useRef, useState } from 'react'
import { askCoach, type CoachContext } from '../lib/ai'
import { COACH_QUESTION_RULE } from '../lib/validate'
import { errText } from '../lib/errmsg'
import { getProfile } from '../lib/api'
import { AiConsent } from '../components/AiConsent'
import { AiLabel } from '../components/AiLabel'
import { useModalA11y } from '../components/useModalA11y'
import { grantAiConsent, hasAiConsent } from '../lib/aiConsent'
import { usePlan } from '../state/plan'
import type { Profile } from '../types'

interface CoachSheetProps {
  ctx: CoachContext
  onClose: () => void
  /** 仅供本地预览/商店截图：预置一段已完成的问答，免于真调模型。
   *  默认不传，正式运行行为不变。 */
  seed?: Msg[]
}

interface Msg {
  role: 'user' | 'coach'
  text: string
  /** 流式生成中：渲染闪烁光标（「思考链路」可见） */
  streaming?: boolean
}

/** 免费用户 AI 问答限流：1 分钟内最多 3 次提问（防刷，Pro 不限） */
const COACH_RATE_LIMIT = 3
const COACH_RATE_WINDOW_MS = 60 * 1000

export function CoachSheet({ ctx, onClose, seed }: CoachSheetProps) {
  const { pro } = usePlan()
  const [messages, setMessages] = useState<Msg[]>(() => seed ?? [
    {
      role: 'coach',
      text: '我是 D-Bee 小蜜 🐝 说说你的问题，比如「晚上饿了吃什么」「奶茶和拿铁哪个更友好」，我会结合你今天的数据来答。',
    },
  ])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [profile, setProfile] = useState<Profile | null>(null)
  const [aiConsentOpen, setAiConsentOpen] = useState(false)
  const [pendingQuestion, setPendingQuestion] = useState('')
  const bodyRef = useRef<HTMLDivElement>(null)
  // 记录最近一次提问的时间戳，用于限流（前端本地计数，防刷而非严格计费）
  const askTimesRef = useRef<number[]>([])
  const { dialogRef, closeRef } = useModalA11y(onClose)

  useEffect(() => {
    let alive = true
    void getProfile().then((p) => {
      if (alive) setProfile(p)
    }).catch(() => {})
    return () => { alive = false }
  }, [])

  useEffect(() => {
    bodyRef.current?.scrollTo({ top: bodyRef.current.scrollHeight, behavior: 'smooth' })
  }, [messages, busy])

  /** 检查是否触发限流；返回剩余秒数，0 表示可放行。Pro 会员不限流。 */
  function rateLimitBlocked(): number {
    if (pro) return 0
    const now = Date.now()
    const windowStart = now - COACH_RATE_WINDOW_MS
    const recent = askTimesRef.current.filter((t) => t > windowStart)
    askTimesRef.current = recent
    if (recent.length >= COACH_RATE_LIMIT) {
      const oldest = recent[0]
      return Math.ceil((oldest + COACH_RATE_WINDOW_MS - now) / 1000)
    }
    return 0
  }

  async function ask(q: string) {
    if (!q || busy) return
    const waitSec = rateLimitBlocked()
    if (waitSec > 0) {
      setErr(`问得太快啦，请 ${waitSec} 秒后再提问（免费版每分钟最多 ${COACH_RATE_LIMIT} 次，Pro 不限）。`)
      return
    }
    setInput('')
    setErr('')
    setMessages((prev) => [...prev, { role: 'user', text: q }])
    askTimesRef.current.push(Date.now())
    setBusy(true)
    // 立即插入一条「生成中」的教练气泡：随 SSE delta 增量追加，形成可见的
    // 「思考链路」（打字机效果），而非旧版 spinner 转满全程后一次性蹦出答案。
    setMessages((prev) => [...prev, { role: 'coach', text: '', streaming: true }])
    let got = false
    try {
      // AI 问答不计入拍照额度（只有 AI 拍照识别才消耗次数）
      const answer = await askCoach(q, ctx, (delta) => {
        got = true
        setMessages((prev) => {
          const next = prev.slice()
          const last = next[next.length - 1]
          if (last && last.role === 'coach' && last.streaming) {
            next[next.length - 1] = { ...last, text: last.text + delta }
          }
          return next
        })
      })
      // 收尾：定稿整段答案、关闭 streaming 光标
      setMessages((prev) => {
        const next = prev.slice()
        const last = next[next.length - 1]
        if (last && last.role === 'coach' && last.streaming) {
          next[next.length - 1] = { role: 'coach', text: answer }
        }
        return next
      })
    } catch (e) {
      // 出错时：若已流式吐出部分文字则保留（标记结束），否则移除空气泡再显示错误
      setMessages((prev) => {
        const next = prev.slice()
        const last = next[next.length - 1]
        if (last && last.role === 'coach' && last.streaming) {
          if (got && last.text.trim()) next[next.length - 1] = { role: 'coach', text: last.text }
          else next.pop()
        }
        return next
      })
      setErr(errText(e, '回答失败，请重试'))
    } finally {
      setBusy(false)
    }
  }

  function send() {
    const q = input.trim()
    if (!q || busy) return
    if (!hasAiConsent(profile)) {
      setPendingQuestion(q)
      setAiConsentOpen(true)
      return
    }
    void ask(q)
  }

  return (
    <div className="sheet-mask" onClick={onClose} role="presentation">
      <div
        className="sheet"
        onClick={(e) => e.stopPropagation()}
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="AI 饮食助手"
      >
        <div className="sheet-head">
          <h2 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            问问小蜜
            {/* 《标识办法》第四条（一）：交互场景界面显著提示——整个对话区都是 AI 生成 */}
            <AiLabel />
          </h2>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <button className="sheet-close" onClick={onClose} ref={closeRef} aria-label="关闭">×</button>
          </div>
        </div>

        <div className="coach-body" ref={bodyRef}>
          {messages.map((m, i) => {
            // 流式生成中的教练气泡：无文字时显示「思考中」，有文字后打字机渲染 + 光标。
            // 《标识办法》第四条（一）：生成**过程**与结果都要带「AI 生成」显式标识，
            // 只标完成态会让流式吐字的几秒钟内屏幕上出现无标识的 AI 文本。
            if (m.streaming) {
              return (
                <div key={i} className="coach-msg">
                  {m.text
                    ? (
                      <>
                        <div className="coach-ai-tag"><AiLabel /></div>
                        {m.text}<span className="coach-caret" />
                      </>
                    )
                    : (
                      <span className="coach-thinking">
                        <AiLabel />
                        <span className="spinner coach-spin" />
                        正在结合你的数据思考…
                      </span>
                    )}
                </div>
              )
            }
            return (
              <div key={i} className={`coach-msg ${m.role === 'user' ? 'mine' : ''}`}>
                {/* 《标识办法》第四条（一）：逐条标识只加在 AI 回复上 —— 用户自己打的字
                    不是生成合成内容，给它挂「AI 生成」徽章属虚假标识（与 mini 端 coach.tsx
                    的 m.role !== 'user' 门控同源同向） */}
                {m.role !== 'user' && (
                  <div className="coach-ai-tag">
                    <AiLabel />
                    <span className="coach-ai-hint">人工智能生成，可能存在误差，不构成医疗或营养建议</span>
                  </div>
                )}
                {m.text}
              </div>
            )
          })}
          {err && <div className="notice err">{err}</div>}
        </div>

        {/* 文字周边提示标识（《标识办法》第四条（一））：固定在输入区上方，不随消息滚动，全程可见 */}
        <AiLabel
          inline
          text="本页问答由模型实时生成，可能存在误差，不构成医疗或营养建议。"
          style={{ padding: '6px 14px 0', margin: 0 }}
        />

        <div className="coach-input">
          <input
            placeholder="输入你的问题…"
            maxLength={COACH_QUESTION_RULE.max}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void send()
            }}
          />
          <button className="btn" style={{ width: 88, flexShrink: 0 }} disabled={busy || !input.trim()} onClick={send}>
            发送
          </button>
        </div>
      </div>

      {aiConsentOpen && (
        <AiConsent
          kind="coach"
          onAgree={async () => {
            await grantAiConsent(profile)
            setProfile((p) => (p ? { ...p, ai_consented: true } : p))
            setAiConsentOpen(false)
            if (pendingQuestion) {
              const q = pendingQuestion
              setPendingQuestion('')
              void ask(q)
            }
          }}
          onDecline={() => {
            setPendingQuestion('')
            setAiConsentOpen(false)
          }}
        />
      )}
    </div>
  )
}
