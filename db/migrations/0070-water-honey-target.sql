-- 0070 · 饮水积分达标与页面目标用同一公式
--
-- 页面 waterTargetMl：32ml/kg，收到 1500–3500，再取 50 的整数倍；无体重按 1800。
-- 库内 grant_honey / refund_checkin_water_by_date 原先用 体重×35（缺体重按 60kg → 2100）。
-- 用户在页面上已经达标时，服务端仍会拒绝 +2 分。
--
-- 本迁移只改这个目标值：发分、收回，以及徽章里的饮水达标天数。
-- 记餐 +5、运动 +2、里程碑、兑换价格、恢复购买都不动。
BEGIN;

CREATE OR REPLACE FUNCTION public.water_target_ml(p_weight numeric)
RETURNS integer
LANGUAGE sql
IMMUTABLE
AS $function$
  SELECT CASE
    WHEN p_weight IS NULL OR p_weight <= 0 THEN 1800
    ELSE GREATEST(1500, LEAST(3500, (round((p_weight * 32) / 50.0))::integer * 50))
  END
$function$;

CREATE OR REPLACE FUNCTION public.badge_stats()
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid text := auth.uid();
  v_photo int;
  v_barcode int;
  v_recipe int;
  v_water int;
  v_exercise int;
  v_lost numeric;
  v_invitees int;
  v_settled int;
  v_water_target numeric;
