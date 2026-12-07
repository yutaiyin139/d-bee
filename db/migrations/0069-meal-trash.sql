-- 0069 · 饮食记录 7 天回收站
-- 删一条时从 meal_entries 搬到 meal_trash，首页、报告、打卡、导出都不再看见它。
-- 导出仍只读 meal_entries，所以默认不含已删记录。
-- 注销沿用 delete_own_account，把 meal_trash 加进删除清单。
-- 不新建图片指纹表。

BEGIN;

DO $$
DECLARE
  v_extra integer;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'meal_entries' AND column_name = 'updated_at'
  ) THEN
    RAISE EXCEPTION 'meal_entries.updated_at missing';
  END IF;
  SELECT count(*) INTO v_extra
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'meal_entries'
    AND column_name NOT IN (
      'id','owner_id','log_date','meal_type','food_name','quantity_text','grams',
      'calories','protein_g','carb_g','fat_g','source','image_url','ai_note',
      'health_score','created_at','sodium_mg','fiber_g','added_sugar_g','updated_at'
    );
  IF v_extra > 0 THEN
    RAISE EXCEPTION 'meal_entries has unexpected columns';
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.meal_trash (
  LIKE public.meal_entries INCLUDING DEFAULTS INCLUDING IDENTITY
);
ALTER TABLE public.meal_trash
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz NOT NULL DEFAULT now();

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'meal_trash_pkey') THEN
    ALTER TABLE public.meal_trash ADD CONSTRAINT meal_trash_pkey PRIMARY KEY (id);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS meal_trash_owner_deleted_idx
  ON public.meal_trash (owner_id, deleted_at);

ALTER TABLE public.meal_trash ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meal_trash FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS meal_trash_select_own ON public.meal_trash;
CREATE POLICY meal_trash_select_own ON public.meal_trash
  FOR SELECT USING (owner_id = auth.uid());
DROP POLICY IF EXISTS meal_trash_delete_own ON public.meal_trash;
CREATE POLICY meal_trash_delete_own ON public.meal_trash
  FOR DELETE USING (owner_id = auth.uid());

REVOKE ALL ON public.meal_trash FROM PUBLIC, anon;
GRANT SELECT, DELETE ON public.meal_trash TO authenticated;

CREATE OR REPLACE FUNCTION public.purge_expired_meal_trash()
RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  DELETE FROM public.meal_trash
   WHERE deleted_at < now() - interval '7 days';
END;
$$;

CREATE OR REPLACE FUNCTION public.trash_meal_entry(p_id bigint)
RETURNS public.meal_trash
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid text := auth.uid();
  v_row public.meal_trash;
BEGIN
  IF v_uid IS NULL OR btrim(v_uid) = '' THEN
    RAISE EXCEPTION 'unauthenticated' USING ERRCODE = '42501';
  END IF;
  PERFORM public.purge_expired_meal_trash();
  INSERT INTO public.meal_trash (
    id, owner_id, log_date, meal_type, food_name, quantity_text, grams,
    calories, protein_g, carb_g, fat_g, source, image_url, ai_note,
    health_score, created_at, sodium_mg, fiber_g, added_sugar_g, updated_at, deleted_at
  )
  OVERRIDING SYSTEM VALUE
  SELECT
    m.id, m.owner_id, m.log_date, m.meal_type, m.food_name, m.quantity_text, m.grams,
    m.calories, m.protein_g, m.carb_g, m.fat_g, m.source, m.image_url, m.ai_note,
    m.health_score, m.created_at, m.sodium_mg, m.fiber_g, m.added_sugar_g, m.updated_at, now()
  FROM public.meal_entries m
  WHERE m.id = p_id AND m.owner_id = v_uid
  RETURNING * INTO v_row;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002';
  END IF;
  DELETE FROM public.meal_entries WHERE id = p_id AND owner_id = v_uid;
  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.restore_meal_entry(p_id bigint)
RETURNS public.meal_entries
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid text := auth.uid();
  v_row public.meal_entries;
