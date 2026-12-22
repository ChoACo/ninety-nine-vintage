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
  product_id: string | null;
  created_at: string;
}

const CACHE_HEADERS = {
  "Cache-Control": "public, s-maxage=15, stale-while-revalidate=30",
};

export async function GET() {
  try {
    const { admin } = createSupabaseServerClients();
    const nowIso = new Date().toISOString();
    const cutoff24hIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

    const [feedRes, soldCountRes, dropCountRes, directBuyRes] = await Promise.all([
      admin
        .from("storefront_activity_pulses")
        .select(
          "id, event_type, channel_label, title, brand, price_krw, discount_pct, product_id, created_at",
        )
        .gt("expires_at", nowIso)
        .order("created_at", { ascending: false })
        .limit(20),
      admin
        .from("storefront_activity_pulses")
        .select("id", { count: "exact", head: true })
        .eq("event_type", "CROSS_CHANNEL_SOLD")
        .gte("created_at", cutoff24hIso),
      admin
        .from("storefront_activity_pulses")
        .select("id", { count: "exact", head: true })
        .eq("event_type", "NEW_DROP_BATCH")
        .gte("created_at", cutoff24hIso),
      admin
        .from("products")
        .select("id", { count: "exact", head: true })
        .eq("sale_type", "fixed")
        .eq("status", "active"),
    ]);

    if (feedRes.error || !Array.isArray(feedRes.data)) {
      return NextResponse.json(
        {
          ok: true,
          items: [],
          summary: {
            last_24h_sold_count: 0,
            today_drop_count: 0,
            available_direct_buy_count: 0,
          },
        },
        { headers: CACHE_HEADERS },
      );
    }

    const items = feedRes.data as PulseRow[];
    return NextResponse.json(
      {
        ok: true,
        items,
        summary: {
          last_24h_sold_count: soldCountRes.count ?? 0,
          today_drop_count: dropCountRes.count ?? 0,
          available_direct_buy_count: directBuyRes.count ?? 0,
        },
      },
      { headers: CACHE_HEADERS },
    );
  } catch {
    // Fail-open: storefront browsing never breaks if pulse storage is unavailable
    return NextResponse.json(
      {
        ok: true,
        items: [],
        summary: {
          last_24h_sold_count: 0,
          today_drop_count: 0,
          available_direct_buy_count: 0,
        },
      },
      { headers: CACHE_HEADERS },
    );
  }
}