BEGIN
  IF v_uid IS NULL THEN
    RETURN json_build_object('error', 'not_authenticated');
  END IF;
  SELECT COUNT(*) FILTER (WHERE source = 'photo'), COUNT(*) FILTER (WHERE source = 'barcode')
  INTO v_photo, v_barcode FROM meal_entries WHERE owner_id = v_uid;
  SELECT COUNT(*) INTO v_recipe FROM recipes WHERE owner_id = v_uid;
  SELECT public.water_target_ml(current_weight_kg) INTO v_water_target FROM profiles WHERE owner_id = v_uid;
  v_water_target := COALESCE(v_water_target, public.water_target_ml(NULL));
  SELECT COUNT(*) INTO v_water FROM (
    SELECT log_date FROM water_logs WHERE owner_id = v_uid GROUP BY log_date HAVING SUM(amount_ml) >= v_water_target
  ) t;
  SELECT COUNT(*) INTO v_exercise FROM exercise_logs WHERE owner_id = v_uid;
  IF (SELECT goal FROM profiles WHERE owner_id = v_uid) = 'lose' THEN
    SELECT COALESCE(
      (SELECT start_weight_kg FROM profiles WHERE owner_id = v_uid), 0
    ) - COALESCE(
      (SELECT weight_kg FROM weight_logs WHERE owner_id = v_uid ORDER BY log_date DESC, id DESC LIMIT 1),
      (SELECT current_weight_kg FROM profiles WHERE owner_id = v_uid), 0
    ) INTO v_lost;
  ELSE
    v_lost := 0;
  END IF;
  SELECT COUNT(*) INTO v_invitees FROM profiles WHERE invited_by = v_uid;
  SELECT COUNT(*) INTO v_settled FROM honey_ledger WHERE owner_id = v_uid AND reason = 'inviter_checkin' AND amount > 0;
  RETURN json_build_object(
    'photo_count', COALESCE(v_photo, 0), 'barcode_count', COALESCE(v_barcode, 0),
    'recipe_count', COALESCE(v_recipe, 0), 'water_days', COALESCE(v_water, 0),
    'exercise_count', COALESCE(v_exercise, 0), 'weight_lost', COALESCE(v_lost, 0),
    'invitees', COALESCE(v_invitees, 0), 'invite_settled', COALESCE(v_settled, 0)
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.grant_honey(p_reason text, p_ref_id text, p_amount integer, p_ttl_days integer DEFAULT 365)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid      text := auth.uid();
  v_today    date := (now() AT TIME ZONE 'Asia/Shanghai')::date;
  v_ref_date date;
  v_expect   integer;
  v_target   numeric;
  v_total    numeric;
  v_n        integer;
  v_streak   integer;
BEGIN
  IF v_uid IS NULL OR v_uid = '' THEN RETURN false; END IF;
  IF p_ref_id IS NULL OR btrim(p_ref_id) = '' THEN RETURN false; END IF;

  IF p_reason = 'newbie' THEN
    IF p_ref_id <> 'newbie' OR p_amount <> 150 THEN RETURN false; END IF;
    PERFORM 1 FROM profiles
      WHERE owner_id = v_uid AND height_cm IS NOT NULL AND current_weight_kg IS NOT NULL;
    IF NOT FOUND THEN RETURN false; END IF;

  ELSIF p_reason IN ('checkin_meal', 'checkin_water', 'checkin_exercise') THEN
    v_expect := CASE p_reason WHEN 'checkin_meal' THEN 5 ELSE 2 END;
    IF p_amount <> v_expect THEN RETURN false; END IF;
    BEGIN
      v_ref_date := p_ref_id::date;
    EXCEPTION WHEN others THEN
      RETURN false;
    END;
    IF v_ref_date > v_today OR v_ref_date < v_today - 1 THEN RETURN false; END IF;
    IF p_reason = 'checkin_meal' THEN
      PERFORM 1 FROM meal_entries WHERE owner_id = v_uid AND log_date = v_ref_date LIMIT 1;
      IF NOT FOUND THEN RETURN false; END IF;
    ELSIF p_reason = 'checkin_water' THEN
      SELECT COALESCE(SUM(amount_ml), 0) INTO v_total
        FROM water_logs WHERE owner_id = v_uid AND log_date = v_ref_date;
      SELECT public.water_target_ml(current_weight_kg) INTO v_target
        FROM profiles WHERE owner_id = v_uid;
      v_target := COALESCE(v_target, public.water_target_ml(NULL));
      IF v_total < v_target THEN RETURN false; END IF;
    ELSE
      PERFORM 1 FROM exercise_logs WHERE owner_id = v_uid AND log_date = v_ref_date LIMIT 1;
      IF NOT FOUND THEN RETURN false; END IF;
    END IF;

  ELSIF p_reason = 'streak_milestone' THEN
    IF p_ref_id !~ '^[0-9]+d-[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN RETURN false; END IF;
    BEGIN
      v_n := split_part(p_ref_id, 'd-', 1)::integer;
      v_ref_date := split_part(p_ref_id, 'd-', 2)::date;
    EXCEPTION WHEN others THEN
      RETURN false;
    END;
    IF v_ref_date <> v_today THEN RETURN false; END IF;
    v_expect := CASE v_n WHEN 3 THEN 15 WHEN 7 THEN 40 WHEN 14 THEN 80
                         WHEN 21 THEN 120 WHEN 30 THEN 200 WHEN 60 THEN 400
                         WHEN 100 THEN 800 ELSE 0 END;
    IF v_expect = 0 OR p_amount <> v_expect THEN RETURN false; END IF;
    SELECT public._lb_compute_streak(
             (SELECT array_agg(DISTINCT log_date::text ORDER BY log_date::text)
                FROM meal_entries WHERE owner_id = v_uid),
             v_today)
      INTO v_streak;
    IF COALESCE(v_streak, 0) <> v_n THEN RETURN false; END IF;

  ELSE
    RETURN false;
  END IF;

  INSERT INTO honey_ledger (owner_id, amount, reason, ref_id, expires_at)
  VALUES (v_uid, p_amount, p_reason, p_ref_id,
          now() + make_interval(days => LEAST(GREATEST(COALESCE(p_ttl_days, 365), 1), 365)))
  ON CONFLICT DO NOTHING;
  RETURN FOUND;
END;
$function$;

CREATE OR REPLACE FUNCTION public.refund_checkin_water_by_date(p_log_date text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_uid text := auth.uid(); v_total integer; v_target numeric; v_granted integer;
BEGIN
  IF v_uid IS NULL OR p_log_date IS NULL THEN RETURN false; END IF;
  SELECT COALESCE(SUM(amount_ml), 0) INTO v_total FROM water_logs WHERE owner_id = v_uid AND log_date = p_log_date;
  SELECT public.water_target_ml(current_weight_kg) INTO v_target FROM profiles WHERE owner_id = v_uid;
  v_target := COALESCE(v_target, public.water_target_ml(NULL));
  IF v_total >= v_target THEN RETURN false; END IF;
  SELECT COALESCE(SUM(amount), 0) INTO v_granted FROM honey_ledger WHERE owner_id = v_uid AND reason = 'checkin_water' AND ref_id = p_log_date;
  IF v_granted <= 0 THEN RETURN false; END IF;
  PERFORM 1 FROM honey_ledger WHERE owner_id = v_uid AND reason = 'refund' AND ref_id = 'water:' || p_log_date;
  IF FOUND THEN RETURN false; END IF;
  INSERT INTO honey_ledger (owner_id, amount, reason, ref_id) VALUES (v_uid, -v_granted, 'refund', 'water:' || p_log_date);
  RETURN true;
END;
$function$;

DO $$
BEGIN
  IF to_regclass('public.schema_migrations') IS NULL THEN
    RAISE NOTICE '0070: schema_migrations 不存在，跳过追踪';
    RETURN;
  END IF;
  INSERT INTO public.schema_migrations (version, name, status, applied_by, note)
  VALUES ('0070', 'water-honey-target', 'applied', 'self',
          '饮水积分达标改为与页面 waterTargetMl 同一公式')
  ON CONFLICT (version, name) DO UPDATE SET
    status = EXCLUDED.status, applied_by = EXCLUDED.applied_by, note = EXCLUDED.note;
END $$;

NOTIFY pgrst, 'reload schema';

COMMIT;
