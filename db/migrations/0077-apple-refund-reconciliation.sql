-- Exact Apple revocations, recoverable notifications, and projection of remaining Apple rights.
BEGIN;

ALTER TABLE public.apple_transactions
  ADD COLUMN IF NOT EXISTS prior_plan text,
  ADD COLUMN IF NOT EXISTS prior_pro_until timestamptz,
  ADD COLUMN IF NOT EXISTS prior_source text,
  ADD COLUMN IF NOT EXISTS prior_captured_at timestamptz;

CREATE INDEX IF NOT EXISTS apple_transactions_owner_idx
  ON public.apple_transactions (owner_id, id DESC);

-- A refund may precede the purchase notification or the client reporting the purchase.
CREATE TABLE IF NOT EXISTS public.apple_revocation_receipts (
  transaction_id text PRIMARY KEY,
  original_transaction_id text,
  reason text NOT NULL
);
ALTER TABLE public.apple_revocation_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.apple_revocation_receipts FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.apple_revocation_receipts FROM PUBLIC, anon, authenticated, dbee_app;

-- Only new deliveries use this key; no deduplication/deletion of historical audit records.
ALTER TABLE public.apple_notifications ADD COLUMN IF NOT EXISTS notification_uuid text;
CREATE UNIQUE INDEX IF NOT EXISTS apple_notifications_uuid_idx
  ON public.apple_notifications (notification_uuid);

CREATE OR REPLACE FUNCTION public.log_apple_notification(
  p_payload jsonb, p_transaction_id text, p_original_txn_id text,
  p_processed boolean, p_error text
)
RETURNS void
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public
AS $fn$
  INSERT INTO apple_notifications
    (notification_uuid, notification_type, transaction_id, original_transaction_id, processed, error, payload)
  VALUES
    (NULLIF(p_payload ->> 'notificationUUID', ''), p_payload ->> 'notificationType',
     p_transaction_id, p_original_txn_id, COALESCE(p_processed, false), p_error, p_payload)
  ON CONFLICT (notification_uuid) DO UPDATE
     SET processed = EXCLUDED.processed, error = EXCLUDED.error
   WHERE NOT apple_notifications.processed;
$fn$;

-- Callers hold the owner lock and the existing entitlement row lock. Prefer the
-- currently visible non-Apple entitlement, then the prior one saved before Apple
-- replaced it. Pre-migration Apple rows have no recoverable prior snapshot.
CREATE OR REPLACE FUNCTION public.project_apple_entitlement(p_owner text)
RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public
AS $fn$
DECLARE
  cur entitlements%ROWTYPE;
  prior_plan text;
  prior_until timestamptz;
  prior_source text;
  prior_at timestamptz;
  apple_lifetime boolean;
  apple_until timestamptz;
  next_plan text;
  next_until timestamptz;
  next_source text;
