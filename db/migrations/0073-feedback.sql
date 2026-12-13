-- 0073 · 意见反馈落库（2026-12-13）
--
-- 为什么先落库再发信：
--   反馈的真相源是库，邮件只是「通知客服」的通道。163 有日发信上限（web 端 180/日）、
--   授权码可能过期、内容可能触发垃圾/退信 —— 任何一环失败都不该让用户的反馈丢失。
--   故：INSERT 成功即对用户算「已收到」，邮件失败只把 email_status 标 failed，可后台补发。
--
-- 为什么邮件是「自己发给自己」：
--   用户是手机号登录，系统不采集邮箱；SMTP 的发件人又被 163 强制等于登录账号
--   （From ≠ 认证账号 → 554 拒信）。所以方向只能是「网关以 dbeeSupport@163.com
--   身份发出、投回同一收件箱」。正文里带 owner_id / 掩码标识 / 端 / 时间，足以定位用户。
--
-- 隐私：body 存用户原文；不落手机号明文（掩码取自 app_users.ident_masked）。
BEGIN;

CREATE TABLE IF NOT EXISTS public.feedback (
  id           bigserial   PRIMARY KEY,
  -- 与其它业务表同构的 19 位数字串（网关签发，见 server/identity.mjs）
  owner_id     text        NOT NULL,
  -- 用户原文。上限在网关侧校验（1000 字），这里只兜底非空
  body         text        NOT NULL CHECK (length(btrim(body)) > 0),
  -- 客户端来源：web / ios / android / mini（网关只做白名单归一，未知值记 unknown）
  client       text        NOT NULL DEFAULT 'unknown',
  -- 邮件投递状态：pending 已入库待发 / sent 已发出 / failed 发送失败 / skipped 超日配额未发
  email_status text        NOT NULL DEFAULT 'pending'
                           CHECK (email_status IN ('pending', 'sent', 'failed', 'skipped')),
  -- 失败原因（截断后存，便于后台判断是授权码过期还是被拒信）
  email_error  text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  sent_at      timestamptz
);

COMMENT ON TABLE public.feedback IS
  '用户意见反馈（0073）。库为真相源，邮件只是通知客服的通道；对前端完全不可见。';

COMMENT ON COLUMN public.feedback.email_status IS
  'pending/sent/failed/skipped —— 发信失败不影响用户看到「已收到」，后台可补发。';

-- 运营查最新反馈 / 后台补发失败邮件都按时间倒序扫
CREATE INDEX IF NOT EXISTS feedback_created_idx
  ON public.feedback (created_at DESC);

-- 配额查询：同一用户 24h 内提交次数
CREATE INDEX IF NOT EXISTS feedback_owner_created_idx
  ON public.feedback (owner_id, created_at DESC);

-- ── RLS：开且强制，**不放 policy 给 authenticated/anon** ──────────────────
-- 与 0031 app_users 同一套口径：PostgREST 会把 public 下的表全暴露成 REST 端点，
-- 所以既要靠 RLS 无 policy 挡住，也要在权限层 REVOKE 再挡一道（纵深防御）。
ALTER TABLE public.feedback ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.feedback FORCE ROW LEVEL SECURITY;

REVOKE ALL ON public.feedback FROM PUBLIC;
REVOKE ALL ON public.feedback FROM anon;
REVOKE ALL ON public.feedback FROM authenticated;

-- 网关连接角色（dbee_app）：唯一能读写反馈的角色。
-- 刻意不给 DELETE —— 用户反馈属审计留痕，只能由运维在库里手工处理。
GRANT USAGE ON SCHEMA public TO dbee_app;
GRANT SELECT, INSERT, UPDATE ON public.feedback TO dbee_app;
GRANT USAGE, SELECT ON SEQUENCE public.feedback_id_seq TO dbee_app;

DROP POLICY IF EXISTS feedback_gateway_access ON public.feedback;
CREATE POLICY feedback_gateway_access ON public.feedback
  FOR ALL TO dbee_app
  USING (true) WITH CHECK (true);

DO $$
BEGIN
  IF to_regclass('public.schema_migrations') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO public.schema_migrations (version, name, status, applied_by, note)
  VALUES ('0073', 'feedback', 'applied', 'self',
          '意见反馈落库：feedback 表（RLS 仅 dbee_app 可读写，邮件状态可补发）')
  ON CONFLICT (version, name) DO UPDATE SET
    status = EXCLUDED.status, applied_by = EXCLUDED.applied_by, note = EXCLUDED.note;
END $$;

NOTIFY pgrst, 'reload schema';

COMMIT;
