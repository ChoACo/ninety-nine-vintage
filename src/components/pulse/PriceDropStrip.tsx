'use client';

import { useEffect, useState } from 'react';
import type { PublicPulseItem } from './LivePulseBar';

interface PulseFeedResponse {
  ok: boolean;
  items: PublicPulseItem[];
}

export function PriceDropStrip() {
  const [drops, setDrops] = useState<PublicPulseItem[]>([]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const res = await fetch('/api/site/pulse', { cache: 'no-store' });
        if (!res.ok) return;
        const data = (await res.json()) as PulseFeedResponse;
        if (!active || !data.ok || !Array.isArray(data.items)) return;
        setDrops(data.items.filter((it) => it.event_type === 'PRICE_DROP').slice(0, 6));
      } catch {
        // Fail-open
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, []);

  if (drops.length === 0) return null;

  return (
    <section
      aria-label="방금 가격 인하"
      className="my-3 rounded-xl border border-neutral-200 bg-neutral-50 px-4 py-3"
    >
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-neutral-900">
          방금 가격 인하 · 즉시구매 가능
        </h2>
        <span className="text-[11px] text-neutral-500">실시간 업데이트</span>
      </div>
      <div className="flex gap-2 overflow-x-auto pb-1">
        {drops.map((item) => (
          <div
            key={item.id}
            className="min-w-[180px] shrink-0 rounded-lg border border-neutral-200 bg-white px-3 py-2 text-xs"
          >
            <div className="flex items-center justify-between gap-1">
              <span className="truncate font-medium text-neutral-900">
                {item.brand || item.channel_label}
              </span>
              {item.discount_pct ? (
                <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
                  -{item.discount_pct}%
                </span>
              ) : null}
            </div>
            <p className="mt-1 truncate text-neutral-700">{item.title}</p>
            {typeof item.price_krw === 'number' && item.price_krw > 0 ? (
              <p className="mt-1 font-semibold text-neutral-950">
                {item.price_krw.toLocaleString('ko-KR')}원
              </p>
            ) : null}
          </div>
        ))}
      </div>
    </section>
  );
}

export function WarehouseDispatchCard() {
  const [dispatch, setDispatch] = useState<PublicPulseItem | null>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const res = await fetch('/api/site/pulse', { cache: 'no-store' });
        if (!res.ok) return;
        const data = (await res.json()) as PulseFeedResponse;
        if (!active || !data.ok || !Array.isArray(data.items)) return;
        const latest = data.items.find(
          (it) => it.event_type === 'WAREHOUSE_DISPATCH' || it.event_type === 'NEW_DROP_BATCH',
        );
        if (latest) setDispatch(latest);
      } catch {
        // Fail-open
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, []);

  if (!dispatch) return null;

  return (
    <div className="my-2 rounded-xl border border-neutral-200 bg-white px-4 py-3 text-xs text-neutral-800">
      <div className="flex items-center gap-2 font-semibold text-neutral-950">
        <span className="inline-block h-2 w-2 rounded-full bg-emerald-500" />
        <span>오늘의 창고 소식</span>
      </div>
      <p className="mt-1 text-neutral-700">{dispatch.title}</p>
    </div>
  );
}
