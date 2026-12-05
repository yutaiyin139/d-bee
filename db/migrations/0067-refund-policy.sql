-- 0067 · 按公示规则退款
--   7 天内全额；之后月卡按天、年卡按整月折算；终身满 7 天不退。
--   部分退款只收回未使用时长，并记下已退金额，避免对账再整笔收回。
--   蜜糖兑换的会员撤销时退回蜜糖，蜜糖不能提现。
-- 不改 0066 已上线的整笔收回函数。
BEGIN;

ALTER TABLE public.payment_orders
  ADD COLUMN IF NOT EXISTS user_refund_cents integer;

COMMENT ON COLUMN public.payment_orders.user_refund_cents IS
  '用户自助退款已退金额（分）。有值表示这笔订单已结清，不能再退。全额退时状态同时改为 refunded。';

-- 最近一笔还能退的已支付订单。已结清、交易已撤销的不再出现。
CREATE OR REPLACE FUNCTION public.latest_refundable_order(p_owner text)
RETURNS json
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v json;
BEGIN
  IF p_owner IS NULL OR btrim(p_owner) = '' THEN
    RETURN NULL;
  END IF;

  SELECT json_build_object(
    'order_no', o.order_no,
    'provider', o.provider,
    'product_id', o.product_id,
    'plan', o.plan,
    'months', COALESCE(o.months, pp.months),
    'amount_cents', o.amount_cents,
    'paid_at', COALESCE(x.paid_at, a.paid_at, o.created_at),
    'ent_plan', e.plan,
    'ent_until', e.pro_until,
    'ent_source', e.source,
    'channel', CASE
      WHEN o.provider = 'apple' THEN 'apple'
      WHEN o.provider = 'wechat_xpay' THEN COALESCE(x.channel, 'wechat')
      ELSE o.provider
    END
  ) INTO v
  FROM payment_orders o
  LEFT JOIN xpay_transactions x ON x.out_trade_no = o.order_no
  LEFT JOIN app_payment_transactions a ON a.out_trade_no = o.order_no
  LEFT JOIN payment_products pp ON pp.product_id = o.product_id
  LEFT JOIN entitlements e ON e.owner_id = o.owner_id
  WHERE o.owner_id = p_owner
    AND o.status = 'paid'
    AND o.user_refund_cents IS NULL
    AND COALESCE(x.revoked, false) = false
    AND COALESCE(a.revoked, false) = false
    AND o.provider IN ('wechat_xpay', 'wechat', 'alipay', 'apple')
  ORDER BY o.created_at DESC
  LIMIT 1;

  RETURN v;
END;
$fn$;

-- 平台已接受退款后结清这笔订单。
-- p_full 走原来的整笔收回；否则只扣掉未使用的时长，并把交易标成已撤销，
-- 这样之后的退款对账再看到「已退款」也不会把整段会员再扣一次。
CREATE OR REPLACE FUNCTION public.finish_user_refund(
  p_order_no text,
  p_refund_cents integer,
  p_full boolean,
  p_grant_months integer,
  p_keep_months integer,
  p_keep_days integer
)
RETURNS json
LANGUAGE plpgsql
VOLATILE SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_x        xpay_transactions%ROWTYPE;
  v_a        app_payment_transactions%ROWTYPE;
  v_kind     text;
  v_owner    text;
  v_source   text;
  v_revoked  boolean;
  v_grant    integer;
  v_keep_m   integer;
  v_keep_d   integer;
  v_until    timestamptz;
  v_new      timestamptz;
  v_plan     text;
