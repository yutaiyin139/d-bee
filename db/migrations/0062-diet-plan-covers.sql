-- 0062 · 给 84 份饮食计划补上封面路径
-- 路径由计划 id 决定：/plan-covers/<id>.jpg。文件内容是原型里该计划原来的那张图。
-- 不改食材、不改依据、不改执行记录。
BEGIN;

ALTER TABLE public.diet_plan_templates
  ADD COLUMN IF NOT EXISTS image_url text;

UPDATE public.diet_plan_templates AS t
SET image_url = v.image_url
FROM (VALUES
  ('shape7', '/plan-covers/shape7.jpg'),
  ('muscle-fit', '/plan-covers/muscle-fit.jpg'),
  ('muscle-std', '/plan-covers/muscle-std.jpg'),
  ('muscle-hi', '/plan-covers/muscle-hi.jpg'),
  ('breast', '/plan-covers/breast.jpg'),
  ('ysx7', '/plan-covers/ysx7.jpg'),
  ('qinhao12', '/plan-covers/qinhao12.jpg'),
  ('qinhao15', '/plan-covers/qinhao15.jpg'),
  ('guo15', '/plan-covers/guo15.jpg'),
  ('guo16', '/plan-covers/guo16.jpg'),
  ('yizhibai7', '/plan-covers/yizhibai7.jpg'),
  ('yizhibai3', '/plan-covers/yizhibai3.jpg'),
  ('yizhibai10', '/plan-covers/yizhibai10.jpg'),
  ('zhaolusi7', '/plan-covers/zhaolusi7.jpg'),
  ('liuyifei5', '/plan-covers/liuyifei5.jpg'),
  ('jinchen5', '/plan-covers/jinchen5.jpg'),
  ('douyue7', '/plan-covers/douyue7.jpg'),
  ('douyue-full', '/plan-covers/douyue-full.jpg'),
  ('beiwu10', '/plan-covers/beiwu10.jpg'),
  ('kpop3', '/plan-covers/kpop3.jpg'),
  ('fast52', '/plan-covers/fast52.jpg'),
  ('fast52f', '/plan-covers/fast52f.jpg'),
  ('fast52m', '/plan-covers/fast52m.jpg'),
  ('fast168', '/plan-covers/fast168.jpg'),
  ('fast-intro', '/plan-covers/fast-intro.jpg'),
  ('fast-3meal', '/plan-covers/fast-3meal.jpg'),
  ('omad', '/plan-covers/omad.jpg'),
  ('twomeals', '/plan-covers/twomeals.jpg'),
  ('fast43', '/plan-covers/fast43.jpg'),
  ('fast61', '/plan-covers/fast61.jpg'),
  ('fast-noon5', '/plan-covers/fast-noon5.jpg'),
  ('fast-summer', '/plan-covers/fast-summer.jpg'),
  ('cph13', '/plan-covers/cph13.jpg'),
  ('cph-recover', '/plan-covers/cph-recover.jpg'),
  ('med7', '/plan-covers/med7.jpg'),
  ('keto7', '/plan-covers/keto7.jpg'),
  ('gm7', '/plan-covers/gm7.jpg'),
  ('carb7', '/plan-covers/carb7.jpg'),
  ('carb6', '/plan-covers/carb6.jpg'),
  ('carb14', '/plan-covers/carb14.jpg'),
  ('dash7', '/plan-covers/dash7.jpg'),
  ('nhc7', '/plan-covers/nhc7.jpg'),
  ('muscle30', '/plan-covers/muscle30.jpg'),
  ('office7', '/plan-covers/office7.jpg'),
  ('takeout14', '/plan-covers/takeout14.jpg'),
  ('canteen7', '/plan-covers/canteen7.jpg'),
  ('student7', '/plan-covers/student7.jpg'),
  ('shaxian5', '/plan-covers/shaxian5.jpg'),
  ('mcd5', '/plan-covers/mcd5.jpg'),
  ('mcd7', '/plan-covers/mcd7.jpg'),
  ('domino3', '/plan-covers/domino3.jpg'),
  ('hema5', '/plan-covers/hema5.jpg'),
  ('lunchbox7', '/plan-covers/lunchbox7.jpg'),
  ('steam5', '/plan-covers/steam5.jpg'),
  ('liquid3', '/plan-covers/liquid3.jpg'),
  ('liquid3b', '/plan-covers/liquid3b.jpg'),
  ('reset3', '/plan-covers/reset3.jpg'),
  ('fix3', '/plan-covers/fix3.jpg'),
  ('potassium3', '/plan-covers/potassium3.jpg'),
  ('pomelo3', '/plan-covers/pomelo3.jpg'),
  ('emergency7', '/plan-covers/emergency7.jpg'),
  ('cucumberegg7', '/plan-covers/cucumberegg7.jpg'),
  ('postholiday7', '/plan-covers/postholiday7.jpg'),
  ('period7', '/plan-covers/period7.jpg'),
  ('period-pain7', '/plan-covers/period-pain7.jpg'),
  ('hair7', '/plan-covers/hair7.jpg'),
  ('sleep7', '/plan-covers/sleep7.jpg'),
  ('appetite7', '/plan-covers/appetite7.jpg'),
  ('skin7', '/plan-covers/skin7.jpg'),
  ('damp7', '/plan-covers/damp7.jpg'),
  ('sanfu10', '/plan-covers/sanfu10.jpg'),
  ('zhongfu10', '/plan-covers/zhongfu10.jpg'),
  ('wuxing5', '/plan-covers/wuxing5.jpg'),
  ('moist1', '/plan-covers/moist1.jpg'),
  ('diabetic5', '/plan-covers/diabetic5.jpg'),
  ('diabetic7', '/plan-covers/diabetic7.jpg'),
  ('apple7', '/plan-covers/apple7.jpg'),
  ('pear7', '/plan-covers/pear7.jpg'),
  ('fruit7', '/plan-covers/fruit7.jpg'),
  ('day28', '/plan-covers/day28.jpg'),
  ('fertility5', '/plan-covers/fertility5.jpg'),
  ('breakfast7', '/plan-covers/breakfast7.jpg'),
  ('fat-std', '/plan-covers/fat-std.jpg'),
  ('fat-light', '/plan-covers/fat-light.jpg')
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
