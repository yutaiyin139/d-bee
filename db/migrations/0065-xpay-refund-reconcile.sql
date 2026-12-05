-- 0065 · 退款自动收回：记下买终身前的到期日；退款时写回去
BEGIN;

ALTER TABLE public.xpay_transactions
  ADD COLUMN IF NOT EXISTS prior_plan text,
  ADD COLUMN IF NOT EXISTS prior_pro_until timestamptz;

CREATE OR REPLACE FUNCTION public.settle_xpay_purchase(
  p_out_trade_no    text,   -- 🔴 幂等键（我方业务单号）
  p_owner_id        text,   -- 客户端路径=JWT sub；推送路径传 NULL（用 p_openid 解析）
  p_openid          text,   -- 推送报文的 OpenId（微信侧权威身份）
  p_product_id      text,   -- 微信报文 GoodsInfo.ProductId（非客户端自报）
  p_provider_txn_id text,   -- 平台单号，可空（iOS 走 Apple 时可能没有）
  p_quantity        integer,
  p_orig_price      integer,
  p_actual_price    integer,
  p_channel         text,   -- 'wechat' | 'apple'
  p_env             integer,
  p_paid_at_sec     bigint, -- WeChatPayInfo.PaidTime（秒级时间戳），可空
  p_attach          text
)
RETURNS json
LANGUAGE plpgsql
VOLATILE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_owner     text;
  v_prod      payment_products%ROWTYPE;
  v_existing  xpay_transactions%ROWTYPE;
  v_ent_plan  text;
  v_ent_until timestamptz;
  v_order     payment_orders%ROWTYPE;
  v_channel   text;
  v_qty       integer;
  v_months      integer;
  v_paid_at     timestamptz;
  v_prior_plan  text;
  v_prior_until timestamptz;
BEGIN
  -- ── 入参底线：幂等键与商品不可缺 ──
  IF p_out_trade_no IS NULL OR p_out_trade_no = '' THEN
    RETURN json_build_object('error', 'missing_out_trade_no');
  END IF;
  IF p_product_id IS NULL OR p_product_id = '' THEN
    RETURN json_build_object('error', 'missing_product_id');
  END IF;

  -- ── 幂等第一闸：这笔业务单号是否已核销过 ──
  SELECT * INTO v_existing FROM xpay_transactions
   WHERE out_trade_no = p_out_trade_no;

  IF FOUND THEN
    -- 微信推送最多重试 15 次，重复到达是**常态**而非异常。
    IF p_owner_id IS NOT NULL AND v_existing.owner_id <> p_owner_id THEN
      -- 换账号重放他人订单：拒绝（网关据此回 409 并 warn 留痕）
      RETURN json_build_object('error', 'order_taken_by_other');
    END IF;
    -- 同 owner 重复核销：幂等返回成功 + 当前权益（🔴 不重复顺延时长！）
    SELECT plan, pro_until INTO v_ent_plan, v_ent_until
      FROM entitlements WHERE owner_id = v_existing.owner_id;
    RETURN json_build_object(
      'settled', true, 'duplicate', true,
      'owner_id', v_existing.owner_id,
      'plan', COALESCE(v_ent_plan, 'free'),
      'pro_until', v_ent_until
    );
  END IF;

  -- ── owner 解析（见文件头「差异 2」：openid 可直接定位，无 owner_unresolved）──
  v_owner := p_owner_id;
  IF v_owner IS NULL OR v_owner = '' THEN
    IF p_openid IS NULL OR p_openid = '' THEN
      RETURN json_build_object('error', 'owner_unresolved');
    END IF;
    v_owner := 'wx:' || p_openid;
  END IF;

  -- ── 商品映射：payment_products 是唯一事实源 ──
  SELECT * INTO v_prod FROM payment_products
   WHERE product_id = p_product_id AND active = true;
  IF NOT FOUND THEN
    RETURN json_build_object('error', 'unknown_product');
  END IF;

  -- ── 扣款方归一（决定 entitlements.source 与退款路径）──
  v_channel := CASE WHEN p_channel = 'apple' THEN 'apple' ELSE 'wechat' END;

  -- ── 数量归一（防御 0 / 负数 / NULL；一次买 N 份 = N 倍时长）──
  v_qty := CASE
    WHEN p_quantity IS NULL OR p_quantity < 1 THEN 1
    WHEN p_quantity > 100 THEN 100   -- 上限防御：异常报文不得放大成百倍时长
    ELSE p_quantity
  END;

  IF p_paid_at_sec IS NOT NULL AND p_paid_at_sec > 0 THEN
    v_paid_at := to_timestamp(p_paid_at_sec);
  END IF;

  -- 买断会清掉原来的到期日。先记在这笔交易上，退款时写回去。
  SELECT plan, pro_until INTO v_prior_plan, v_prior_until
    FROM entitlements WHERE owner_id = v_owner;

  -- ── 记录交易（先于权益写：UNIQUE 冲突 = 并发重复核销，整个事务回滚）──
  INSERT INTO xpay_transactions
    (out_trade_no, provider_txn_id, openid, owner_id, product_id, plan, order_no,
     quantity, orig_price_cents, actual_price_cents, channel, env, attach, paid_at,
     prior_plan, prior_pro_until)
  VALUES
    (p_out_trade_no, p_provider_txn_id, COALESCE(p_openid, ''), v_owner,
     p_product_id, v_prod.plan, p_out_trade_no,
     v_qty, p_orig_price, p_actual_price, v_channel, p_env, p_attach, v_paid_at,
     v_prior_plan, v_prior_until);

  -- ── 权益落库 ──
  IF v_prod.plan = 'lifetime' THEN
    -- 买断：直接覆盖为 lifetime（已有 lifetime 则幂等无操作）
    INSERT INTO entitlements (owner_id, plan, pro_until, source)
    VALUES (v_owner, 'lifetime', NULL, v_channel)
    ON CONFLICT (owner_id) DO UPDATE
      SET plan = 'lifetime', pro_until = NULL, source = v_channel, updated_at = now();
  ELSE
    -- pro 订阅（道具直购 = 预付费时长，见文件头「差异 3」）：
    --   · 当前仍有效 → 从现到期时间往后顺延（用户提前续费不吃亏）
    --   · 已过期/从未有 → 从 now() 起算
    --   · lifetime 不降级（买断用户再买月订阅只是白送，不动其 lifetime）
    v_months := COALESCE(v_prod.months, 1) * v_qty;

    INSERT INTO entitlements (owner_id, plan, pro_until, source)
    VALUES (v_owner, 'pro', now() + make_interval(months => v_months), v_channel)
    ON CONFLICT (owner_id) DO UPDATE
      SET plan = CASE WHEN entitlements.plan = 'lifetime' THEN 'lifetime' ELSE 'pro' END,
          pro_until = CASE
            WHEN entitlements.plan = 'lifetime' THEN NULL   -- 买断不降级
            WHEN entitlements.plan = 'pro' AND entitlements.pro_until > now()
              THEN entitlements.pro_until + make_interval(months => v_months)
            ELSE now() + make_interval(months => v_months)
          END,
          source = CASE WHEN entitlements.plan = 'lifetime'
                        THEN entitlements.source ELSE v_channel END,
          updated_at = now();
  END IF;

  -- ── 订单核销（owner 与商品都对得上才动订单）──
  SELECT * INTO v_order FROM payment_orders WHERE order_no = p_out_trade_no;
  IF FOUND
     AND v_order.owner_id = v_owner
     AND v_order.product_id = p_product_id
     AND v_order.status = 'pending' THEN
    UPDATE payment_orders
       SET status = 'paid',
           provider_txn_id = COALESCE(p_provider_txn_id, v_order.provider_txn_id),
           -- 只存摘要式留痕（同 0037「收据只存摘要」的理由：全文在微信侧可重查）
           receipt_payload = 'xpay:' || v_channel || ':' || COALESCE(p_provider_txn_id, '-'),
           updated_at = now()
     WHERE id = v_order.id;
  END IF;
  -- owner/商品不符或订单不存在：不动订单（留 pending 供人工对账），
  -- 权益已按微信报文如实发放 —— 报文真实性由网关验签背书。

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

