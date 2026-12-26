-- 0078 · 蜜糖会员只能在仍有效时撤销
--
-- 页面用 isPro()：plan=pro 且 pro_until 仍晚于现在，过期后显示免费版。
-- 0067 的 honey_pro_refund_offer / undo_honey_pro 只看 plan=pro，不看到期日。
-- 蜜糖会员过期后库内 plan 仍可能是 pro、source 仍是 honey，免费用户就会看到「退回蜜糖」，
-- 并且能把已经用完的天数对应的蜜糖退回去。
-- 现金退款在会员到期后不再退。蜜糖撤销与此对齐：到期后不能再退回蜜糖。
-- 撤销与兑换共用同一把用户锁，避免一边加天数一边退回。
BEGIN;

CREATE OR REPLACE FUNCTION public.honey_pro_refund_offer(p_owner text)
RETURNS json
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_id     bigint;
  v_amount integer;
  v_days   integer;
  v_plan   text;
  v_source text;
  v_until  timestamptz;
BEGIN
  IF p_owner IS NULL OR btrim(p_owner) = '' THEN
    RETURN NULL;
  END IF;

  SELECT plan, source, pro_until INTO v_plan, v_source, v_until
    FROM entitlements WHERE owner_id = p_owner;
  IF v_plan IS DISTINCT FROM 'pro' THEN
    RETURN NULL;
  END IF;
  IF v_until IS NULL OR v_until <= now() THEN
    RETURN NULL;
  END IF;
  IF v_source IS NOT NULL AND v_source IS DISTINCT FROM 'honey' THEN
    RETURN NULL;
  END IF;

  SELECT h.id, h.amount INTO v_id, v_amount
    FROM honey_ledger h
   WHERE h.owner_id = p_owner
     AND h.reason = 'redeem'
     AND h.amount IN (-100, -2600)
     AND h.ref_id IS NULL
     AND NOT EXISTS (
       SELECT 1 FROM honey_ledger u
        WHERE u.owner_id = p_owner
          AND u.reason = 'redeem_undo'
          AND u.ref_id = 'pro-' || h.id::text
     )
   ORDER BY h.created_at DESC, h.id DESC
   LIMIT 1;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  v_days := CASE WHEN v_amount = -100 THEN 1 ELSE 30 END;
  RETURN json_build_object('points', -v_amount, 'days', v_days);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.undo_honey_pro(p_owner text)
RETURNS json
LANGUAGE plpgsql
VOLATILE SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_id     bigint;
  v_amount integer;
  v_days   integer;
  v_points integer;
  v_plan   text;
  v_source text;
  v_until  timestamptz;
  v_new    timestamptz;
BEGIN
  IF p_owner IS NULL OR btrim(p_owner) = '' THEN
    RETURN json_build_object('ok', false, 'error', 'missing_owner');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('dbee:redeem_honey:' || p_owner, 0));
  PERFORM pg_advisory_xact_lock(hashtextextended('dbee:undo_honey:' || p_owner, 0));

  SELECT plan, source, pro_until INTO v_plan, v_source, v_until
    FROM entitlements WHERE owner_id = p_owner FOR UPDATE;
  IF v_plan IS DISTINCT FROM 'pro' THEN
    RETURN json_build_object('ok', false, 'error', 'not_honey');
  END IF;
  IF v_until IS NULL OR v_until <= now() THEN
    RETURN json_build_object('ok', false, 'error', 'expired');
  END IF;
  IF v_source IS NOT NULL AND v_source IS DISTINCT FROM 'honey' THEN
    RETURN json_build_object('ok', false, 'error', 'not_honey');
  END IF;

  SELECT h.id, h.amount INTO v_id, v_amount
    FROM honey_ledger h
   WHERE h.owner_id = p_owner
     AND h.reason = 'redeem'
     AND h.amount IN (-100, -2600)
     AND h.ref_id IS NULL
     AND NOT EXISTS (
       SELECT 1 FROM honey_ledger u
        WHERE u.owner_id = p_owner
          AND u.reason = 'redeem_undo'
          AND u.ref_id = 'pro-' || h.id::text
     )
   ORDER BY h.created_at DESC, h.id DESC
   LIMIT 1;
  IF NOT FOUND THEN
    RETURN json_build_object('ok', false, 'error', 'nothing');
  END IF;

  v_days := CASE WHEN v_amount = -100 THEN 1 ELSE 30 END;
  v_points := -v_amount;

  INSERT INTO honey_ledger (owner_id, amount, reason, ref_id, expires_at)
  VALUES (p_owner, v_points, 'redeem_undo', 'pro-' || v_id::text, now() + interval '365 days');

  v_new := v_until - make_interval(days => v_days);
  IF v_new > now() THEN
    UPDATE entitlements
       SET pro_until = v_new, updated_at = now()
     WHERE owner_id = p_owner AND plan = 'pro'
       AND (source IS NULL OR source = 'honey');
  ELSE
    UPDATE entitlements
       SET plan = 'free', pro_until = NULL, source = NULL, updated_at = now()
     WHERE owner_id = p_owner AND plan = 'pro'
       AND (source IS NULL OR source = 'honey');
  END IF;

  RETURN json_build_object('ok', true, 'points', v_points, 'days', v_days);
END;
$fn$;

REVOKE ALL ON FUNCTION public.honey_pro_refund_offer(text) FROM PUBLIC, anon, authenticated, dbee_app;
REVOKE ALL ON FUNCTION public.undo_honey_pro(text) FROM PUBLIC, anon, authenticated, dbee_app;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dbee_web') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.honey_pro_refund_offer(text) FROM dbee_web';
    EXECUTE 'REVOKE ALL ON FUNCTION public.undo_honey_pro(text) FROM dbee_web';
  END IF;
END $$;
GRANT EXECUTE ON FUNCTION public.honey_pro_refund_offer(text) TO dbee_app;
GRANT EXECUTE ON FUNCTION public.undo_honey_pro(text) TO dbee_app;

DO $$
BEGIN
  IF to_regclass('public.schema_migrations') IS NULL THEN
    RAISE NOTICE '0078: schema_migrations 不存在，跳过追踪';
    RETURN;
  END IF;
  INSERT INTO public.schema_migrations (version, name, status, applied_by, note)
  VALUES ('0078', 'honey-refund-active-only', 'applied', 'self',
          '蜜糖会员到期后不能再退回蜜糖；撤销与兑换共用用户锁')
  ON CONFLICT (version, name) DO UPDATE SET
    status = EXCLUDED.status, applied_by = EXCLUDED.applied_by, note = EXCLUDED.note;
END $$;

NOTIFY pgrst, 'reload schema';

COMMIT;
