-- 0068 · 改正已保存的一餐（只信 auth.uid()，字段白名单）
-- 客户端在函数尚未上库时会退回同样的白名单直写，两边字段一致。
BEGIN;

CREATE OR REPLACE FUNCTION public.update_meal_entry(
  p_id bigint,
  p_food_name text,
  p_meal_type text,
  p_grams numeric,
  p_calories numeric,
  p_protein_g numeric,
  p_carb_g numeric,
  p_fat_g numeric,
  p_sodium_mg numeric,
  p_fiber_g numeric,
  p_added_sugar_g numeric
)
RETURNS public.meal_entries
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid text := auth.uid();
  v_row public.meal_entries;
BEGIN
  IF v_uid IS NULL OR v_uid = '' THEN
    RAISE EXCEPTION 'unauthorized' USING ERRCODE = '28000';
  END IF;
  IF p_food_name IS NULL OR char_length(btrim(p_food_name)) < 1 OR char_length(btrim(p_food_name)) > 60 THEN
    RAISE EXCEPTION 'invalid food name';
  END IF;
  IF p_meal_type NOT IN ('breakfast', 'lunch', 'dinner', 'snack') THEN
    RAISE EXCEPTION 'invalid meal type';
  END IF;
  IF p_grams IS NULL OR p_grams < 1 OR p_grams > 2000 OR p_grams <> trunc(p_grams) THEN
    RAISE EXCEPTION 'invalid grams';
  END IF;
  IF p_calories IS NULL OR p_calories < 0 OR p_calories > 10000 THEN
    RAISE EXCEPTION 'invalid calories';
  END IF;
  IF p_protein_g IS NULL OR p_protein_g < 0 OR p_protein_g > 1000
     OR p_carb_g IS NULL OR p_carb_g < 0 OR p_carb_g > 1000
     OR p_fat_g IS NULL OR p_fat_g < 0 OR p_fat_g > 1000 THEN
    RAISE EXCEPTION 'invalid macros';
  END IF;

  UPDATE public.meal_entries
     SET food_name = btrim(p_food_name),
         meal_type = p_meal_type,
         grams = p_grams,
         quantity_text = trunc(p_grams)::text || ' 克',
         calories = round(p_calories),
         protein_g = round(p_protein_g, 2),
         carb_g = round(p_carb_g, 2),
         fat_g = round(p_fat_g, 2),
         sodium_mg = CASE WHEN p_sodium_mg IS NULL THEN NULL ELSE round(p_sodium_mg) END,
         fiber_g = CASE WHEN p_fiber_g IS NULL THEN NULL ELSE round(p_fiber_g, 2) END,
         added_sugar_g = CASE WHEN p_added_sugar_g IS NULL THEN NULL ELSE round(p_added_sugar_g, 2) END,
         updated_at = now()
   WHERE id = p_id AND owner_id = v_uid
   RETURNING * INTO v_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'not found';
  END IF;
  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.update_meal_entry(bigint, text, text, numeric, numeric, numeric, numeric, numeric, numeric, numeric, numeric)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_meal_entry(bigint, text, text, numeric, numeric, numeric, numeric, numeric, numeric, numeric, numeric)
  TO authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dbee_web') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.update_meal_entry(bigint, text, text, numeric, numeric, numeric, numeric, numeric, numeric, numeric, numeric) TO dbee_web';
  END IF;
  IF to_regclass('public.schema_migrations') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO public.schema_migrations (version, name, status, applied_by, note)
  VALUES ('0068', 'update-meal-entry', 'applied', 'self',
          '改正饮食记录只信 auth.uid()，白名单字段，服务端写 updated_at')
  ON CONFLICT (version, name) DO UPDATE SET
    status = EXCLUDED.status, applied_by = EXCLUDED.applied_by, note = EXCLUDED.note;
END $$;

NOTIFY pgrst, 'reload schema';

COMMIT;
