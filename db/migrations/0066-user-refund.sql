-- 0066 · 用户自助退款
-- 安卓 APP 支付的退款收回与小程序虚拟支付对齐：
--   月卡、年卡只扣掉这一笔的月数；终身会员写回购买前的到期日。
-- 同时给出「这个账号最近一笔已支付订单」的查询，供「我的」页申请退款。
BEGIN;

ALTER TABLE public.app_payment_transactions
  ADD COLUMN IF NOT EXISTS prior_plan text,
  ADD COLUMN IF NOT EXISTS prior_pro_until timestamptz;

CREATE OR REPLACE FUNCTION public.settle_app_payment(
  p_out_trade_no    text,
  p_owner_id        text,
  p_buyer_id        text,
  p_product_id      text,
  p_provider_txn_id text,
  p_provider        text,
  p_amount_cents    integer,
  p_paid_at_sec     bigint,
  p_channel_note    text
)
RETURNS json
LANGUAGE plpgsql
VOLATILE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order      payment_orders%ROWTYPE;
  v_prod       payment_products%ROWTYPE;
  v_existing   app_payment_transactions%ROWTYPE;
  v_owner      text;
  v_ent_plan   text;
  v_ent_until  timestamptz;
  v_months     integer;
  v_paid_at    timestamptz;
  v_provider   text;
  v_prior_plan text;
  v_prior_until timestamptz;
