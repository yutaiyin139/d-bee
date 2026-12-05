-- 0063 · 邀请结算：邀请人月度上限只停他自己的 250
-- 被邀请人达标后仍得 200 分和 7 天 Pro。7 天只在新写入那一笔时发放，避免重复调用叠天数。
BEGIN;

CREATE OR REPLACE FUNCTION public.settle_invite_checkin()
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid text := auth.uid();
  v_inviter text;
  v_bind_date date;
  v_logged_days integer;
  v_ent bigint;
  v_plan text;
  v_until timestamptz;
  v_month_honey integer;
  v_invitee_new integer := 0;
  v_inviter_new integer := 0;
BEGIN
  IF v_uid IS NULL OR v_uid = '' THEN RETURN false; END IF;
  SELECT invited_by, COALESCE(invited_at::date, created_at::date) INTO v_inviter, v_bind_date FROM profiles WHERE owner_id = v_uid;
  IF v_inviter IS NULL THEN RETURN false; END IF;
  SELECT count(DISTINCT log_date) INTO v_logged_days FROM meal_entries
   WHERE owner_id = v_uid AND log_date >= v_bind_date AND log_date <= v_bind_date + interval '6 days';
  IF v_logged_days < 5 THEN RETURN false; END IF;
  SELECT COALESCE(SUM(amount), 0) INTO v_month_honey FROM honey_ledger
   WHERE owner_id = v_inviter AND reason IN ('inviter_register', 'inviter_checkin')
     AND created_at >= date_trunc('month', now() AT TIME ZONE 'Asia/Shanghai') AT TIME ZONE 'Asia/Shanghai';
  INSERT INTO honey_ledger (owner_id, amount, reason, ref_id, expires_at)
  VALUES (v_uid, 200, 'invitee_checkin', 'settle-' || v_inviter, now() + make_interval(days => 365)) ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS v_invitee_new = ROW_COUNT;
  IF v_month_honey + 250 <= 3000 THEN
    INSERT INTO honey_ledger (owner_id, amount, reason, ref_id, expires_at)
    VALUES (v_inviter, 250, 'inviter_checkin', 'settle-' || v_uid, now() + make_interval(days => 365)) ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS v_inviter_new = ROW_COUNT;
  END IF;
  IF v_invitee_new > 0 THEN
    SELECT id, plan, pro_until INTO v_ent, v_plan, v_until FROM entitlements WHERE owner_id = v_uid;
    IF v_plan IS DISTINCT FROM 'lifetime' THEN
      IF v_ent IS NULL THEN
        INSERT INTO entitlements (owner_id, plan, pro_until, source) VALUES (v_uid, 'pro', now() + make_interval(days => 7), 'invite');
      ELSIF v_plan = 'pro' AND v_until IS NOT NULL AND v_until > now() THEN
        UPDATE entitlements SET pro_until = v_until + make_interval(days => 7), updated_at = now() WHERE id = v_ent;
      ELSE
        UPDATE entitlements SET plan = 'pro', pro_until = now() + make_interval(days => 7), updated_at = now() WHERE id = v_ent;
      END IF;
    END IF;
  END IF;
  RETURN v_invitee_new > 0 OR v_inviter_new > 0;
END;
$function$;

DO $$
BEGIN
  IF to_regclass('public.schema_migrations') IS NULL THEN
    RAISE NOTICE '0063: schema_migrations 不存在，跳过追踪';
    RETURN;
  END IF;
  INSERT INTO public.schema_migrations (version, name, status, applied_by, note)
  VALUES ('0063', 'invite-cap-split', 'applied', 'self',
          '邀请人月度上限只停邀请人 250，被邀请人 200 分和 7 天照发')
  ON CONFLICT (version, name) DO UPDATE SET
    status = EXCLUDED.status, applied_by = EXCLUDED.applied_by, note = EXCLUDED.note;
END $$;

NOTIFY pgrst, 'reload schema';

COMMIT;
