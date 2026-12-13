/**
 * 意见反馈直发客服邮箱（2026-12-13）。
 *
 *   POST /.cloud/feedback      + Bearer
 *        req  { text: string, client?: 'web'|'ios'|'android'|'mini' }
 *        resp { ok: true, id: number }
 *
 * ── 链路设计（为什么是「先落库、再发信」）────────────────────────────
 *   用户 → 网关（JWT + 配额）→ INSERT feedback（真相源）→ SMTP 发到客服邮箱
 *   → 回写 email_status。
 *   邮件只是「通知客服」的通道：163 有日发信上限、授权码会过期、内容可能被判垃圾。
 *   任何一环失败都不能让用户的反馈丢掉，所以入库成功即对用户算「已收到」，
 *   发信失败只标 failed，后台可补发（SELECT 一下就能捞出来）。
 *
 * ── 为什么是「自己发给自己」──────────────────────────────────────────
 *   用户手机号登录，系统不采集邮箱；而 SMTP 的发件人由**登录账号**决定，
 *   163 强制 From = 认证账号（不一致直接 554 拒信）。所以只能是
 *   「网关以 dbeeSupport@163.com 身份发出、投回同一收件箱」，
 *   靠正文里的 owner_id / 掩码标识 / 端 / 时间区分是谁提的。
 *
 * ── 隐私边界 ─────────────────────────────────────────────────────────
 *   · 正文只带 user 的**掩码**标识（app_users.ident_masked），不落、不发手机号明文
 *   · 不记录 IP（无归属库即是裸 IP，属额外个人信息，收益低于风险）
 *   · 用户原文做 HTML 转义后再进邮件，避免正文里的 <script> 之类污染邮件客户端
 *
 * ── 配额（两条都要有，缺一不可）───────────────────────────────────────
 *   · 按用户 24h ≤ 5 条：挡住单账号刷屏（也是 SMTP 保护）
 *   · 全站每个自然日（北京时间）≤ 150 封：163 web 端上限 180/日，留 30 封余量给
 *     登录验证码。超限**仍然入库**，只是不发信（email_status='skipped'）。
 */
import { cloudError } from './http.mjs'
import { sendMail } from './sms.mjs'

/** 用户原文上限（前端 maxLength=500，服务端放宽到 1000 兜住旧客户端/直调） */
const MAX_TEXT = 1000
/** 配额默认值（可由 FEEDBACK_USER_DAILY_CAP / FEEDBACK_DAILY_CAP 覆盖，见 config.mjs） */
const DEFAULT_USER_DAILY_CAP = 5
/** 全站每自然日上限默认值（163 web 端 180/日，留 30 封余量给验证码） */
const DEFAULT_GLOBAL_DAILY_CAP = 150

/** 客户端来源白名单（只做归一，不信任其语义） */
const CLIENTS = new Set(['web', 'ios', 'android', 'mini'])
const CLIENT_LABEL = { web: '网页', ios: 'iOS', android: 'Android', mini: '小程序' }