-- ── ⑥ 撤销函数（退款 / 投诉成立）───────────────────────────────────────
CREATE OR REPLACE FUNCTION public.revoke_xpay_purchase(
  p_out_trade_no    text,   -- 退款推送的 MchOrderId = 我方业务单号
  p_provider_txn_id text,   -- 兜底：仅有平台单号时按它反查
  p_reason          text    -- 'refund' / 'complaint' / 'manual'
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

  -- 权益回收：只动本笔交易扣款方来源的权益（source = channel）。
  --   · 兑换码 / 蜜糖（source 不是本渠道）不动。
  --   · 时长档退款只扣掉这一笔的月数。之前已经在账上的会员留着。
  --     扣完仍晚于现在 → 保持 pro；扣完已过期 → 回到 free。
  --   · 买断退款才把 lifetime 收回。账上若已是 lifetime，退一笔月卡/年卡不降级。
  v_months := 1;
  IF v_txn.plan = 'lifetime' THEN
    IF v_txn.prior_plan = 'pro'
       AND v_txn.prior_pro_until IS NOT NULL
       AND v_txn.prior_pro_until > now() THEN
      UPDATE entitlements
         SET plan = 'pro',
             pro_until = v_txn.prior_pro_until,
             source = v_txn.channel,
             updated_at = now()
       WHERE owner_id = v_owner AND plan = 'lifetime' AND source = v_txn.channel;
    ELSIF v_txn.prior_plan = 'lifetime' THEN
      -- 买之前已经是终身：退掉这一笔，终身还在。
      NULL;
    ELSE
      UPDATE entitlements
         SET plan = 'free', pro_until = NULL, source = NULL, updated_at = now()
       WHERE owner_id = v_owner AND plan = 'lifetime' AND source = v_txn.channel;
    END IF;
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
    RAISE NOTICE '0065: schema_migrations 不存在，跳过追踪';
    RETURN;
  END IF;
  INSERT INTO public.schema_migrations (version, name, status, applied_by, note)
  VALUES ('0065', 'xpay-refund-reconcile', 'applied', 'self',
          '买终身前记下原到期日，退款时写回；月卡年卡仍只扣该笔月数')
  ON CONFLICT (version, name) DO UPDATE SET
    status = EXCLUDED.status, applied_by = EXCLUDED.applied_by, note = EXCLUDED.note;
END $$;

NOTIFY pgrst, 'reload schema';

COMMIT;