BEGIN
  IF v_uid IS NULL OR btrim(v_uid) = '' THEN
    RAISE EXCEPTION 'unauthenticated' USING ERRCODE = '42501';
  END IF;
  PERFORM public.purge_expired_meal_trash();
  INSERT INTO public.meal_entries (
    id, owner_id, log_date, meal_type, food_name, quantity_text, grams,
    calories, protein_g, carb_g, fat_g, source, image_url, ai_note,
    health_score, created_at, sodium_mg, fiber_g, added_sugar_g, updated_at
  )
  OVERRIDING SYSTEM VALUE
  SELECT
    t.id, t.owner_id, t.log_date, t.meal_type, t.food_name, t.quantity_text, t.grams,
    t.calories, t.protein_g, t.carb_g, t.fat_g, t.source, t.image_url, t.ai_note,
    t.health_score, t.created_at, t.sodium_mg, t.fiber_g, t.added_sugar_g, t.updated_at
  FROM public.meal_trash t
  WHERE t.id = p_id
    AND t.owner_id = v_uid
    AND t.deleted_at >= now() - interval '7 days'
  RETURNING * INTO v_row;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0002';
  END IF;
  DELETE FROM public.meal_trash WHERE id = p_id AND owner_id = v_uid;
  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_meal_trash()
RETURNS SETOF public.meal_trash
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid text := auth.uid();
BEGIN
  IF v_uid IS NULL OR btrim(v_uid) = '' THEN
    RETURN;
  END IF;
  PERFORM public.purge_expired_meal_trash();
  RETURN QUERY
    SELECT t.*
      FROM public.meal_trash t
     WHERE t.owner_id = v_uid
     ORDER BY t.deleted_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.purge_expired_meal_trash() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.trash_meal_entry(bigint) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.restore_meal_entry(bigint) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_meal_trash() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.trash_meal_entry(bigint) TO authenticated;
GRANT EXECUTE ON FUNCTION public.restore_meal_entry(bigint) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_meal_trash() TO authenticated;

-- 0069 覆盖 0056 的删号函数：只多删 meal_trash。苹果交易行仍匿名化保留。
CREATE OR REPLACE FUNCTION public.delete_own_account(p_confirm text)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $fn$
DECLARE
  v_tables text[] := ARRAY[
    'ai_quota_claims', 'ai_usage', 'badges',
    'entitlements', 'exercise_logs', 'honey_ledger', 'invite_attempts',
    'invite_links', 'meal_entries', 'meal_trash', 'payment_orders', 'profiles',
    'quota_bonus', 'quota_bonus_newbie_retire_log', 'recipes',
    'water_logs', 'weight_logs'
  ];
  v_owner  text;
  v_tbl    text;
  v_n      integer;
  v_total  integer := 0;
  v_anon   integer := 0;
  v_ident  boolean := false;
BEGIN
  v_owner := auth.uid();
  IF v_owner IS NULL OR btrim(v_owner) = '' THEN
    RAISE EXCEPTION 'unauthenticated: 删号需要有效的登录会话'
      USING ERRCODE = '42501';
  END IF;

  IF p_confirm IS DISTINCT FROM 'DELETE_MY_ACCOUNT' THEN
    RAISE EXCEPTION 'invalid_confirmation: 删号确认令牌不正确'
      USING ERRCODE = '22023';
  END IF;

  FOREACH v_tbl IN ARRAY v_tables LOOP
    EXECUTE format('DELETE FROM public.%I WHERE owner_id = $1', v_tbl) USING v_owner;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    v_total := v_total + v_n;
  END LOOP;

  UPDATE public.apple_transactions
     SET owner_id = 'anon:' || md5(v_owner)
   WHERE owner_id = v_owner;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_anon := v_n;

  DELETE FROM public.app_users WHERE owner_id = v_owner;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_ident := v_n > 0;

  RETURN jsonb_build_object(
    'ok', true,
    'deleted_rows', v_total,
    'anonymized_txn_rows', v_anon,
    'identity_removed', v_ident
  );
END;
$fn$;

COMMENT ON FUNCTION public.delete_own_account(text) IS
  '0045 建 / 0056 改 / 0069 加 meal_trash：按 auth.uid() 删业务表 + app_users；'
  'apple_transactions 仍匿名化保留。';

REVOKE ALL ON FUNCTION public.delete_own_account(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_own_account(text) TO authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dbee_web') THEN
    EXECUTE 'GRANT SELECT, DELETE ON public.meal_trash TO dbee_web';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.trash_meal_entry(bigint) TO dbee_web';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.restore_meal_entry(bigint) TO dbee_web';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.list_meal_trash() TO dbee_web';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.delete_own_account(text) TO dbee_web';
  END IF;
  IF to_regclass('public.schema_migrations') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO public.schema_migrations (version, name, status, applied_by, note)
  VALUES ('0069', 'meal-trash', 'applied', 'self',
          '饮食记录移入 7 天回收站；注销同时删除回收站；导出仍只含未删除记录')
  ON CONFLICT (version, name) DO UPDATE SET
    status = EXCLUDED.status, applied_by = EXCLUDED.applied_by, note = EXCLUDED.note;
END $$;

NOTIFY pgrst, 'reload schema';

COMMIT;