BEGIN
  IF p_order_no IS NULL OR btrim(p_order_no) = '' THEN
    RETURN json_build_object('ok', false, 'error', 'missing_order');
  END IF;
  IF p_refund_cents IS NULL OR p_refund_cents <= 0 THEN
    RETURN json_build_object('ok', false, 'error', 'bad_amount');
  END IF;

  SELECT * INTO v_x FROM xpay_transactions WHERE out_trade_no = p_order_no;
  IF FOUND THEN
    v_kind := 'xpay';
    v_owner := v_x.owner_id;
    v_source := v_x.channel;
    v_revoked := v_x.revoked;
  ELSE
    SELECT * INTO v_a FROM app_payment_transactions WHERE out_trade_no = p_order_no;
    IF FOUND THEN
      v_kind := 'app';
      v_owner := v_a.owner_id;
      v_source := v_a.provider;
      v_revoked := v_a.revoked;
    END IF;
  END IF;

  IF v_kind IS NULL THEN
    UPDATE payment_orders
       SET user_refund_cents = p_refund_cents, updated_at = now()
     WHERE order_no = p_order_no AND status = 'paid' AND user_refund_cents IS NULL;
    RETURN json_build_object('ok', true, 'error', 'txn_not_found');
  END IF;

  IF v_revoked THEN
    UPDATE payment_orders
       SET user_refund_cents = COALESCE(user_refund_cents, p_refund_cents), updated_at = now()
     WHERE order_no = p_order_no;
    RETURN json_build_object('ok', true, 'duplicate', true, 'owner_id', v_owner);
  END IF;

  IF p_full THEN
    IF v_kind = 'xpay' THEN
      PERFORM public.revoke_xpay_purchase(p_order_no, NULL, 'refund');
    ELSE
      PERFORM public.revoke_app_payment(p_order_no, NULL, 'refund');
    END IF;
    UPDATE payment_orders
       SET user_refund_cents = COALESCE(user_refund_cents, p_refund_cents), updated_at = now()
     WHERE order_no = p_order_no;
    RETURN json_build_object('ok', true, 'full', true, 'owner_id', v_owner);
  END IF;

  v_grant := LEAST(GREATEST(COALESCE(p_grant_months, 1), 1), 36);
  v_keep_m := LEAST(GREATEST(COALESCE(p_keep_months, 0), 0), v_grant);
  v_keep_d := LEAST(GREATEST(COALESCE(p_keep_days, 0), 0), 31);

  IF v_kind = 'xpay' THEN
    UPDATE xpay_transactions
       SET revoked = true, revoked_reason = 'user_partial', revoked_at = now()
     WHERE id = v_x.id AND revoked = false;
  ELSE
    UPDATE app_payment_transactions
       SET revoked = true, revoked_reason = 'user_partial', revoked_at = now()
     WHERE id = v_a.id AND revoked = false;
  END IF;

  SELECT pro_until INTO v_until
    FROM entitlements
   WHERE owner_id = v_owner AND plan = 'pro' AND source = v_source;

  IF FOUND AND v_until IS NOT NULL THEN
    v_new := v_until
      - make_interval(months => v_grant)
      + make_interval(months => v_keep_m, days => v_keep_d);
    IF v_new > v_until THEN
      v_new := v_until;
    END IF;
    IF v_new > now() THEN
      UPDATE entitlements
         SET pro_until = v_new, updated_at = now()
       WHERE owner_id = v_owner AND plan = 'pro' AND source = v_source;
    ELSE
      UPDATE entitlements
         SET plan = 'free', pro_until = NULL, source = NULL, updated_at = now()
       WHERE owner_id = v_owner AND plan = 'pro' AND source = v_source;
    END IF;
  END IF;

  UPDATE payment_orders
     SET user_refund_cents = p_refund_cents, updated_at = now()
   WHERE order_no = p_order_no AND user_refund_cents IS NULL;

  SELECT plan INTO v_plan FROM entitlements WHERE owner_id = v_owner;
  RETURN json_build_object(
    'ok', true,
    'full', false,
    'owner_id', v_owner,
    'plan_now', COALESCE(v_plan, 'free')
  );
END;
$fn$;

-- 预览：当前会员来自蜜糖，且还有一笔未撤销的会员兑换。
CREATE OR REPLACE FUNCTION public.honey_pro_refund_offer(p_owner text)
RETURNS json
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_id     bigint;
  v_amount integer;
  v_days   integer;
  v_plan   text;
  v_source text;
BEGIN
  IF p_owner IS NULL OR btrim(p_owner) = '' THEN
    RETURN NULL;
  END IF;

  SELECT plan, source INTO v_plan, v_source
    FROM entitlements WHERE owner_id = p_owner;
  IF v_plan IS DISTINCT FROM 'pro' THEN
    RETURN NULL;
  END IF;
  IF v_source IS NOT NULL AND v_source IS DISTINCT FROM 'honey' THEN
    RETURN NULL;
  END IF;

  SELECT h.id, h.amount INTO v_id, v_amount
    FROM honey_ledger h
   WHERE h.owner_id = p_owner
     AND h.reason = 'redeem'
     AND h.amount IN (-100, -2600)
     AND h.ref_id IS NULL
     AND NOT EXISTS (
       SELECT 1 FROM honey_ledger u
        WHERE u.owner_id = p_owner
          AND u.reason = 'redeem_undo'
          AND u.ref_id = 'pro-' || h.id::text
     )
   ORDER BY h.created_at DESC, h.id DESC
   LIMIT 1;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  v_days := CASE WHEN v_amount = -100 THEN 1 ELSE 30 END;
  RETURN json_build_object('points', -v_amount, 'days', v_days);
END;
$fn$;

-- 撤销最近一笔蜜糖会员兑换：退回蜜糖（一年内有效，不能提现），并收回对应天数。
CREATE OR REPLACE FUNCTION public.undo_honey_pro(p_owner text)
RETURNS json
LANGUAGE plpgsql
VOLATILE SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_id     bigint;
  v_amount integer;
  v_days   integer;
  v_points integer;
  v_plan   text;
  v_source text;
  v_until  timestamptz;
  v_new    timestamptz;
