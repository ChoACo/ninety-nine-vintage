import { NextResponse } from "next/server";
import { createSupabaseServerClients } from "@/lib/supabase/server";
import { verifyOsBridgeRequest } from "@/lib/os-bridge/auth";

export async function GET(request: Request) {
  const auth = verifyOsBridgeRequest("", request.headers);
  if (!auth.ok) {
    return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
  }

  const url = new URL(request.url);
  const remoteIdsParam = (url.searchParams.get("remote_ids") ?? "").trim();
  const remoteIds = remoteIdsParam
    ? remoteIdsParam.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 200)
    : [];

  const { admin } = createSupabaseServerClients();
  let query = admin
    .from("products")
    .select("id, external_sku_id, external_sku_code, current_price, fixed_price, status, updated_at")
    .eq("status", "sold")
    .order("updated_at", { ascending: false })
    .limit(100);

  if (remoteIds.length > 0) {
    query = query.in("id", remoteIds);
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (query as any);
  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }

  const orders = (Array.isArray(data) ? data : []).map((row: Record<string, unknown>) => ({
    product_id: row.id,
    remote_listing_id: row.id,
    sku_id: row.external_sku_id ?? null,
    sku_code: row.external_sku_code ?? null,
    final_sold_price_krw: Number(row.fixed_price ?? row.current_price ?? 0),
    sold_at: row.updated_at ?? null,
  }));

  return NextResponse.json({ ok: true, orders });
}
