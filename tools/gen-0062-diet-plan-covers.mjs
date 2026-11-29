/**
 * 用已核对的封面对照表生成 0062。只写 image_url，不改食材和依据。
 */
import { readFileSync, writeFileSync } from 'node:fs'

const sources = JSON.parse(readFileSync(new URL('./diet-plan-cover-sources.json', import.meta.url), 'utf8'))
if (sources.length !== 84) throw new Error(`对照不是 84 条：${sources.length}`)
const ids = new Set(sources.map((item) => item.id))
const urls = new Set(sources.map((item) => item.source))
if (ids.size !== 84 || urls.size !== 84) throw new Error('封面和计划不是一一对应')

const bad = []
for (const item of sources) {
  if (item.file !== `/plan-covers/${item.id}.jpg`) bad.push(`${item.id} ${item.file}`)
  const buf = readFileSync(new URL(`../public${item.file}`, import.meta.url))
  if (buf[0] !== 0xff || buf[1] !== 0xd8 || buf.length < 8000) bad.push(`${item.id} 不是可用图片`)
}
if (bad.length) throw new Error(bad.join('\n'))

const values = sources.map((item) => `  ('${item.id}', '${item.file}')`).join(',\n')
const sql = `-- 0062 · 给 84 份饮食计划补上封面路径
-- 路径由计划 id 决定：/plan-covers/<id>.jpg。文件内容是原型里该计划原来的那张图。
-- 不改食材、不改依据、不改执行记录。
BEGIN;

ALTER TABLE public.diet_plan_templates
  ADD COLUMN IF NOT EXISTS image_url text;

UPDATE public.diet_plan_templates AS t
SET image_url = v.image_url
FROM (VALUES
${values}
) AS v(id, image_url)
WHERE t.id = v.id;

DO $$
DECLARE plan_n int; cover_n int; distinct_n int; evidence_n int;
BEGIN
  SELECT count(*) INTO plan_n FROM public.diet_plan_templates;
  SELECT count(*) INTO cover_n FROM public.diet_plan_templates WHERE image_url = '/plan-covers/' || id || '.jpg';
  SELECT count(DISTINCT image_url) INTO distinct_n FROM public.diet_plan_templates;
  SELECT count(*) INTO evidence_n FROM public.diet_plan_templates WHERE length(btrim(evidence)) > 0;
  IF plan_n <> 84 OR cover_n <> 84 OR distinct_n <> 84 OR evidence_n <> 84 THEN
    RAISE EXCEPTION 'covers % distinct % evidence % plans %', cover_n, distinct_n, evidence_n, plan_n;
  END IF;
END $$;

ALTER TABLE public.diet_plan_templates
  ALTER COLUMN image_url SET NOT NULL;

COMMENT ON COLUMN public.diet_plan_templates.image_url IS '封面路径，文件名等于计划 id，对应原型里这一份计划原来的封面。';

DO $$
BEGIN
  IF to_regclass('public.schema_migrations') IS NULL THEN
    RAISE NOTICE '0062: schema_migrations 不存在，跳过追踪';
    RETURN;
  END IF;
  INSERT INTO public.schema_migrations (version, name, status, applied_by, note)
  VALUES ('0062', 'diet-plan-covers', 'applied', 'self',
          '84 份计划封面与 id 一一对应，依据原文不改')
  ON CONFLICT (version, name) DO UPDATE SET
    status = EXCLUDED.status, applied_by = EXCLUDED.applied_by, note = EXCLUDED.note;
END $$;

NOTIFY pgrst, 'reload schema';

COMMIT;
`
writeFileSync(new URL('../db/migrations/0062-diet-plan-covers.sql', import.meta.url), sql)
console.log(`0062 ok, ${sources.length} covers`)
