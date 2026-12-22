-- Breathing Storefront (자사몰 숨쉬기 프로젝트): PII-free real-time cross-channel activity pulses
CREATE TABLE IF NOT EXISTS public.storefront_activity_pulses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    idempotency_key TEXT NOT NULL UNIQUE,
    event_type TEXT NOT NULL CHECK (
        event_type IN (
            'CROSS_CHANNEL_SOLD',
            'NEW_DROP_BATCH',
            'PRICE_DROP',
            'WAREHOUSE_DISPATCH',
            'SHIPMENT_PULSE'
        )
    ),
    channel_label TEXT NOT NULL,
    title TEXT NOT NULL,
    brand TEXT,
    thumbnail_url TEXT,
    price_krw INTEGER CHECK (price_krw IS NULL OR price_krw >= 0),
    discount_pct INTEGER CHECK (discount_pct IS NULL OR (discount_pct >= 0 AND discount_pct <= 95)),
    product_id TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '30 days')
);

CREATE INDEX IF NOT EXISTS idx_storefront_activity_pulses_created
    ON public.storefront_activity_pulses (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_storefront_activity_pulses_expires
    ON public.storefront_activity_pulses (expires_at);

ALTER TABLE public.storefront_activity_pulses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read non-expired activity pulses" ON public.storefront_activity_pulses;
CREATE POLICY "Public read non-expired activity pulses"
    ON public.storefront_activity_pulses
    FOR SELECT
    TO anon, authenticated
    USING (expires_at > NOW());