/** HTML 转义：用户原文只作为文本进邮件，绝不拼进标签结构 */
function escapeHtml(s) {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** 北京时间「YYYY-MM-DD HH:mm」——日志与邮件都用它，避免运维看 UTC 换算 */
function bjTime(d = new Date()) {
  const t = new Date(d.getTime() + 8 * 3600_000)
  return t.toISOString().slice(0, 16).replace('T', ' ')
}

/**
 * @param {object} deps
 * @param {object} deps.cfg      loadConfig() 产物
 * @param {object} deps.pool     业务角色连接池（dbee_app；feedback 表只授给它）
 * @param {object} deps.logger
 * @param {object} deps.auth     createAuthHandlers() 返回值（复用 authOwnerIdStrict）
 */
export function createFeedbackHandlers({ cfg, pool, logger, auth }) {
  const { authOwnerIdStrict } = auth
  const userCap = cfg.feedbackUserDailyCap || DEFAULT_USER_DAILY_CAP
  const dailyCap = cfg.feedbackDailyCap || DEFAULT_GLOBAL_DAILY_CAP

  /** 客服邮箱：显式 FEEDBACK_INBOX，默认回落到 SMTP 登录账号（自寄自收） */
  const inbox = () => cfg.feedbackInbox || cfg.emailSmtpUser || ''

  const smtp = () => ({
    host: cfg.emailSmtpHost,
    port: cfg.emailSmtpPort,
    secure: cfg.emailSmtpSecure,
    user: cfg.emailSmtpUser,
    pass: cfg.emailSmtpPass,
    from: cfg.emailSmtpFrom || cfg.emailSmtpUser,
    fromName: cfg.emailSmtpFromName,
  })

  async function submit(req, res, body) {
    const ownerId = await authOwnerIdStrict(req)
    if (!ownerId) return cloudError(res, 401, '登录已过期，请重新登录后再提交', 'unauthorized')

    const raw = typeof body?.text === 'string' ? body.text : ''
    const text = raw.trim()
    if (!text) return cloudError(res, 400, '反馈内容不能为空', 'empty_text')
    if (text.length > MAX_TEXT) {
      return cloudError(res, 400, `反馈最多 ${MAX_TEXT} 字，请精简后再提交`, 'text_too_long')
    }
    const clientRaw = typeof body?.client === 'string' ? body.client.trim().toLowerCase() : ''
    const client = CLIENTS.has(clientRaw) ? clientRaw : 'unknown'

    // ① 按用户配额：先查再插（并发下可能略超 1 条，不值得为此上锁）
    try {
      const { rows } = await pool.query(
        `SELECT count(*)::int AS n FROM public.feedback
          WHERE owner_id = $1 AND created_at > now() - interval '24 hours'`,
        [ownerId],
      )
      if ((rows[0]?.n ?? 0) >= userCap) {
        return cloudError(
          res, 429,
          `今天已经提交过 ${userCap} 条反馈了。我们会尽快回复，请先等我们的消息。`,
          'feedback_quota',
        )
      }
    } catch (err) {
      // 查配额失败不该直接挡住用户 —— 记日志后放行，靠全局日上限兜底
      logger.error(`[feedback] 配额查询失败，放行本次提交: ${err?.message || err}`)
    }

    // ② 全站日配额（超限仍入库，只是不发信）
    let globalCount = 0
    try {
      const { rows } = await pool.query(
        `SELECT count(*)::int AS n FROM public.feedback
          WHERE created_at >= (date_trunc('day', now() AT TIME ZONE 'Asia/Shanghai')
                               AT TIME ZONE 'Asia/Shanghai')`,
      )
      globalCount = rows[0]?.n ?? 0
    } catch (err) {
      logger.error(`[feedback] 日配额查询失败，按未超限处理: ${err?.message || err}`)
    }
    const overDailyCap = globalCount >= dailyCap

    // ③ 落库（真相源）。失败 → 用户真的要重试，此时必须如实报错
    let id
    try {
      const { rows } = await pool.query(
        `INSERT INTO public.feedback (owner_id, body, client, email_status)
         VALUES ($1, $2, $3, $4) RETURNING id`,
        [ownerId, text, client, overDailyCap ? 'skipped' : 'pending'],
      )
      id = rows[0]?.id
    } catch (err) {
      logger.error(`[feedback] 入库失败: ${err?.message || err}`)
      return cloudError(res, 500, '反馈提交失败，请稍后再试', 'insert_failed')
    }

    // ④ 取掩码标识（只用于邮件正文定位用户；查不到也不影响提交）
    let masked = ''
    try {
      const { rows } = await pool.query(
        'SELECT ident_masked FROM public.app_users WHERE owner_id = $1',
        [ownerId],
      )
      masked = rows[0]?.ident_masked || ''
    } catch {
      // app_users 读失败（权限/RLS 变动）不该影响反馈本身，留空即可
    }

    if (overDailyCap) {
      logger.warn(`[feedback] 全站日配额已满（${globalCount}/${dailyCap}），id=${id} 只入库不发信`)
      return { status: 200, body: { ok: true, id } }
    }

    // ⑤ 发信（失败只标状态，绝不改变对用户的答复）
    const firstLine = text.split('\n')[0].trim()
    const subject = `[用户反馈] ${firstLine.length > 30 ? `${firstLine.slice(0, 30)}…` : firstLine}`
    const html = [
      '<div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#333">',
      `  <p style="font-size:15px;margin:0 0 12px"><b>用户反馈</b> #${id}</p>`,
      '  <table style="font-size:13px;color:#666;border-collapse:collapse;margin:0 0 16px">',
      `    <tr><td style="padding:2px 12px 2px 0">用户</td><td>${escapeHtml(masked || ownerId)}</td></tr>`,
      `    <tr><td style="padding:2px 12px 2px 0">端</td><td>${CLIENT_LABEL[client] || '未知'}</td></tr>`,
      `    <tr><td style="padding:2px 12px 2px 0">时间</td><td>${bjTime()}（北京时间）</td></tr>`,
      '  </table>',
      `  <div style="white-space:pre-wrap;font-size:15px;line-height:1.6;padding:14px;background:#faf7f2;border-radius:10px;border:1px solid #eee">${escapeHtml(text)}</div>`,
      `  <p style="font-size:12px;color:#aaa;margin:16px 0 0">owner_id=${escapeHtml(ownerId)} · 本条为系统代发（用户未留邮箱）</p>`,
      '</div>',
    ].join('\n')

    const sent = await sendMail({ to: inbox(), subject, html, smtp: smtp(), logger })

    try {
      await pool.query(
        `UPDATE public.feedback
            SET email_status = $2, email_error = $3, sent_at = $4
          WHERE id = $1`,
        [id, sent.ok ? 'sent' : 'failed', sent.ok ? null : String(sent.error || '').slice(0, 200), sent.ok ? new Date() : null],
      )
    } catch (err) {
      // 状态回写失败不影响用户；日志里能靠 id 人工补
      logger.error(`[feedback] 状态回写失败 id=${id}: ${err?.message || err}`)
    }

    logger.info(`[feedback] 收到反馈 id=${id} client=${client} email=${sent.ok ? 'sent' : 'failed'}`)
    return { status: 200, body: { ok: true, id } }
  }

  return { submit }
}
