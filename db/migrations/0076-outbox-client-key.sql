-- 0076 · 待上传记录的客户端编号
-- 同一条编号再传一次时，数据库已有就当成成功，不插第二行。
-- 空编号的旧记录不受影响。体重仍按「账号 + 日期」唯一，不另加编号。
-- 不改回收站函数：删除时按原有列搬走，编号留在原表即可。

BEGIN;

ALTER TABLE public.meal_entries ADD COLUMN IF NOT EXISTS client_key text;
ALTER TABLE public.water_logs ADD COLUMN IF NOT EXISTS client_key text;
ALTER TABLE public.exercise_logs ADD COLUMN IF NOT EXISTS client_key text;

CREATE UNIQUE INDEX IF NOT EXISTS meal_entries_owner_client_key_uidx
  ON public.meal_entries (owner_id, client_key)
  WHERE client_key IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS water_logs_owner_client_key_uidx
  ON public.water_logs (owner_id, client_key)
  WHERE client_key IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS exercise_logs_owner_client_key_uidx
  ON public.exercise_logs (owner_id, client_key)
  WHERE client_key IS NOT NULL;

DO $$
BEGIN
  IF to_regclass('public.schema_migrations') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO public.schema_migrations (version, name, status, applied_by, note)
  VALUES ('0076', 'outbox-client-key', 'applied', 'self',
          '待上传：meal_entries / water_logs / exercise_logs 加 client_key，同一账号同一编号只记一行')
  ON CONFLICT (version, name) DO UPDATE SET
    status = EXCLUDED.status, applied_by = EXCLUDED.applied_by, note = EXCLUDED.note;
END $$;

NOTIFY pgrst, 'reload schema';

COMMIT;
