-- 0064 · 虚拟支付退款只扣掉这一笔的月数
-- 年卡退款把 pro_until 减 12 个月，不把此前已经在账上的会员清掉。
BEGIN;

CREATE OR REPLACE FUNCTION public.revoke_xpay_purchase(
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
  v_txn       xpay_transactions%ROWTYPE;
  v_owner     text;
  v_months    integer;
  v_new_until timestamptz;
  v_plan      text;
BEGIN
  SELECT * INTO v_txn FROM xpay_transactions
   WHERE out_trade_no = p_out_trade_no;
  IF NOT FOUND AND p_provider_txn_id IS NOT NULL THEN
    SELECT * INTO v_txn FROM xpay_transactions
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

  UPDATE xpay_transactions
     SET revoked = true, revoked_reason = p_reason, revoked_at = now()
   WHERE id = v_txn.id;

  -- 只动本笔扣款方来源。时长档扣月数；买断才收回 lifetime。
  v_months := 1;
  IF v_txn.plan = 'lifetime' THEN
    UPDATE entitlements
       SET plan = 'free', pro_until = NULL, source = NULL, updated_at = now()
     WHERE owner_id = v_owner AND plan = 'lifetime' AND source = v_txn.channel;
  ELSE
    SELECT COALESCE(pp.months, 1) INTO v_months
      FROM payment_products pp
     WHERE pp.product_id = v_txn.product_id;
    IF NOT FOUND OR v_months IS NULL OR v_months < 1 THEN
      v_months := 1;
    END IF;
    v_months := v_months * CASE
      WHEN v_txn.quantity IS NULL OR v_txn.quantity < 1 THEN 1
      WHEN v_txn.quantity > 100 THEN 100
      ELSE v_txn.quantity
    END;

    SELECT e.pro_until - make_interval(months => v_months)
      INTO v_new_until
      FROM entitlements e
     WHERE e.owner_id = v_owner AND e.plan = 'pro' AND e.source = v_txn.channel;

    IF FOUND THEN
      IF v_new_until > now() THEN
        UPDATE entitlements
           SET pro_until = v_new_until, updated_at = now()
         WHERE owner_id = v_owner AND plan = 'pro' AND source = v_txn.channel;
      ELSE
        UPDATE entitlements
           SET plan = 'free', pro_until = NULL, source = NULL, updated_at = now()
         WHERE owner_id = v_owner AND plan = 'pro' AND source = v_txn.channel;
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

DO $$
BEGIN
  IF to_regclass('public.schema_migrations') IS NULL THEN
    RAISE NOTICE '0064: schema_migrations 不存在，跳过追踪';
    RETURN;
  END IF;
  INSERT INTO public.schema_migrations (version, name, status, applied_by, note)
  VALUES ('0064', 'xpay-refund-subtract-months', 'applied', 'self',
          '虚拟支付退款按该笔月数回退 pro_until，不整段清空')
  ON CONFLICT (version, name) DO UPDATE SET
    status = EXCLUDED.status, applied_by = EXCLUDED.applied_by, note = EXCLUDED.note;
END $$;

NOTIFY pgrst, 'reload schema';

COMMIT;
