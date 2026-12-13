/**
 * 意见反馈链路护栏（2026-12-13 新建）。
 *
 * 防的是三件事：
 *   ① 退回「mailto / 复制到剪贴板」——那正是这次要解决的问题（用户得自己发邮件）。
 *   ② 把「发信」当成真相源——163 有日上限、授权码会过期，邮件失败不能让反馈丢。
 *   ③ 反馈表被 PostgREST 暴露——public 下所有表都会变成 REST 端点，
 *      所以既要 RLS 无 policy，也要在权限层 REVOKE 再挡一道。
 *
 * 🔴 必须剥离注释再断言：源码里有大量「为什么不再用 mailto」的说明注释，
 *    不剥离就会永远误报红，而永远红的测试等于没有测试。
 *
 * 运行：npx vitest run tools/feedback-gateway.test.ts
 */
import { readFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8')

// ---------------------------------------------------------------------------
// 注释剥离（保留行号：注释字符 → 空格）
// ---------------------------------------------------------------------------
type Lex = 'code' | 'line' | 'block' | 'sq' | 'dq' | 'tpl'

function stripComments(src: string): string {
  const out = src.split('')
  let s: Lex = 'code'
  let i = 0
  while (i < src.length) {
    const c = src[i]
    const c2 = src[i + 1]
    switch (s) {
      case 'code':
        if (c === '/' && c2 === '/') {
          s = 'line'; out[i] = ' '; out[i + 1] = ' '; i += 2; continue
        }
        if (c === '/' && c2 === '*') {
          s = 'block'; out[i] = ' '; out[i + 1] = ' '; i += 2; continue
        }
        if (c === "'") { s = 'sq'; i++; continue }
        if (c === '"') { s = 'dq'; i++; continue }
        if (c === '`') { s = 'tpl'; i++; continue }
        i++; continue
      case 'line':
        if (c === '\n') { s = 'code'; i++; continue }
        out[i] = ' '; i++; continue
      case 'block':
        if (c === '*' && c2 === '/') {
          out[i] = ' '; out[i + 1] = ' '; s = 'code'; i += 2; continue
        }
        if (c !== '\n') out[i] = ' '
        i++; continue
      case 'sq':
        if (c === '\\') { i += 2; continue }
        if (c === "'") s = 'code'
        i++; continue
      case 'dq':
        if (c === '\\') { i += 2; continue }
        if (c === '"') s = 'code'
        i++; continue
      case 'tpl':
        // 模板字符串整体视为字符串；用户文案都在模板串里，必须保留（不能当注释剥掉）
        if (c === '\\') { i += 2; continue }
        if (c === '`') s = 'code'
        i++; continue
    }
  }
  return out.join('')
}

const MIGRATION = 'db/migrations/0073-feedback.sql'
const SERVER = 'server/lib/feedback.mjs'
const APP = 'server/lib/app.mjs'
const SMS = 'server/lib/sms.mjs'
const WEB_CLIENT = 'src/lib/feedbackClient.ts'
const WEB_PAGE = 'src/pages/ProfileScreen.tsx'
const MINI_CLIENT = 'mini/src/lib/feedback.ts'
const MINI_PAGE = 'mini/src/pages/profile/profile.tsx'

describe('意见反馈 · 迁移与库权限', () => {
  it('0073 迁移存在，且登记进 schema_migrations', () => {
    expect(existsSync(join(ROOT, MIGRATION))).toBe(true)
    const sql = read(MIGRATION)
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS public.feedback')
    expect(sql).toContain("VALUES ('0073', 'feedback'")
  })

  it('feedback 表开且强制 RLS，并对 authenticated/anon 在权限层也 REVOKE', () => {
    const sql = read(MIGRATION)
    expect(sql).toContain('ENABLE ROW LEVEL SECURITY')
    expect(sql).toContain('FORCE ROW LEVEL SECURITY')
    expect(sql).toContain('REVOKE ALL ON public.feedback FROM authenticated')
    expect(sql).toContain('REVOKE ALL ON public.feedback FROM anon')
  })

  it('只把读写权授给网关连接角色 dbee_app', () => {
    const sql = read(MIGRATION)
    expect(sql).toContain('GRANT SELECT, INSERT, UPDATE ON public.feedback TO dbee_app')
    // 反馈是审计留痕，不给 DELETE 口子
    expect(sql).not.toMatch(/GRANT[^;]*DELETE[^;]*ON public\.feedback/i)
  })
})

describe('意见反馈 · 网关端点', () => {
  it('app.mjs 注册了 POST /.cloud/feedback 且接的是 feedback.submit', () => {
    const code = stripComments(read(APP))
    expect(code).toContain("router.on('POST', '/.cloud/feedback', wrap(feedback.submit))")
  })

  it('端点必须鉴权：走 authOwnerIdStrict（含 token_version），不得裸放行', () => {
    const code = stripComments(read(SERVER))
    expect(code).toContain('authOwnerIdStrict(req)')
    expect(code).toContain('if (!ownerId) return cloudError(res, 401')
  })

  it('先落库、再发信：INSERT 必须早于 sendMail 调用（邮件不是真相源）', () => {
    const code = stripComments(read(SERVER))
    const insertAt = code.indexOf('INSERT INTO public.feedback')
    const sendAt = code.indexOf('await sendMail(')
    expect(insertAt).toBeGreaterThan(-1)
    expect(sendAt).toBeGreaterThan(insertAt)
  })

  it('发信失败只标 email_status，不改对用户的 200 答复', () => {
    const code = stripComments(read(SERVER))
    // 断言落在**真正写入 email_status 的那条 UPDATE** 上，而不是日志里的同名字符串
    const at = code.indexOf('UPDATE public.feedback')
    expect(at).toBeGreaterThan(-1)
    const updateBlock = code.slice(at, at + 400)
    expect(updateBlock).toContain("sent.ok ? 'sent' : 'failed'")
    expect(code).toContain('return { status: 200, body: { ok: true, id } }')
  })

  it('两条配额都在：按用户 24h 与全站自然日', () => {
    const code = stripComments(read(SERVER))
    expect(code).toContain("interval '24 hours'")
    expect(code).toContain("AT TIME ZONE 'Asia/Shanghai'")
    expect(code).toContain('feedback_quota')
  })

  it('用户原文进邮件前做 HTML 转义（防正文里的标签污染邮件）', () => {
    const code = stripComments(read(SERVER))
    expect(code).toContain('escapeHtml(text)')
    expect(code).toContain(".replace(/</g, '&lt;')")
  })

  it('邮件正文只带掩码标识，不带手机号明文', () => {
    const code = stripComments(read(SERVER))
    expect(code).toContain('ident_masked')
    expect(code).not.toContain('ident_plain')
  })
})

describe('意见反馈 · 复用既有 SMTP，不引新依赖', () => {
  it('sms.mjs 导出 sendMail 并复用 sendSmtp，未引入 nodemailer', () => {
    const code = stripComments(read(SMS))
    expect(code).toContain('export async function sendMail(')
    expect(code).toContain('await sendSmtp({ ...smtp, to, message, logger })')
    expect(code).not.toContain('nodemailer')
  })
})

describe('意见反馈 · 四端入口不再让用户自己发邮件', () => {
  it('主端不再用 mailto 跳转，改为调用 submitFeedback', () => {
    const code = stripComments(read(WEB_PAGE))
    expect(code).not.toContain('mailto:')
    expect(code).toContain('submitFeedback(')
  })

  it('主端客户端打的是 /.cloud/feedback', () => {
    const code = stripComments(read(WEB_CLIENT))
    expect(code).toContain('/.cloud/feedback')
    expect(code).toContain('authorization: `Bearer ${accessToken}`')
  })

  it('小程序不再把反馈复制到剪贴板让用户自己发', () => {
    const code = stripComments(read(MINI_PAGE))
    expect(code).not.toContain('setClipboardData')
    expect(code).toContain('submitFeedback(')
  })

  it('小程序客户端同样打 /.cloud/feedback，client 标记为 mini', () => {
    const code = stripComments(read(MINI_CLIENT))
    expect(code).toContain("gatewayPost<{ ok: boolean; id: number }>('/.cloud/feedback'")
    expect(code).toContain("client: 'mini'")
  })
})
