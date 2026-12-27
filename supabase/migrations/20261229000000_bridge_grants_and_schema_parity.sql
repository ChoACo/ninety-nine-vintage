-- Phase 1 Completeness Overhaul: Fix upsert_os_bridge_product (TEXT category_id + Phase E columns) & explicit service_role grants

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS ai_enhanced BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS cross_channel_sold_channel TEXT,
  ADD COLUMN IF NOT EXISTS ai_curation_score SMALLINT NOT NULL DEFAULT 50,
  ADD COLUMN IF NOT EXISTS auction_relist_count SMALLINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS autonomous_floor_price_krw INTEGER,
  ADD COLUMN IF NOT EXISTS high_res_archived_at TIMESTAMPTZ;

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
  v_raw_cat_id TEXT := NULLIF(BTRIM(p_payload->>'category_id'), '');
  v_cat_id TEXT := CASE WHEN v_raw_cat_id ~ '^[0-9]{6,9}$' THEN v_raw_cat_id ELSE NULL END;
  v_curation SMALLINT := LEAST(100, GREATEST(0, COALESCE((p_payload->>'ai_curation_score')::INTEGER, 50)))::SMALLINT;
  v_floor INTEGER := NULLIF((p_payload->>'autonomous_floor_price_krw')::INTEGER, 0);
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
    ai_enhanced,
    ai_curation_score,
    autonomous_floor_price_krw
  ) VALUES (
    v_ext_id,
    NULLIF(BTRIM(p_payload->>'external_sku_code'), ''),
    p_payload->>'title',
    COALESCE(NULLIF(p_payload->>'enhanced_title', ''), p_payload->>'title'),
    COALESCE(p_payload->>'description', ''),
    COALESCE(NULLIF(p_payload->>'category', ''), '기타'),
    v_cat_id,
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
    true,
    v_curation,
    v_floor
  )
  ON CONFLICT ON CONSTRAINT uq_products_external_sku_id DO UPDATE
    SET external_sku_code          = EXCLUDED.external_sku_code,
        title                      = EXCLUDED.title,
        enhanced_title             = EXCLUDED.enhanced_title,
        description                = EXCLUDED.description,
        category                   = EXCLUDED.category,
        category_id                = COALESCE(EXCLUDED.category_id, public.products.category_id),
        gender                     = EXCLUDED.gender,
        brand                      = EXCLUDED.brand,
        brand_slug                 = EXCLUDED.brand_slug,
        image_urls                 = EXCLUDED.image_urls,
        thumbnail_urls             = EXCLUDED.thumbnail_urls,
        size_label                 = EXCLUDED.size_label,
        condition_grade            = EXCLUDED.condition_grade,
        storage_class              = EXCLUDED.storage_class,
        hashtags                   = EXCLUDED.hashtags,
        ai_curation_score          = EXCLUDED.ai_curation_score,
        autonomous_floor_price_krw = COALESCE(EXCLUDED.autonomous_floor_price_krw, public.products.autonomous_floor_price_krw),
        fixed_price                = CASE
                                       WHEN public.products.status = 'active' AND public.products.sale_type = 'fixed'
                                       THEN EXCLUDED.fixed_price
                                       ELSE public.products.fixed_price
                                     END,
        current_price              = CASE
                                       WHEN public.products.status = 'active' AND public.products.participant_count = 0
                                       THEN EXCLUDED.current_price
                                       ELSE public.products.current_price
                                     END,
        starting_price             = CASE
                                       WHEN public.products.status = 'active' AND public.products.participant_count = 0
                                       THEN EXCLUDED.starting_price
                                       ELSE public.products.starting_price
                                     END,
        updated_at                 = now()
  RETURNING public.products.id, public.products.sale_type, public.products.status;
END;
$$;

REVOKE ALL ON FUNCTION public.upsert_os_bridge_product(JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_os_bridge_product(JSONB) TO service_role;

-- Explicit service_role grants for Dec/Aug 2026 tables & products fallback insert (safe if table exists)
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'public.os_webhook_outbox',
    'public.os_webhook_idempotency',
    'public.storefront_activity_pulses',
    'public.multi_provider_records',
    'public.ai_token_usage_logs'
  ] LOOP
    IF to_regclass(t) IS NOT NULL THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %s TO service_role', t);
    END IF;
  END LOOP;
  IF to_regclass('public.storefront_activity_pulses') IS NOT NULL THEN
    GRANT SELECT ON TABLE public.storefront_activity_pulses TO anon, authenticated;
  END IF;
  GRANT INSERT ON TABLE public.products TO service_role;
END;
$$;
