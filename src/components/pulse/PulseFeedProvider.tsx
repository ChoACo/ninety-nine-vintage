"use client";

import { createContext, useContext, useEffect, useState } from "react";

export interface PublicPulseItem {
  id: string;
  event_type: string;
  channel_label: string;
  title: string;
  brand?: string | null;
  price_krw?: number | null;
  discount_pct?: number | null;
  product_id?: string | null;
  created_at: string;
}

export interface PulseSummary {
  last_24h_sold_count: number;
  today_drop_count: number;
  available_direct_buy_count: number;
}

interface PulseFeedState {
  items: PublicPulseItem[];
  summary: PulseSummary;
}

const DEFAULT_SUMMARY: PulseSummary = {
  last_24h_sold_count: 0,
  today_drop_count: 0,
  available_direct_buy_count: 0,
};

const PulseFeedContext = createContext<PulseFeedState>({
  items: [],
  summary: DEFAULT_SUMMARY,
});

export function PulseFeedProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<PulseFeedState>({
    items: [],
    summary: DEFAULT_SUMMARY,
  });

  useEffect(() => {
    let active = true;
    const load = async () => {
      if (typeof document !== "undefined" && document.hidden) return;
      try {
        const res = await fetch("/api/site/pulse");
        if (!res.ok) return;
        const data = (await res.json()) as {
          ok?: boolean;
          items?: PublicPulseItem[];
          summary?: Partial<PulseSummary>;
        };
        if (!active || !data.ok) return;
        setState({
          items: Array.isArray(data.items) ? data.items : [],
          summary: {
            last_24h_sold_count: Number(data.summary?.last_24h_sold_count ?? 0),
            today_drop_count: Number(data.summary?.today_drop_count ?? 0),
            available_direct_buy_count: Number(data.summary?.available_direct_buy_count ?? 0),
          },
        });
      } catch {
        // Fail-open: storefront browsing never breaks if pulse endpoint is unreachable
      }
    };
    void load();
    const poll = setInterval(() => void load(), 45_000);
    return () => {
      active = false;
      clearInterval(poll);
    };
  }, []);

  return <PulseFeedContext.Provider value={state}>{children}</PulseFeedContext.Provider>;
}

export function usePulseFeed(): PulseFeedState {
  return useContext(PulseFeedContext);
}
