/**
 * 用共享目录生成 0061 迁移。食材和 84 份计划原样入库，不改标题和依据。
 */
import { readFileSync, writeFileSync } from 'node:fs'

const src = readFileSync(new URL('../packages/shared/src/dietPlanCatalog.ts', import.meta.url), 'utf8')
  .replace(/^\/\*[\s\S]*?\*\/\s*/, '')
  .replace(/export const /g, 'const ')
  .replace(/ as const/g, '')
const { DIET_FOODS, DIET_PLAN_TEMPLATES } = new Function(`${src}\nreturn { DIET_FOODS, DIET_PLAN_TEMPLATES }`)()
const featured = new Set(['shape7', 'muscle-fit', 'muscle-std', 'breast'])

function q(value) {
  return `'${String(value).replace(/'/g, "''")}'`
}
function qjson(value) {
  return `${q(JSON.stringify(value))}::jsonb`
}

const foodRows = DIET_FOODS.map((food) => `(${[
  q(food.id), q(food.name), food.kcal, food.protein, food.carbs, food.fat, q(food.serve), qjson(food.units),
].join(', ')})`).join(',\n')

const planRows = DIET_PLAN_TEMPLATES.map((plan, index) => `(${[
  q(plan.id), q(plan.title), q(plan.desc), plan.days, plan.daily, q(plan.expected), q(plan.tag), q(plan.cat),
  q(plan.evidence), qjson(plan.marks || []), qjson(plan.meals), featured.has(plan.id) ? 'true' : 'false', index,
].join(', ')})`).join(',\n')

