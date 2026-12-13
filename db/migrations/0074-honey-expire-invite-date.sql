-- 0074 · 积分过期按剩余冲销；邀请绑定日用上海日期（2026-12-13）
--
-- 余额仍由 honey_balance() 重算：忽略 reason=expire，只加总未到期批次里还没花掉的剩余。
-- 本迁移只改「打开蜜糖页时补的过期行」：金额改为该批剩余，同一原流水只补一次。
-- 已经写过的整笔冲销不改、不删。邀请函数只影响之后的结算，不重算已入账的邀请积分。
BEGIN;

CREATE OR REPLACE FUNCTION public.expire_stale_honey()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid text := auth.uid();
  v_count integer := 0;
  r record;
  v_lots_id bigint[] := ARRAY[]::bigint[];
  v_lots_expires timestamptz[] := ARRAY[]::timestamptz[];
  v_lots_remain numeric[] := ARRAY[]::numeric[];
  v_debt numeric := 0;
  v_remain numeric;
  v_born_expired boolean;
  v_left numeric;
  v_spend_at timestamptz;
  v_best integer;
  v_i integer;
  v_used numeric;
  v_now timestamptz := now();
  v_claw integer;
BEGIN
  IF v_uid IS NULL OR v_uid = '' THEN RETURN 0; END IF;
  -- 与 honey_balance() 同一套先到期先花。过期行不参与摊销。
  -- 只把该批还没花掉的剩余写成一条冲销，同一批（exp:原流水 id）只写一次。
  -- 已有的整笔冲销不改写：余额计算忽略 reason='expire'，改写历史行会让明细对不上当时的账。
  FOR r IN
    SELECT id, amount, reason, expires_at, created_at
    FROM honey_ledger
    WHERE owner_id = v_uid
    ORDER BY created_at NULLS FIRST, id
  LOOP
    IF r.amount > 0 THEN
      v_remain := r.amount::numeric;
      v_born_expired := r.expires_at IS NOT NULL
        AND r.expires_at <= COALESCE(r.created_at, '-infinity'::timestamptz);
      IF v_debt > 0 AND NOT v_born_expired THEN
        v_used := LEAST(v_remain, v_debt);
        v_remain := v_remain - v_used;
        v_debt := v_debt - v_used;
      END IF;
      v_lots_id := array_append(v_lots_id, r.id);
      v_lots_expires := array_append(v_lots_expires, r.expires_at);
      v_lots_remain := array_append(v_lots_remain, v_remain);
    ELSIF r.amount < 0 AND r.reason IS DISTINCT FROM 'expire' THEN
      v_left := (-r.amount)::numeric;
      v_spend_at := COALESCE(r.created_at, '-infinity'::timestamptz);
      WHILE v_left > 0 LOOP
        v_best := 0;
        FOR v_i IN 1..coalesce(array_length(v_lots_remain, 1), 0) LOOP
          IF v_lots_remain[v_i] <= 0 THEN CONTINUE; END IF;
          IF v_lots_expires[v_i] IS NOT NULL AND v_lots_expires[v_i] <= v_spend_at THEN CONTINUE; END IF;
          IF v_best = 0 THEN
            v_best := v_i;
          ELSIF v_lots_expires[v_best] IS NULL THEN
            IF v_lots_expires[v_i] IS NOT NULL THEN v_best := v_i; END IF;
          ELSIF v_lots_expires[v_i] IS NOT NULL AND v_lots_expires[v_i] < v_lots_expires[v_best] THEN
            v_best := v_i;
          END IF;
        END LOOP;
        EXIT WHEN v_best = 0;
        v_used := LEAST(v_lots_remain[v_best], v_left);
        v_lots_remain[v_best] := v_lots_remain[v_best] - v_used;
        v_left := v_left - v_used;
      END LOOP;
      v_debt := v_debt + v_left;
    END IF;
  END LOOP;

  FOR v_i IN 1..coalesce(array_length(v_lots_remain, 1), 0) LOOP
    IF v_lots_expires[v_i] IS NULL OR v_lots_expires[v_i] > v_now THEN CONTINUE; END IF;
    v_claw := round(v_lots_remain[v_i])::integer;
    IF v_claw < 1 THEN CONTINUE; END IF;
    IF EXISTS (
      SELECT 1 FROM honey_ledger e
      WHERE e.owner_id = v_uid AND e.reason = 'expire' AND e.ref_id = 'exp:' || v_lots_id[v_i]
    ) THEN CONTINUE; END IF;
    INSERT INTO honey_ledger (owner_id, amount, reason, ref_id)
    VALUES (v_uid, -v_claw, 'expire', 'exp:' || v_lots_id[v_i]);
    v_count := v_count + 1;
  END LOOP;
  RETURN v_count;
END;
$function$;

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
  -- 0074：绑定日用上海日期，与邀请人月度上限的时区一致。不重算已经结算的邀请。
  SELECT invited_by,
         COALESCE((invited_at AT TIME ZONE 'Asia/Shanghai')::date, (created_at AT TIME ZONE 'Asia/Shanghai')::date)
    INTO v_inviter, v_bind_date
    FROM profiles WHERE owner_id = v_uid;
  IF v_inviter IS NULL THEN RETURN false; END IF;
  SELECT count(DISTINCT log_date) INTO v_logged_days FROM meal_entries
   WHERE owner_id = v_uid AND log_date >= v_bind_date AND log_date <= v_bind_date + interval '6 days';
  IF v_logged_days < 5 THEN RETURN false; END IF;
  SELECT COALESCE(SUM(amount), 0) INTO v_month_honey FROM honey_ledger
   WHERE owner_id = v_inviter AND reason IN ('inviter_register', 'inviter_checkin')
     AND created_at >= date_trunc('month', now() AT TIME ZONE 'Asia/Shanghai') AT TIME ZONE 'Asia/Shanghai';
  -- 邀请人月度上限只停邀请人自己的 250。新用户的 200 分和 7 天 Pro 照发。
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
    RETURN;
  END IF;
  INSERT INTO public.schema_migrations (version, name, status, applied_by, note)
  VALUES ('0074', 'honey-expire-invite-date', 'applied', 'self',
          '过期冲销改为未花掉的剩余且同一批一次；邀请绑定日改为上海日期，不重算旧邀请')
  ON CONFLICT (version, name) DO UPDATE SET
    status = EXCLUDED.status, applied_by = EXCLUDED.applied_by, note = EXCLUDED.note;
END $$;

NOTIFY pgrst, 'reload schema';

COMMIT;
