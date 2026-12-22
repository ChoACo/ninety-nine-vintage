'use client';

import { useEffect, useState } from 'react';

export interface PublicPulseItem {
  id: string;
  event_type: string;
  channel_label: string;
  title: string;
  brand?: string | null;
  price_krw?: number | null;
  discount_pct?: number | null;
  created_at: string;
}

interface PulseFeedResponse {
  ok: boolean;
  items: PublicPulseItem[];
  summary?: {
    last_24h_sold_count: number;
    today_drop_count: number;
  };
}

export function LivePulseBar() {
  const [items, setItems] = useState<PublicPulseItem[]>([]);
  const [index, setIndex] = useState(0);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const res = await fetch('/api/site/pulse', { cache: 'no-store' });
        if (!res.ok) return;
        const data = (await res.json()) as PulseFeedResponse;
        if (active && data.ok && Array.isArray(data.items) && data.items.length > 0) {
          setItems(data.items);
        }
      } catch {
        // Fail-open: never disturb storefront browsing if pulse endpoint is unreachable
      }
    };
    void load();
    const poll = setInterval(() => void load(), 45_000);
    return () => {
      active = false;
      clearInterval(poll);
    };
  }, []);

  useEffect(() => {
    if (items.length <= 1) return;
    const ticker = setInterval(() => {
      setIndex((prev) => (prev + 1) % items.length);
    }, 6_000);
    return () => clearInterval(ticker);
  }, [items.length]);

  if (dismissed || items.length === 0) return null;
  const current = items[index % items.length];

  return (
    <div
      role="status"
      aria-live="polite"
      className="flex items-center justify-between gap-2 border-b border-neutral-200 bg-neutral-950 px-3 py-1.5 text-xs text-neutral-100"
    >
      <div className="flex min-w-0 items-center gap-2 truncate">
        <span className="inline-block h-2 w-2 shrink-0 animate-pulse rounded-full bg-emerald-400" />
        <span className="shrink-0 rounded bg-neutral-800 px-1.5 py-0.5 text-[11px] font-medium text-emerald-300">
          {current.channel_label}
        </span>
        <span className="truncate">{current.title}</span>
      </div>
      <button
        type="button"
        onClick={() => setDismissed(true)}
        aria-label="실시간 소식 닫기"
        className="shrink-0 text-neutral-400 hover:text-white"
      >
        ✕
      </button>
    </div>
  );
}
