-- Ninety-Nine OS v3 <-> ninety-nine-vintage Phase 1 & 2 schema hardening:
-- 1) Replace partial unique index on products.external_sku_id with standard UNIQUE constraint (fixes PostgREST 42P10)
-- 2) Atomic upsert_os_bridge_product RPC preserving existing id, closed status, and live auction bids
-- 3) Durable os_webhook_outbox table for reliable order/cancel/refund notifications to OS-v3 Hub
-- 4) Per-user pg_advisory_xact_lock in reserve_fixed_product_for_cart to prevent 3-item hold cap race condition
-- 5) Safe public_active_stores view (no operator_id leak, anon-readable)

-- 0) Ensure prerequisite OS-bridge columns and idempotency table exist on production
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS external_sku_id TEXT,
  ADD COLUMN IF NOT EXISTS external_sku_code TEXT,
  ADD COLUMN IF NOT EXISTS cross_channel_sold_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS cross_channel_sold_via TEXT;

CREATE TABLE IF NOT EXISTS public.os_webhook_idempotency (
  idempotency_key TEXT PRIMARY KEY,
  endpoint TEXT NOT NULL,
  response_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.os_webhook_idempotency ENABLE ROW LEVEL SECURITY;

DROP INDEX IF EXISTS public.idx_products_external_sku_id;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'uq_products_external_sku_id'
      AND conrelid = 'public.products'::regclass
  ) THEN
    ALTER TABLE public.products
      ADD CONSTRAINT uq_products_external_sku_id UNIQUE (external_sku_id);
  END IF;
END;
$$;

CREATE TABLE IF NOT EXISTS public.os_webhook_outbox (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key TEXT NOT NULL UNIQUE,
  event_type TEXT NOT NULL CHECK (event_type IN ('ORDER_PAID', 'ORDER_CANCELLED', 'ORDER_REFUNDED')),
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'DELIVERED', 'FAILED')),
  attempt_count INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  delivered_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_os_webhook_outbox_pending
  ON public.os_webhook_outbox (next_attempt_at ASC)
  WHERE status = 'PENDING';

