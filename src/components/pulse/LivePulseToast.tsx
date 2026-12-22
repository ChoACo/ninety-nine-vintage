"use client";

import { useEffect, useMemo, useState } from "react";
import { usePathname } from "next/navigation";
import { usePulseFeed } from "./PulseFeedProvider";

const SUPPRESSED_PREFIXES = [
  "/checkout",
  "/cart",
  "/orders",
  "/account",
  "/m/checkout",
  "/m/cart",
  "/m/orders",
  "/m/account",
];

const DISMISS_STORAGE_KEY = "nn_pulse_toast_dismissed";

export function LivePulseToast() {
  const pathname = usePathname() ?? "";
  const { items: allItems } = usePulseFeed();
  const [visibleIndex, setVisibleIndex] = useState(0);
  const [shown, setShown] = useState(false);
  const [dismissed, setDismissed] = useState(() => {
    if (typeof window === "undefined") return false;
    try {
      return window.sessionStorage.getItem(DISMISS_STORAGE_KEY) === "1";
    } catch {
      return false;
    }
  });

  const isSuppressedPath = SUPPRESSED_PREFIXES.some((prefix) => pathname.startsWith(prefix));

  const items = useMemo(
    () =>
      allItems.filter(
        (it) =>
          it.event_type === "CROSS_CHANNEL_SOLD" ||
          it.event_type === "PRICE_DROP" ||
          it.event_type === "NEW_DROP_BATCH",
      ),
    [allItems],
  );

  useEffect(() => {
    if (dismissed || isSuppressedPath || items.length === 0) return;
    const initial = setTimeout(() => setShown(true), 3_500);
    return () => clearTimeout(initial);
  }, [dismissed, isSuppressedPath, items.length]);

  useEffect(() => {
    if (dismissed || isSuppressedPath || items.length === 0) return;
    const cycle = setInterval(() => {
      setShown(true);
      setVisibleIndex((prev) => (prev + 1) % items.length);
    }, 35_000);
    return () => clearInterval(cycle);
  }, [dismissed, isSuppressedPath, items.length]);

  useEffect(() => {
    if (!shown) return;
    const hideTimer = setTimeout(() => setShown(false), 7_000);
    return () => clearTimeout(hideTimer);
  }, [shown, visibleIndex]);

  const handleDismiss = () => {
    setDismissed(true);
    setShown(false);
    try {
      window.sessionStorage.setItem(DISMISS_STORAGE_KEY, "1");
    } catch {
      // ignore storage errors
    }
  };

  if (dismissed || isSuppressedPath || !shown || items.length === 0) return null;
  const item = items[visibleIndex % items.length];

  return (
    <aside
      role="status"
      aria-live="polite"
      className="fixed bottom-4 right-4 z-40 max-w-xs rounded-xl border border-neutral-800 bg-neutral-950/95 px-3.5 py-2.5 text-xs text-neutral-100 shadow-lg backdrop-blur"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="mb-0.5 flex items-center gap-1.5 text-[11px] font-medium text-emerald-300">
            <span className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-400" />
            <span>{item.channel_label}</span>
            {item.discount_pct ? (
              <span className="rounded bg-rose-500/20 px-1 text-rose-300">
                -{item.discount_pct}%
              </span>
            ) : null}
          </div>
          <p className="truncate font-medium text-white">{item.title}</p>
        </div>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="알림 숨기기"
          className="shrink-0 text-neutral-400 hover:text-white"
        >
          ✕
        </button>
      </div>
    </aside>
  );
}
