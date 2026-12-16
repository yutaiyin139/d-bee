-- 0075 · 我的食物（2026-12-16）
--
-- 背景：参考「我的食物」九屏结构（hub + 收藏 / 套餐 / 自定义食物 / 上传的包装食品 / 菜肴）。
-- 设计：套餐复用既有 recipes（加 说明 / 封面 / 公开意向 三列，旧数据即套餐，向后兼容）；
--       收藏 / 自定义食物 / 菜肴 / 包装食品 存 my_foods（kind 区分，payload jsonb 按类型存字段）。
-- 不加图片存储桶：照片由前端压缩成 dataURL 后存 payload / cover。
-- 不加新 RPC：RLS 与 recipes 同款 owner-only 策略，客户端经既有 gateway→PostgREST 读写。
-- 注销：同一事务内覆盖 delete_own_account（基线 0069 版），把 my_foods 加入删除清单。
BEGIN;

-- ── 1. recipes（我的套餐）扩 3 列（幂等）────────────────────────────────
ALTER TABLE public.recipes ADD COLUMN IF NOT EXISTS note text NOT NULL DEFAULT '';
ALTER TABLE public.recipes ADD COLUMN IF NOT EXISTS cover text NOT NULL DEFAULT '';
ALTER TABLE public.recipes ADD COLUMN IF NOT EXISTS is_public boolean NOT NULL DEFAULT false;

-- ── 2. 新建 my_foods ──────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.my_foods (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  owner_id   text        NOT NULL DEFAULT auth.uid(),
  kind       text        NOT NULL CHECK (kind IN ('favorite', 'custom', 'packaged', 'dish')),
  name       text        NOT NULL,
  payload    jsonb       NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS my_foods_owner_kind_idx
  ON public.my_foods (owner_id, kind, created_at DESC);

-- ── 3. RLS：owner-only（4 条分命令，与 recipes 一致）────────────────────
ALTER TABLE public.my_foods ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS my_foods_select_own ON public.my_foods;
CREATE POLICY my_foods_select_own ON public.my_foods
  FOR SELECT USING (owner_id = auth.uid());
DROP POLICY IF EXISTS my_foods_insert_own ON public.my_foods;
CREATE POLICY my_foods_insert_own ON public.my_foods
  FOR INSERT WITH CHECK (owner_id = auth.uid());
DROP POLICY IF EXISTS my_foods_update_own ON public.my_foods;
CREATE POLICY my_foods_update_own ON public.my_foods
  FOR UPDATE USING (owner_id = auth.uid()) WITH CHECK (owner_id = auth.uid());
DROP POLICY IF EXISTS my_foods_delete_own ON public.my_foods;
CREATE POLICY my_foods_delete_own ON public.my_foods
  FOR DELETE USING (owner_id = auth.uid());

-- ── 4. 权限：GRANT authenticated；REVOKE anon / PUBLIC ─────────────────
REVOKE ALL ON public.my_foods FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.my_foods TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.my_foods_id_seq TO authenticated;

-- ── 5. 注销：覆盖 delete_own_account（0069 版 + my_foods）────────────────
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
    'invite_links', 'meal_entries', 'meal_trash', 'my_foods', 'payment_orders', 'profiles',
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
  '0045 建 / 0056 改 / 0069 加 meal_trash / 0075 加 my_foods：按 auth.uid() 删业务表 + app_users；'
  'apple_transactions 仍匿名化保留。';

REVOKE ALL ON FUNCTION public.delete_own_account(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_own_account(text) TO authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dbee_web') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.delete_own_account(text) TO dbee_web';
  END IF;
  IF to_regclass('public.schema_migrations') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO public.schema_migrations (version, name, status, applied_by, note)
  VALUES ('0075', 'my-foods', 'applied', 'self',
          '我的食物：recipes 加 note/cover/is_public；my_foods(kind=favorite/custom/packaged/dish)；注销同步删 my_foods')
  ON CONFLICT (version, name) DO UPDATE SET
    status = EXCLUDED.status, applied_by = EXCLUDED.applied_by, note = EXCLUDED.note;
END $$;

NOTIFY pgrst, 'reload schema';

COMMIT;