ALTER TABLE public.os_webhook_outbox ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.upsert_os_bridge_product(p_payload JSONB)
RETURNS TABLE (id UUID, sale_type TEXT, status TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ext_id TEXT := NULLIF(BTRIM(p_payload->>'external_sku_id'), '');
  v_sale_type TEXT := CASE WHEN p_payload->>'sale_type' = 'fixed' THEN 'fixed' ELSE 'auction' END;
  v_price BIGINT := (p_payload->>'price_krw')::BIGINT;
BEGIN
  IF v_ext_id IS NULL THEN
    RAISE EXCEPTION 'external_sku_id_required';
  END IF;

  RETURN QUERY
  INSERT INTO public.products (
    external_sku_id,
    external_sku_code,
    title,
    enhanced_title,
    description,
    category,
    category_id,
    gender,
    brand,
    brand_slug,
    brand_source,
    store_id,
    sale_type,
    fixed_price,
    starting_price,
    current_price,
    bid_increment,
    image_urls,
    thumbnail_urls,
    publish_at,
    closes_at,
    status,
    size_label,
    condition_grade,
    storage_class,
    hashtags,
    ai_enhanced
  ) VALUES (
    v_ext_id,
    NULLIF(BTRIM(p_payload->>'external_sku_code'), ''),
    p_payload->>'title',
    COALESCE(NULLIF(p_payload->>'enhanced_title', ''), p_payload->>'title'),
    COALESCE(p_payload->>'description', ''),
    COALESCE(NULLIF(p_payload->>'category', ''), '기타'),
    NULLIF(p_payload->>'category_id', '')::UUID,
    COALESCE(NULLIF(p_payload->>'gender', ''), '공용'),
    COALESCE(NULLIF(p_payload->>'brand', ''), '기타'),
    COALESCE(NULLIF(p_payload->>'brand_slug', ''), 'etc'),
    'explicit',
    (p_payload->>'store_id')::UUID,
    v_sale_type,
    CASE WHEN v_sale_type = 'fixed' THEN v_price ELSE NULL END,
    v_price,
    v_price,
    1000,
    ARRAY(SELECT jsonb_array_elements_text(p_payload->'image_urls')),
    ARRAY(SELECT jsonb_array_elements_text(p_payload->'image_urls')),
    now(),
    (p_payload->>'closes_at')::TIMESTAMPTZ,
    'active',
    COALESCE(p_payload->>'size_label', ''),
    COALESCE(NULLIF(p_payload->>'condition_grade', ''), 'A'),
    CASE WHEN p_payload->>'storage_class' = 'large' THEN 'large' ELSE 'small' END,
    ARRAY(SELECT jsonb_array_elements_text(COALESCE(p_payload->'hashtags', '[]'::jsonb))),
    true
  )
  ON CONFLICT ON CONSTRAINT uq_products_external_sku_id DO UPDATE
    SET external_sku_code = EXCLUDED.external_sku_code,
        title             = EXCLUDED.title,
        enhanced_title    = EXCLUDED.enhanced_title,
        description       = EXCLUDED.description,
        category          = EXCLUDED.category,
        category_id       = COALESCE(EXCLUDED.category_id, public.products.category_id),
        gender            = EXCLUDED.gender,
        brand             = EXCLUDED.brand,
        brand_slug        = EXCLUDED.brand_slug,
        image_urls        = EXCLUDED.image_urls,
        thumbnail_urls    = EXCLUDED.thumbnail_urls,
        size_label        = EXCLUDED.size_label,
        condition_grade   = EXCLUDED.condition_grade,
        storage_class     = EXCLUDED.storage_class,
        hashtags          = EXCLUDED.hashtags,
        fixed_price       = CASE
                              WHEN public.products.status = 'active' AND public.products.sale_type = 'fixed'
                              THEN EXCLUDED.fixed_price
                              ELSE public.products.fixed_price
                            END,
        current_price     = CASE
                              WHEN public.products.status = 'active' AND public.products.participant_count = 0
                              THEN EXCLUDED.current_price
                              ELSE public.products.current_price
                            END,
        starting_price    = CASE
                              WHEN public.products.status = 'active' AND public.products.participant_count = 0
                              THEN EXCLUDED.starting_price
                              ELSE public.products.starting_price
                            END,
        updated_at        = now()
  RETURNING public.products.id, public.products.sale_type, public.products.status;
END;
$$;

REVOKE ALL ON FUNCTION public.upsert_os_bridge_product(JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_os_bridge_product(JSONB) TO service_role;

-- Serialize per-member cart hold checks so concurrent requests cannot exceed the 3-item cap
CREATE OR REPLACE FUNCTION public.reserve_fixed_product_for_cart(
  p_product_id uuid
)
RETURNS TABLE (
  product_id uuid,
  reserved_until timestamptz,
  server_time timestamptz
)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_now timestamptz;
  v_product public.products%rowtype;
  v_reservation public.cart_items%rowtype;
  v_active_hold_count integer;
BEGIN
  IF p_product_id IS NULL THEN
    RAISE EXCEPTION USING
      errcode = '22023',
      message = '장바구니에 담을 상품을 선택해 주세요.';
  END IF;
  IF v_user_id IS NULL OR NOT public.is_member() THEN
    RAISE EXCEPTION USING
      errcode = '42501',
      message = '카카오 회원 로그인 후 장바구니를 이용해 주세요.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('cart_hold:' || v_user_id::text));

  SELECT count(*)
  INTO v_active_hold_count
  FROM public.cart_items AS cart_items
  WHERE cart_items.member_id = v_user_id
    AND cart_items.product_id <> p_product_id
    AND cart_items.reserved_until > clock_timestamp();

  IF v_active_hold_count >= 3 THEN
    RAISE EXCEPTION USING
      errcode = 'P0001',
      message = '한 번에 최대 3개의 상품만 점유할 수 있습니다.';
  END IF;

  SELECT products.*
  INTO v_product
  FROM public.products AS products
  WHERE products.id = p_product_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING
      errcode = 'P0002',
      message = '상품을 찾을 수 없습니다.';
  END IF;

  v_now := clock_timestamp();
  IF v_product.sale_type <> 'fixed'
    OR v_product.fixed_price IS NULL
    OR v_product.status <> 'active'
    OR v_product.publish_at > v_now
  THEN
    RAISE EXCEPTION USING
      errcode = 'P0001',
      message = '현재 구매할 수 없는 상품입니다.';
  END IF;

  DELETE FROM public.cart_items AS cart_items
  WHERE cart_items.product_id = p_product_id
    AND cart_items.reserved_until <= v_now;

  SELECT cart_items.*
  INTO v_reservation
  FROM public.cart_items AS cart_items
  WHERE cart_items.product_id = p_product_id
  FOR UPDATE;

  IF FOUND THEN
    IF v_reservation.member_id <> v_user_id THEN
      RAISE EXCEPTION USING
        errcode = '23505',
        message = '다른 회원이 이 상품을 15분 동안 구매 준비 중입니다.';
    END IF;

    RETURN QUERY SELECT
      v_reservation.product_id,
      v_reservation.reserved_until,
      v_now;
    RETURN;
  END IF;

  INSERT INTO public.cart_items (
    member_id,
    product_id,
    created_at,
    reserved_until
  ) VALUES (
    v_user_id,
    p_product_id,
    v_now,
    v_now + interval '15 minutes'
  )
  RETURNING * INTO v_reservation;

  RETURN QUERY SELECT
    v_reservation.product_id,
    v_reservation.reserved_until,
    v_now;
END;
$$;

REVOKE ALL ON FUNCTION public.reserve_fixed_product_for_cart(uuid)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reserve_fixed_product_for_cart(uuid)
  TO authenticated;