BEGIN
  SELECT * INTO cur FROM entitlements WHERE owner_id = p_owner FOR UPDATE;
  IF cur.source IS DISTINCT FROM 'apple' THEN
    prior_plan := cur.plan;
    prior_until := cur.pro_until;
    prior_source := cur.source;
  ELSE
    SELECT t.prior_plan, t.prior_pro_until, t.prior_source, t.prior_captured_at
      INTO prior_plan, prior_until, prior_source, prior_at
      FROM apple_transactions t WHERE t.owner_id = p_owner ORDER BY t.id DESC LIMIT 1;
    -- If a separate cash channel subsequently refunded, the previously observed
    -- aggregate from that channel is no longer reliable. Never resurrect it.
    IF prior_source IN ('alipay', 'wechat')
       AND EXISTS (
         SELECT 1 FROM payment_orders o
         WHERE o.owner_id = p_owner
           AND (o.provider = prior_source OR (prior_source = 'wechat' AND o.provider = 'wechat_xpay'))
           AND (o.status = 'refunded' OR o.user_refund_cents IS NOT NULL)
           AND o.updated_at >= prior_at
       ) THEN
      prior_plan := NULL;
    END IF;
  END IF;

  SELECT COALESCE(bool_or(t.plan = 'lifetime'), false),
         max(t.expires_at) FILTER (WHERE t.plan = 'pro' AND t.expires_at > now())
    INTO apple_lifetime, apple_until
    FROM apple_transactions t WHERE t.owner_id = p_owner AND NOT t.revoked;

  IF prior_plan = 'lifetime' THEN
    next_plan := 'lifetime';
    next_source := prior_source;
  ELSIF apple_lifetime THEN
    next_plan := 'lifetime';
    next_source := 'apple';
  ELSIF prior_plan = 'pro' AND prior_until > now()
        AND (apple_until IS NULL OR prior_until >= apple_until) THEN
    next_plan := 'pro';
    next_until := prior_until;
    next_source := prior_source;
  ELSIF apple_until IS NOT NULL THEN
    next_plan := 'pro';
    next_until := apple_until;
    next_source := 'apple';
  ELSE
    next_plan := 'free';
  END IF;

  INSERT INTO entitlements (owner_id, plan, pro_until, source)
  VALUES (p_owner, next_plan, next_until, next_source)
  ON CONFLICT (owner_id) DO UPDATE
     SET plan = EXCLUDED.plan, pro_until = EXCLUDED.pro_until, source = EXCLUDED.source, updated_at = now()
   WHERE (entitlements.plan, entitlements.pro_until, entitlements.source)
      IS DISTINCT FROM (EXCLUDED.plan, EXCLUDED.pro_until, EXCLUDED.source);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.settle_apple_purchase(
  p_owner_id text, p_order_no text, p_product_id text, p_transaction_id text,
  p_original_txn_id text, p_expires_ms text, p_purchase_ms text,
  p_environment text, p_receipt_sha256 text
)
RETURNS json
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public
AS $fn$
DECLARE
  owner_key text := p_owner_id;
  existing apple_transactions%ROWTYPE;
  prod payment_products%ROWTYPE;
  cur entitlements%ROWTYPE;
  previous apple_transactions%ROWTYPE;
  expires_ts timestamptz;
  purchase_ts timestamptz;
BEGIN
  IF NULLIF(btrim(p_transaction_id), '') IS NULL THEN
    RETURN json_build_object('error', 'missing_transaction_id');
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('dbee:apple:txn:' || p_transaction_id, 0));
  SELECT * INTO existing FROM apple_transactions WHERE transaction_id = p_transaction_id;
  IF FOUND AND p_owner_id IS NOT NULL AND p_owner_id <> existing.owner_id THEN
    RETURN json_build_object('error', 'txn_taken_by_other');
  END IF;
  IF existing.revoked OR EXISTS (
    SELECT 1 FROM apple_revocation_receipts r WHERE r.transaction_id = p_transaction_id
      AND (r.original_transaction_id IS NULL OR r.original_transaction_id = COALESCE(p_original_txn_id, p_transaction_id))
  ) THEN
    RETURN json_build_object('error', 'apple_revoked');
  END IF;
  IF existing.id IS NOT NULL THEN
    SELECT * INTO cur FROM entitlements WHERE owner_id = existing.owner_id;
    RETURN json_build_object('settled', true, 'duplicate', true, 'owner_id', existing.owner_id,
                             'plan', COALESCE(cur.plan, 'free'), 'pro_until', cur.pro_until);
  END IF;

  IF owner_key IS NULL THEN
    SELECT owner_id INTO owner_key FROM apple_transactions
     WHERE original_transaction_id = p_original_txn_id AND owner_id NOT LIKE 'anon:%'
     ORDER BY id LIMIT 1;
  END IF;
  IF owner_key IS NULL THEN
    RETURN json_build_object('error', 'owner_unresolved');
  END IF;
  SELECT * INTO prod FROM payment_products WHERE product_id = p_product_id AND active;
  IF NOT FOUND THEN
    RETURN json_build_object('error', 'unknown_product');
  END IF;
  IF p_expires_ms ~ '^[0-9]+$' THEN
    expires_ts := to_timestamp(p_expires_ms::bigint / 1000.0);
  END IF;
  IF prod.plan = 'pro' AND expires_ts IS NULL THEN
    RETURN json_build_object('error', 'missing_expiration');
  END IF;
  IF p_purchase_ms ~ '^[0-9]+$' THEN
    purchase_ts := to_timestamp(p_purchase_ms::bigint / 1000.0);
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('dbee:apple:owner:' || owner_key, 0));
  SELECT * INTO cur FROM entitlements WHERE owner_id = owner_key FOR UPDATE;
  IF cur.source = 'apple' THEN
    SELECT * INTO previous FROM apple_transactions WHERE owner_id = owner_key ORDER BY id DESC LIMIT 1;
  ELSE
    previous.prior_plan := cur.plan;
    previous.prior_pro_until := cur.pro_until;
    previous.prior_source := cur.source;
    previous.prior_captured_at := clock_timestamp();
  END IF;

  INSERT INTO apple_transactions
    (transaction_id, original_transaction_id, owner_id, product_id, plan, order_no,
     expires_at, purchased_at, environment, receipt_sha256, prior_plan, prior_pro_until, prior_source, prior_captured_at)
  VALUES
    (p_transaction_id, COALESCE(p_original_txn_id, p_transaction_id), owner_key, p_product_id, prod.plan,
     p_order_no, expires_ts, purchase_ts, p_environment, p_receipt_sha256,
     previous.prior_plan, previous.prior_pro_until, previous.prior_source, previous.prior_captured_at);

  PERFORM public.project_apple_entitlement(owner_key);

  UPDATE payment_orders
     SET status = 'paid', provider_txn_id = p_transaction_id,
         receipt_payload = 'sha256:' || COALESCE(p_receipt_sha256, ''), updated_at = now()
   WHERE order_no = p_order_no AND left(p_order_no, 8) <> 'restore-'
     AND owner_id = owner_key AND product_id = p_product_id AND provider = 'apple' AND status = 'pending';

  SELECT * INTO cur FROM entitlements WHERE owner_id = owner_key;
  RETURN json_build_object('settled', true, 'duplicate', false, 'owner_id', owner_key,
                           'plan', COALESCE(cur.plan, 'free'), 'pro_until', cur.pro_until);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.revoke_apple_purchase(
  p_transaction_id text, p_original_txn_id text, p_reason text
)
RETURNS json
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public
AS $fn$
DECLARE
  txn apple_transactions%ROWTYPE;
  plan_now text;
