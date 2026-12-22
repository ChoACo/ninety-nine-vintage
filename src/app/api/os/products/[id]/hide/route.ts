import { NextResponse } from "next/server";
import { createSupabaseServerClients } from "@/lib/supabase/server";
import { verifyOsBridgeRequest } from "@/lib/os-bridge/auth";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const rawBody = await request.text();
  const auth = verifyOsBridgeRequest(rawBody, request.headers);
  if (!auth.ok) {
    return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
  }

  const { id } = await context.params;
  let body: { reason?: string; sold_channel?: string } = {};
  if (rawBody.trim()) {
    try {
      body = JSON.parse(rawBody) as { reason?: string; sold_channel?: string };
    } catch {
      return NextResponse.json({ ok: false, error: "invalid_json" }, { status: 400 });
    }
  }

  const { admin } = createSupabaseServerClients();
  const isCrossChannelSold =
    Boolean(body.sold_channel) || String(body.reason ?? "").toLowerCase().includes("sold");

  // Never hard-delete: transition to 'sold' (for /sold archive badge) or 'paused'
  const updatePayload = isCrossChannelSold
    ? {
        status: "sold",
        cross_channel_sold_channel: String(body.sold_channel || "타 채널"),
        cross_channel_sold_at: new Date().toISOString(),
      }
    : { status: "paused" };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (admin.from("products") as any)
    .update(updatePayload)
    .eq("id", id)
    .select("id, status")
    .maybeSingle();

  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }
  if (!data) {
    return NextResponse.json({ ok: false, error: "product_not_found" }, { status: 404 });
  }

  return NextResponse.json({
    ok: true,
    hidden: true,
    product_id: id,
    status: data.status,
  });
}
