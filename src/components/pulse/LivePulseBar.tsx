"use client";

import { useEffect, useState } from "react";
import { usePulseFeed, type PublicPulseItem } from "./PulseFeedProvider";

export type { PublicPulseItem };

/** Renders live ticker & counters fed by PulseFeedProvider (/api/site/pulse). */
export function LivePulseBar() {
  const { items, summary } = usePulseFeed();
  const [index, setIndex] = useState(0);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (items.length <= 1) return;
    const ticker = setInterval(() => {
      setIndex((prev) => (prev + 1) % items.length);
    }, 6_000);
    return () => clearInterval(ticker);
  }, [items.length]);

  const hasCounters =
    summary.today_drop_count > 0 ||
    summary.last_24h_sold_count > 0 ||
    summary.available_direct_buy_count > 0;

  if (dismissed || (items.length === 0 && !hasCounters)) return null;
  const current = items.length > 0 ? items[index % items.length] : null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="flex items-center justify-between gap-2 border-b border-neutral-200 bg-neutral-950 px-3 py-1.5 text-xs text-neutral-100"
    >
      <div className="flex min-w-0 items-center gap-2 truncate">
        <span className="inline-block h-2 w-2 shrink-0 animate-pulse rounded-full bg-emerald-400" />
        {current ? (
          <>
            <span className="shrink-0 rounded bg-neutral-800 px-1.5 py-0.5 text-[11px] font-medium text-emerald-300">
              {current.channel_label}
            </span>
            <span className="truncate">{current.title}</span>
          </>
        ) : (
          <span className="truncate text-neutral-200">
            오늘 신상 +{summary.today_drop_count} · 24시간 전 채널 판매{" "}
            {summary.last_24h_sold_count}벌 · 즉시구매 {summary.available_direct_buy_count}벌
          </span>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {hasCounters && current ? (
          <span className="hidden text-[11px] text-neutral-400 sm:inline">
            24h 판매 {summary.last_24h_sold_count} · 즉시구매 {summary.available_direct_buy_count}
          </span>
        ) : null}
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="실시간 소식 닫기"
          className="shrink-0 text-neutral-400 hover:text-white"
        >
          ✕
        </button>
      </div>
    </div>
  );
}