BEGIN
  IF p_owner IS NULL OR btrim(p_owner) = '' THEN
    RETURN json_build_object('ok', false, 'error', 'missing_owner');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('dbee:undo_honey:' || p_owner, 0));

  SELECT plan, source, pro_until INTO v_plan, v_source, v_until
    FROM entitlements WHERE owner_id = p_owner;
  IF v_plan IS DISTINCT FROM 'pro' THEN
    RETURN json_build_object('ok', false, 'error', 'not_honey');
  END IF;
  IF v_source IS NOT NULL AND v_source IS DISTINCT FROM 'honey' THEN
    RETURN json_build_object('ok', false, 'error', 'not_honey');
  END IF;

  SELECT h.id, h.amount INTO v_id, v_amount
    FROM honey_ledger h
   WHERE h.owner_id = p_owner
     AND h.reason = 'redeem'
     AND h.amount IN (-100, -2600)
     AND h.ref_id IS NULL
     AND NOT EXISTS (
       SELECT 1 FROM honey_ledger u
        WHERE u.owner_id = p_owner
          AND u.reason = 'redeem_undo'
          AND u.ref_id = 'pro-' || h.id::text
     )
   ORDER BY h.created_at DESC, h.id DESC
   LIMIT 1;
  IF NOT FOUND THEN
    RETURN json_build_object('ok', false, 'error', 'nothing');
  END IF;

  v_days := CASE WHEN v_amount = -100 THEN 1 ELSE 30 END;
  v_points := -v_amount;

  INSERT INTO honey_ledger (owner_id, amount, reason, ref_id, expires_at)
  VALUES (p_owner, v_points, 'redeem_undo', 'pro-' || v_id::text, now() + interval '365 days');

  v_new := COALESCE(v_until, now()) - make_interval(days => v_days);
  IF v_new > now() THEN
    UPDATE entitlements
       SET pro_until = v_new, updated_at = now()
     WHERE owner_id = p_owner AND plan = 'pro'
       AND (source IS NULL OR source = 'honey');
  ELSE
    UPDATE entitlements
       SET plan = 'free', pro_until = NULL, source = NULL, updated_at = now()
     WHERE owner_id = p_owner AND plan = 'pro'
       AND (source IS NULL OR source = 'honey');
  END IF;

  RETURN json_build_object('ok', true, 'points', v_points, 'days', v_days);
END;
$fn$;

REVOKE ALL ON FUNCTION public.latest_refundable_order(text) FROM PUBLIC, anon, authenticated, dbee_app;
REVOKE ALL ON FUNCTION public.finish_user_refund(text, integer, boolean, integer, integer, integer)
  FROM PUBLIC, anon, authenticated, dbee_app;
REVOKE ALL ON FUNCTION public.honey_pro_refund_offer(text) FROM PUBLIC, anon, authenticated, dbee_app;
REVOKE ALL ON FUNCTION public.undo_honey_pro(text) FROM PUBLIC, anon, authenticated, dbee_app;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dbee_web') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.latest_refundable_order(text) FROM dbee_web';
    EXECUTE 'REVOKE ALL ON FUNCTION public.finish_user_refund(text, integer, boolean, integer, integer, integer) FROM dbee_web';
    EXECUTE 'REVOKE ALL ON FUNCTION public.honey_pro_refund_offer(text) FROM dbee_web';
    EXECUTE 'REVOKE ALL ON FUNCTION public.undo_honey_pro(text) FROM dbee_web';
  END IF;
END $$;
GRANT EXECUTE ON FUNCTION public.latest_refundable_order(text) TO dbee_app;
GRANT EXECUTE ON FUNCTION public.finish_user_refund(text, integer, boolean, integer, integer, integer) TO dbee_app;
GRANT EXECUTE ON FUNCTION public.honey_pro_refund_offer(text) TO dbee_app;
GRANT EXECUTE ON FUNCTION public.undo_honey_pro(text) TO dbee_app;

DO $$
BEGIN
  IF to_regclass('public.schema_migrations') IS NULL THEN
    RAISE NOTICE '0067: schema_migrations 不存在，跳过追踪';
    RETURN;
  END IF;
  INSERT INTO public.schema_migrations (version, name, status, applied_by, note)
  VALUES ('0067', 'refund-policy', 'applied', 'self',
          '7 天全额、之后按未使用时长退；部分退款标记已结清；蜜糖兑换可退回蜜糖')
  ON CONFLICT (version, name) DO UPDATE SET
    status = EXCLUDED.status, applied_by = EXCLUDED.applied_by, note = EXCLUDED.note;
END $$;

NOTIFY pgrst, 'reload schema';

COMMIT;
