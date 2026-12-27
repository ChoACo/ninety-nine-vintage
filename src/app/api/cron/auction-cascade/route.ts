import "server-only";
import { NextResponse } from "next/server";
import { verifyCronBearer } from "@/lib/cron/auth";
import { createSupabaseServerClients } from "@/lib/supabase/server";
import { flushPendingOsWebhookOutbox } from "@/lib/os-bridge/auth";

interface UnsoldAuctionRow {
  id: string;
  external_sku_id: string | null;
  starting_price: number | null;
  current_price: number | null;
  auction_relist_count: number | null;
  autonomous_floor_price_krw: number | null;
}

/**
 * Autonomous Unsold Auction Cascade (Q64):
 * - Pass 1 (relist_count == 0): re-open auction +24h at -10% starting price (>= autonomous floor)
 * - Pass 2 (relist_count >= 1): emit AUCTION_UNSOLD_SHIFT into os_webhook_outbox for Band/Bunjang shift
 */
export async function GET(request: Request) {
  const auth = verifyCronBearer(request.headers.get("authorization"));
  if (!auth.ok) {
    return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
  }

  const { admin } = createSupabaseServerClients();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const adminAny = admin as any;

  try {
    const nowIso = new Date().toISOString();
    const { data: unsoldRows, error } = await adminAny
      .from("products")
      .select("id,external_sku_id,starting_price,current_price,auction_relist_count,autonomous_floor_price_krw")
      .eq("sale_type", "auction")
      .eq("status", "closed")
      .eq("participant_count", 0)
      .is("sale_completed_at", null)
      .is("cross_channel_sold_at", null)
      .not("past_at", "is", null)
      .eq("past_action", "pending")
      .lt("auction_relist_count", 2)
      .limit(50);

    if (error) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    }

    const rows = (Array.isArray(unsoldRows) ? unsoldRows : []) as UnsoldAuctionRow[];
    let relistedCount = 0;
    let shiftedCount = 0;

    for (const row of rows) {
      const relists = Number(row.auction_relist_count ?? 0);
      const curStart = Number(row.starting_price ?? row.current_price ?? 0);
      const floor = Math.max(5_000, Number(row.autonomous_floor_price_krw ?? 5_000));

      if (relists === 0 && curStart > floor) {
        const nextPrice = Math.max(
          floor,
          Math.round((curStart * 0.90) / 1_000) * 1_000,
        );
        const nextClose = new Date(Date.now() + 24 * 60 * 60 * 1_000).toISOString();
        const { error: updErr } = await adminAny
          .from("products")
          .update({
            status: "active",
            starting_price: nextPrice,
            current_price: nextPrice,
            publish_at: nowIso,
            closes_at: nextClose,
            auction_feed_expires_at: nextClose,
            past_at: null,
            past_expires_at: null,
            past_action: "relisted",
            auction_relist_count: 1,
          })
          .eq("id", row.id);
        if (!updErr) relistedCount += 1;
      } else {
        const { error: shiftMarkErr } = await adminAny
          .from("products")
          .update({ auction_relist_count: 2 })
          .eq("id", row.id);
        if (!shiftMarkErr) {
          const { error: outboxErr } = await adminAny.from("os_webhook_outbox").upsert(
            {
              idempotency_key: `auction-unsold-shift:${row.id}`,
              event_type: "AUCTION_UNSOLD_SHIFT",
              payload_json: {
                product_id: row.id,
                external_sku_id: row.external_sku_id,
                recommended_target: "band_rotation",
                shifted_at: nowIso,
              },
              status: "PENDING",
            },
            { onConflict: "idempotency_key" },
          );
          if (!outboxErr) shiftedCount += 1;
        }
      }
    }

    let flushedOutbox = 0;
    if (shiftedCount > 0) {
      try {
        flushedOutbox = await flushPendingOsWebhookOutbox(admin, 20);
      } catch {
        // Pending rows remain in os_webhook_outbox for next retry tick.
      }
    }

    return NextResponse.json({
      ok: true,
      scanned: rows.length,
      relistedCount,
      shiftedCount,
      flushedOutbox,
      timestamp: nowIso,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "auction_cascade_failed";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
