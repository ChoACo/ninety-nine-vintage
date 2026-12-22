-- Ninety-Nine OS v3 <-> ninety-nine-vintage bidirectional commerce bridge schema
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS external_sku_id TEXT,
  ADD COLUMN IF NOT EXISTS external_sku_code TEXT,
  ADD COLUMN IF NOT EXISTS ai_enhanced BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS cross_channel_sold_channel TEXT,
  ADD COLUMN IF NOT EXISTS cross_channel_sold_at TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS idx_products_external_sku_id
  ON public.products (external_sku_id)
  WHERE external_sku_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_products_cross_channel_sold_at
  ON public.products (cross_channel_sold_at DESC)
  WHERE cross_channel_sold_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.os_webhook_idempotency (
  idempotency_key TEXT PRIMARY KEY,
  endpoint TEXT NOT NULL,
  response_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.os_webhook_idempotency ENABLE ROW LEVEL SECURITY;
