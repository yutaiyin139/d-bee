-- 0072 · 饮食计划暂停 / 恢复三态（active / paused / ended）
-- paused 记录暂停当天的 0-based 天序号，恢复时平移 started_on，使进度无缝接续。
-- 唯一索引 diet_plan_runs_one_active 仍只约束 active，天然允许「一个 active + 多个 paused」。
BEGIN;

-- 1) status 枚举增加 paused（先删旧 CHECK 再重建）
ALTER TABLE public.diet_plan_runs
  DROP CONSTRAINT diet_plan_runs_status_check;

ALTER TABLE public.diet_plan_runs
  ADD CONSTRAINT diet_plan_runs_status_check
  CHECK (status IN ('active', 'paused', 'ended'));

-- 2) 暂停当天记录的第几天（0-based；仅在 paused 时有意义）
ALTER TABLE public.diet_plan_runs
  ADD COLUMN IF NOT EXISTS paused_day_index integer;

COMMENT ON COLUMN public.diet_plan_runs.paused_day_index IS
  '暂停当天的 0-based 天序号；恢复时 started_on = today - paused_day_index，保证进度不跳天。';

COMMENT ON TABLE public.diet_plan_runs IS
  '用户正在执行、已暂停或已结束的饮食计划。snapshot 冻结开始时的食谱；结束/暂停只改 status。';

DO $$
BEGIN
  IF to_regclass('public.schema_migrations') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO public.schema_migrations (version, name, status, applied_by, note)
  VALUES ('0072', 'diet-plan-pause', 'applied', 'self',
          '饮食计划增加 paused 三态：加 paused_day_index 列，status CHECK 增加 paused')
  ON CONFLICT (version, name) DO UPDATE SET
    status = EXCLUDED.status, applied_by = EXCLUDED.applied_by, note = EXCLUDED.note;
END $$;

NOTIFY pgrst, 'reload schema';

COMMIT;