BEGIN
  IF NULLIF(btrim(p_transaction_id), '') IS NULL THEN
    RETURN json_build_object('revoked', false, 'error', 'missing_transaction_id');
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('dbee:apple:txn:' || p_transaction_id, 0));
  SELECT * INTO txn FROM apple_transactions WHERE transaction_id = p_transaction_id;
  IF NOT FOUND THEN
    INSERT INTO apple_revocation_receipts (transaction_id, original_transaction_id, reason)
    VALUES (p_transaction_id, p_original_txn_id, p_reason) ON CONFLICT (transaction_id) DO NOTHING;
    RETURN json_build_object('revoked', false, 'deferred', true);
  END IF;
  IF p_original_txn_id IS NOT NULL AND txn.original_transaction_id <> p_original_txn_id THEN
    RETURN json_build_object('revoked', false, 'error', 'transaction_mismatch');
  END IF;
  IF txn.revoked THEN
    RETURN json_build_object('revoked', true, 'duplicate', true, 'owner_id', txn.owner_id);
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('dbee:apple:owner:' || txn.owner_id, 0));
  UPDATE apple_transactions SET revoked = true, revoked_reason = p_reason, revoked_at = now()
   WHERE id = txn.id AND owner_id = txn.owner_id;
  IF NOT FOUND THEN
    RETURN json_build_object('revoked', false, 'error', 'transaction_owner_changed');
  END IF;
  -- Fulfilment and refunds for other providers may use the same provider transaction ID.
  UPDATE payment_orders SET status = 'refunded', updated_at = now()
   WHERE owner_id = txn.owner_id AND provider = 'apple' AND provider_txn_id = p_transaction_id AND status = 'paid';
  IF txn.owner_id NOT LIKE 'anon:%' THEN
    PERFORM public.project_apple_entitlement(txn.owner_id);
    SELECT plan INTO plan_now FROM entitlements WHERE owner_id = txn.owner_id;
  END IF;
  RETURN json_build_object('revoked', true, 'owner_id', txn.owner_id, 'plan_now', plan_now);
END;
$fn$;

REVOKE ALL ON FUNCTION public.project_apple_entitlement(text) FROM PUBLIC, anon, authenticated, dbee_app;
-- CREATE OR REPLACE preserves the grants on the existing gateway entry points.

DO $$
BEGIN
  IF to_regclass('public.schema_migrations') IS NOT NULL THEN
    INSERT INTO public.schema_migrations (version, name, status, applied_by, note)
    VALUES ('0077', 'apple-refund-reconciliation', 'applied', 'self', 'Apple 单笔撤销、权益重算及通知幂等')
    ON CONFLICT (version, name) DO UPDATE SET status = EXCLUDED.status, note = EXCLUDED.note;
  END IF;
END $$;

COMMIT;