const sql = `-- ═══════════════════════════════════════════════════════════════════════
-- 0061 · 饮食计划目录（84 份）+ 食物库 + 用户正在执行的一份
-- 产品版本 0.8.0。正式上线版本定为 1.0.0，本迁移不代表已正式上线。
--
-- 三张表，职责分开：
--   diet_foods            食物库。热量、蛋白、碳水、脂肪都是参考份量上的数。
--   diet_plan_templates   84 份模板。stated_daily_kcal 是模板标注，不等于食材合计。
--                         meals / marks 原样保存。客户端用食物库把食材逐项相加。
--   diet_plan_runs        每个账号最多一份进行中的计划。snapshot 是开始时冻结的
--                         食谱（含之后的替换和删除）。改模板不会改写已开始的 snapshot。
--
-- 权限：目录和食物库只给登录用户读。写入只发生在本迁移。
--       执行记录只有本人能读和改，owner_id 由 auth.uid() 填，客户端不传。
--       结束计划是把 status 改成 ended，不删除行。
-- 幂等：表 IF NOT EXISTS；目录按 id 覆盖更新；不碰已有的执行记录。
-- ═══════════════════════════════════════════════════════════════════════
BEGIN;

CREATE TABLE IF NOT EXISTS public.diet_foods (
  id       text PRIMARY KEY,
  name     text NOT NULL,
  kcal     numeric NOT NULL,
  protein  numeric NOT NULL,
  carbs    numeric NOT NULL,
  fat      numeric NOT NULL,
  serve    text NOT NULL,
  units    jsonb NOT NULL
);

CREATE TABLE IF NOT EXISTS public.diet_plan_templates (
  id                text PRIMARY KEY,
  title             text NOT NULL,
  description       text NOT NULL,
  days              integer NOT NULL CHECK (days >= 1),
  stated_daily_kcal integer NOT NULL,
  expected_label    text NOT NULL DEFAULT '',
  tag               text NOT NULL,
  category          text NOT NULL,
  evidence          text NOT NULL,
  marks             jsonb NOT NULL DEFAULT '[]'::jsonb,
  meals             jsonb NOT NULL,
  featured          boolean NOT NULL DEFAULT false,
  sort_order        integer NOT NULL
);

CREATE TABLE IF NOT EXISTS public.diet_plan_runs (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  owner_id    text NOT NULL DEFAULT auth.uid(),
  template_id text,
  started_on  date NOT NULL,
  status      text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'ended')),
  snapshot    jsonb NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS diet_plan_runs_one_active
  ON public.diet_plan_runs (owner_id) WHERE status = 'active';

COMMENT ON TABLE public.diet_foods IS '饮食计划食物库。kcal 是 serve 这一份的热量，餐次里的 qty 再乘上去。';
COMMENT ON TABLE public.diet_plan_templates IS '84 份饮食计划模板。stated_daily_kcal 是模板标注，食材合计由客户端按 diet_foods 计算。';
COMMENT ON COLUMN public.diet_plan_templates.stated_daily_kcal IS '模板原文标注的每日热量，允许和食材合计不一致。';
COMMENT ON TABLE public.diet_plan_runs IS '用户正在执行或已结束的饮食计划。snapshot 冻结开始时的食谱，结束只改 status。';

INSERT INTO public.diet_foods (id, name, kcal, protein, carbs, fat, serve, units) VALUES
${foodRows}
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name, kcal = EXCLUDED.kcal, protein = EXCLUDED.protein,
  carbs = EXCLUDED.carbs, fat = EXCLUDED.fat, serve = EXCLUDED.serve, units = EXCLUDED.units;

INSERT INTO public.diet_plan_templates (
  id, title, description, days, stated_daily_kcal, expected_label, tag, category,
  evidence, marks, meals, featured, sort_order
) VALUES
${planRows}
ON CONFLICT (id) DO UPDATE SET
  title = EXCLUDED.title, description = EXCLUDED.description, days = EXCLUDED.days,
  stated_daily_kcal = EXCLUDED.stated_daily_kcal, expected_label = EXCLUDED.expected_label,
  tag = EXCLUDED.tag, category = EXCLUDED.category, evidence = EXCLUDED.evidence,
  marks = EXCLUDED.marks, meals = EXCLUDED.meals, featured = EXCLUDED.featured,
  sort_order = EXCLUDED.sort_order;

DO $$
DECLARE food_n int; plan_n int; evidence_n int;
BEGIN
  SELECT count(*) INTO food_n FROM public.diet_foods;
  SELECT count(*) INTO plan_n FROM public.diet_plan_templates;
  SELECT count(*) INTO evidence_n FROM public.diet_plan_templates WHERE length(btrim(evidence)) > 0;
  IF food_n <> ${DIET_FOODS.length} THEN
    RAISE EXCEPTION 'diet_foods count % , expected ${DIET_FOODS.length}', food_n;
  END IF;
  IF plan_n <> 84 OR evidence_n <> 84 THEN
    RAISE EXCEPTION 'diet_plan_templates count % evidence %', plan_n, evidence_n;
  END IF;
END $$;

ALTER TABLE public.diet_foods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.diet_plan_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.diet_plan_runs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS diet_foods_read ON public.diet_foods;
CREATE POLICY diet_foods_read ON public.diet_foods FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS diet_plan_templates_read ON public.diet_plan_templates;
CREATE POLICY diet_plan_templates_read ON public.diet_plan_templates FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS diet_plan_runs_select_own ON public.diet_plan_runs;
CREATE POLICY diet_plan_runs_select_own ON public.diet_plan_runs FOR SELECT TO authenticated USING (owner_id = auth.uid());
DROP POLICY IF EXISTS diet_plan_runs_insert_own ON public.diet_plan_runs;
CREATE POLICY diet_plan_runs_insert_own ON public.diet_plan_runs FOR INSERT TO authenticated WITH CHECK (owner_id = auth.uid());
DROP POLICY IF EXISTS diet_plan_runs_update_own ON public.diet_plan_runs;
CREATE POLICY diet_plan_runs_update_own ON public.diet_plan_runs FOR UPDATE TO authenticated USING (owner_id = auth.uid()) WITH CHECK (owner_id = auth.uid());

REVOKE ALL ON public.diet_foods, public.diet_plan_templates, public.diet_plan_runs FROM PUBLIC, anon;
GRANT SELECT ON public.diet_foods, public.diet_plan_templates TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.diet_plan_runs TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.diet_plan_runs_id_seq TO authenticated;

DO $$
BEGIN
  IF to_regclass('public.schema_migrations') IS NULL THEN
    RAISE NOTICE '0061: schema_migrations 不存在，跳过追踪';
    RETURN;
  END IF;
  INSERT INTO public.schema_migrations (version, name, status, applied_by, note)
  VALUES ('0061', 'diet-plans', 'applied', 'self',
          '84 份饮食计划模板 + 食物库 + 每人一份执行记录。产品版本 0.8.0')
  ON CONFLICT (version, name) DO UPDATE SET
    status = EXCLUDED.status, applied_by = EXCLUDED.applied_by, note = EXCLUDED.note;
END $$;

NOTIFY pgrst, 'reload schema';

COMMIT;
`

writeFileSync(new URL('../db/migrations/0061-diet-plans.sql', import.meta.url), sql)
console.log(`foods ${DIET_FOODS.length} plans ${DIET_PLAN_TEMPLATES.length} bytes ${Buffer.byteLength(sql)}`)