BEGIN
  IF p_out_trade_no IS NULL OR p_out_trade_no = '' THEN
    RETURN json_build_object('error', 'missing_out_trade_no');
  END IF;

  SELECT * INTO v_existing FROM app_payment_transactions
   WHERE out_trade_no = p_out_trade_no;

  IF FOUND THEN
    IF p_owner_id IS NOT NULL AND v_existing.owner_id <> p_owner_id THEN
      RETURN json_build_object('error', 'order_taken_by_other');
    END IF;
    SELECT plan, pro_until INTO v_ent_plan, v_ent_until
      FROM entitlements WHERE owner_id = v_existing.owner_id;
    RETURN json_build_object(
      'settled', true, 'duplicate', true,
      'owner_id', v_existing.owner_id,
      'plan', COALESCE(v_ent_plan, 'free'),
      'pro_until', v_ent_until
    );
  END IF;

  SELECT * INTO v_order FROM payment_orders WHERE order_no = p_out_trade_no;
  IF NOT FOUND THEN
    RETURN json_build_object('error', 'order_not_found');
  END IF;
  v_owner := v_order.owner_id;
  IF v_owner IS NULL OR v_owner = '' THEN
    RETURN json_build_object('error', 'owner_unresolved');
  END IF;
  IF p_owner_id IS NOT NULL AND p_owner_id <> '' AND v_owner <> p_owner_id THEN
    RETURN json_build_object('error', 'order_taken_by_other');
  END IF;

  SELECT * INTO v_prod FROM payment_products
   WHERE product_id = v_order.product_id AND active = true;
  IF NOT FOUND THEN
    RETURN json_build_object('error', 'unknown_product');
  END IF;

  v_provider := CASE WHEN p_provider = 'alipay' THEN 'alipay' ELSE 'wechat' END;

  IF p_paid_at_sec IS NOT NULL AND p_paid_at_sec > 0 THEN
    v_paid_at := to_timestamp(p_paid_at_sec);
  END IF;

  SELECT plan, pro_until INTO v_prior_plan, v_prior_until
    FROM entitlements WHERE owner_id = v_owner;

  INSERT INTO app_payment_transactions
    (out_trade_no, provider_txn_id, provider, buyer_id, owner_id, product_id, plan,
     order_no, amount_cents, callback_amount, paid_at, prior_plan, prior_pro_until)
  VALUES
    (p_out_trade_no, p_provider_txn_id, v_provider, COALESCE(p_buyer_id, ''), v_owner,
     v_order.product_id, v_prod.plan, p_out_trade_no,
     v_order.amount_cents, p_amount_cents, v_paid_at, v_prior_plan, v_prior_until);

  IF v_prod.plan = 'lifetime' THEN
    INSERT INTO entitlements (owner_id, plan, pro_until, source)
    VALUES (v_owner, 'lifetime', NULL, v_provider)
    ON CONFLICT (owner_id) DO UPDATE
      SET plan = 'lifetime', pro_until = NULL, source = v_provider, updated_at = now();
  ELSE
    v_months := COALESCE(v_prod.months, 1);
    INSERT INTO entitlements (owner_id, plan, pro_until, source)
    VALUES (v_owner, 'pro', now() + make_interval(months => v_months), v_provider)
    ON CONFLICT (owner_id) DO UPDATE
      SET plan = CASE WHEN entitlements.plan = 'lifetime' THEN 'lifetime' ELSE 'pro' END,
          pro_until = CASE
            WHEN entitlements.plan = 'lifetime' THEN NULL
            WHEN entitlements.plan = 'pro' AND entitlements.pro_until > now()
              THEN entitlements.pro_until + make_interval(months => v_months)
            ELSE now() + make_interval(months => v_months)
          END,
          source = CASE WHEN entitlements.plan = 'lifetime'
                        THEN entitlements.source ELSE v_provider END,
          updated_at = now();
  END IF;

  IF v_order.status = 'pending' THEN
    UPDATE payment_orders
       SET status = 'paid',
           provider_txn_id = COALESCE(p_provider_txn_id, v_order.provider_txn_id),
           receipt_payload = 'apppay:' || v_provider || ':' || COALESCE(p_provider_txn_id, '-'),
           updated_at = now()
     WHERE id = v_order.id;
  END IF;

  SELECT plan, pro_until INTO v_ent_plan, v_ent_until
    FROM entitlements WHERE owner_id = v_owner;

  RETURN json_build_object(
    'settled', true, 'duplicate', false,
    'owner_id', v_owner,
    'plan', COALESCE(v_ent_plan, 'free'),
    'pro_until', v_ent_until
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.revoke_app_payment(
  p_out_trade_no    text,
  p_provider_txn_id text,
  p_reason          text
)
RETURNS json
LANGUAGE plpgsql
VOLATILE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_txn       app_payment_transactions%ROWTYPE;
  v_owner     text;
  v_months    integer;
  v_new_until timestamptz;
  v_plan      text;
BEGIN
  SELECT * INTO v_txn FROM app_payment_transactions
   WHERE out_trade_no = p_out_trade_no;
  IF NOT FOUND AND p_provider_txn_id IS NOT NULL THEN
    SELECT * INTO v_txn FROM app_payment_transactions
     WHERE provider_txn_id = p_provider_txn_id
     ORDER BY settled_at DESC LIMIT 1;
  END IF;
  IF NOT FOUND THEN
    RETURN json_build_object('revoked', false, 'error', 'txn_not_found');
  END IF;

  IF v_txn.revoked THEN
    RETURN json_build_object('revoked', true, 'duplicate', true, 'owner_id', v_txn.owner_id);
  END IF;

  v_owner := v_txn.owner_id;

  UPDATE app_payment_transactions
     SET revoked = true, revoked_reason = p_reason, revoked_at = now()
   WHERE id = v_txn.id;

  -- 只动本渠道来源的权益。兑换码和积分兑换不动。
  -- 时长档只扣这一笔的月数；终身档写回购买前的到期日。
  v_months := 1;
  IF v_txn.plan = 'lifetime' THEN
    IF v_txn.prior_plan = 'pro'
       AND v_txn.prior_pro_until IS NOT NULL
       AND v_txn.prior_pro_until > now() THEN
      UPDATE entitlements
         SET plan = 'pro',
             pro_until = v_txn.prior_pro_until,
             source = v_txn.provider,
             updated_at = now()
       WHERE owner_id = v_owner AND plan = 'lifetime' AND source = v_txn.provider;
    ELSIF v_txn.prior_plan = 'lifetime' THEN
      NULL;
    ELSE
      UPDATE entitlements
         SET plan = 'free', pro_until = NULL, source = NULL, updated_at = now()
       WHERE owner_id = v_owner AND plan = 'lifetime' AND source = v_txn.provider;
    END IF;
  ELSE
    SELECT COALESCE(pp.months, 1) INTO v_months
      FROM payment_products pp
     WHERE pp.product_id = v_txn.product_id;
    IF NOT FOUND OR v_months IS NULL OR v_months < 1 THEN
      v_months := 1;
    END IF;

    SELECT e.pro_until - make_interval(months => v_months)
      INTO v_new_until
      FROM entitlements e
     WHERE e.owner_id = v_owner AND e.plan = 'pro' AND e.source = v_txn.provider;

    IF FOUND THEN
      IF v_new_until > now() THEN
        UPDATE entitlements
           SET pro_until = v_new_until, updated_at = now()
         WHERE owner_id = v_owner AND plan = 'pro' AND source = v_txn.provider;
      ELSE
        UPDATE entitlements
           SET plan = 'free', pro_until = NULL, source = NULL, updated_at = now()
         WHERE owner_id = v_owner AND plan = 'pro' AND source = v_txn.provider;
      END IF;
    END IF;
  END IF;

  UPDATE payment_orders
     SET status = 'refunded', updated_at = now()
   WHERE order_no = v_txn.out_trade_no AND status = 'paid';

  SELECT plan INTO v_plan FROM entitlements WHERE owner_id = v_owner;

  RETURN json_build_object(
    'revoked', true,
    'owner_id', v_owner,
    'plan_now', COALESCE(v_plan, 'free')
  );
END;
$$;

-- 最近一笔已支付订单。channel：小程序现金单 wechat、小程序苹果单 apple、安卓微信 wechat、支付宝 alipay。
CREATE OR REPLACE FUNCTION public.latest_refundable_order(p_owner text)
RETURNS json
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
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
    'amount_cents', o.amount_cents,
    'channel', CASE
      WHEN o.provider = 'apple' THEN 'apple'
      WHEN o.provider = 'wechat_xpay' THEN COALESCE(x.channel, 'wechat')
      ELSE o.provider
    END
  ) INTO v
  FROM payment_orders o
  LEFT JOIN xpay_transactions x ON x.out_trade_no = o.order_no
  WHERE o.owner_id = p_owner
    AND o.status = 'paid'
    AND o.provider IN ('wechat_xpay', 'wechat', 'alipay', 'apple')
  ORDER BY o.created_at DESC
  LIMIT 1;

  RETURN v;
END;
$$;

REVOKE ALL ON FUNCTION public.latest_refundable_order(text)
  FROM PUBLIC, anon, authenticated, dbee_app;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dbee_web') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.latest_refundable_order(text) FROM dbee_web';
  END IF;
END $$;
GRANT EXECUTE ON FUNCTION public.latest_refundable_order(text) TO dbee_app;

DO $$
BEGIN
  IF to_regclass('public.schema_migrations') IS NULL THEN
    RAISE NOTICE '0066: schema_migrations 不存在，跳过追踪';
    RETURN;
  END IF;
  INSERT INTO public.schema_migrations (version, name, status, applied_by, note)
  VALUES ('0066', 'user-refund', 'applied', 'self',
          '用户自助退款。安卓退款按购买前到期日收回，并提供最近一笔已支付订单')
  ON CONFLICT (version, name) DO UPDATE SET
    status = EXCLUDED.status, applied_by = EXCLUDED.applied_by, note = EXCLUDED.note;
END $$;

NOTIFY pgrst, 'reload schema';

COMMIT;
