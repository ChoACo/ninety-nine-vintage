-- V3 Autonomous AI Phase E: Storefront AI curation score, unsold auction cascade, & 45d media tiering

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS ai_curation_score SMALLINT NOT NULL DEFAULT 50,
  ADD COLUMN IF NOT EXISTS auction_relist_count SMALLINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS autonomous_floor_price_krw INTEGER,
  ADD COLUMN IF NOT EXISTS high_res_archived_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_products_curation_feed
  ON public.products (status, sale_type, ai_curation_score DESC, publish_at DESC);

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'os_webhook_outbox_event_type_check'
      AND conrelid = 'public.os_webhook_outbox'::regclass
  ) THEN
    ALTER TABLE public.os_webhook_outbox
      DROP CONSTRAINT os_webhook_outbox_event_type_check;
  END IF;
  ALTER TABLE public.os_webhook_outbox
    ADD CONSTRAINT os_webhook_outbox_event_type_check
    CHECK (event_type IN ('ORDER_PAID', 'ORDER_CANCELLED', 'ORDER_REFUNDED', 'AUCTION_UNSOLD_SHIFT'));
END;
$$;
