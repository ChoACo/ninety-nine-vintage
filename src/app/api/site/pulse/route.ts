import { NextResponse } from "next/server";
import { createSupabaseServerClients } from "@/lib/supabase/server";

interface PulseRow {
  id: string;
  event_type: string;
  channel_label: string;
  title: string;
  brand: string | null;
  price_krw: number | null;
  discount_pct: number | null;
  created_at: string;
}

const CACHE_HEADERS = {
  "Cache-Control": "public, s-maxage=15, stale-while-revalidate=30",
};

export async function GET() {
  try {
    const { admin } = createSupabaseServerClients();
    const nowIso = new Date().toISOString();
    const { data, error } = await admin
      .from("storefront_activity_pulses")
      .select("id, event_type, channel_label, title, brand, price_krw, discount_pct, created_at")
      .gt("expires_at", nowIso)
      .order("created_at", { ascending: false })
      .limit(20);

    if (error || !Array.isArray(data)) {
      return NextResponse.json(
        { ok: true, items: [], summary: { last_24h_sold_count: 0, today_drop_count: 0 } },
        { headers: CACHE_HEADERS },
      );
    }

    const items = data as PulseRow[];
    const cutoff24h = Date.now() - 24 * 60 * 60 * 1000;
    let last24hSold = 0;
    let todayDrops = 0;
    for (const item of items) {
      const ts = Date.parse(item.created_at);
      if (Number.isNaN(ts) || ts < cutoff24h) continue;
      if (item.event_type === "CROSS_CHANNEL_SOLD") last24hSold += 1;
      if (item.event_type === "NEW_DROP_BATCH") todayDrops += 1;
    }

    return NextResponse.json(
      {
        ok: true,
        items,
        summary: {
          last_24h_sold_count: last24hSold,
          today_drop_count: todayDrops,
        },
      },
      { headers: CACHE_HEADERS },
    );
  } catch {
    // Fail-open: storefront browsing never breaks if pulse storage is unavailable
    return NextResponse.json(
      { ok: true, items: [], summary: { last_24h_sold_count: 0, today_drop_count: 0 } },
      { headers: CACHE_HEADERS },
    );
  }
}
