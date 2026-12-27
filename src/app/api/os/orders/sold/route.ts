import { NextResponse } from "next/server";
import { createSupabaseServerClients } from "@/lib/supabase/server";
import { verifyOsBridgeRequest } from "@/lib/os-bridge/auth";

export async function GET(request: Request) {
  const auth = verifyOsBridgeRequest("", request.headers, {
    method: request.method,
    url: request.url,
  });
  if (!auth.ok) {
    return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
  }

  const url = new URL(request.url);
  const remoteIdsParam = (url.searchParams.get("remote_ids") ?? "").trim();
  const remoteIds = remoteIdsParam
    ? remoteIdsParam.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 200)
    : [];

  const { admin } = createSupabaseServerClients();

  // products.status CHECK allows ('pending','active','closed').
  // Storefront-completed sales have status='closed', cross_channel_sold_at IS NULL,
  // and either sale_completed_at IS NOT NULL or a paid commerce_order_items record.
  let prodQuery = admin
    .from("products")
    .select(
      "id, external_sku_id, external_sku_code, current_price, fixed_price, final_bid_amount, status, sale_completed_at, cross_channel_sold_at, updated_at",
    )
    .eq("status", "closed")
    .is("cross_channel_sold_at", null)
    .not("sale_completed_at", "is", null)
    .order("sale_completed_at", { ascending: false })
    .limit(100);

  if (remoteIds.length > 0) {
    prodQuery = prodQuery.in("id", remoteIds);
  }

  let paidItemsQuery = admin
    .from("commerce_order_items")
    .select(
      "product_id, unit_price, paid_at, products!inner(id, external_sku_id, external_sku_code, cross_channel_sold_at)",
    )
    .eq("payment_status", "paid")
    .order("paid_at", { ascending: false })
    .limit(100);

  if (remoteIds.length > 0) {
    paidItemsQuery = paidItemsQuery.in("product_id", remoteIds);
  }

  const [{ data: closedProducts, error: prodErr }, { data: paidItems, error: paidErr }] = await Promise.all([
    prodQuery as unknown as Promise<{ data: Array<Record<string, unknown>> | null; error: { message: string } | null }>,
    paidItemsQuery as unknown as Promise<{ data: Array<Record<string, unknown>> | null; error: { message: string } | null }>,
  ]);

  if (prodErr && paidErr) {
    return NextResponse.json({ ok: false, error: prodErr.message }, { status: 500 });
  }

  const mergedById = new Map<
    string,
    {
      product_id: string;
      remote_listing_id: string;
      sku_id: string | null;
      sku_code: string | null;
      final_sold_price_krw: number;
      sold_at: string | null;
    }
  >();

  for (const row of Array.isArray(closedProducts) ? closedProducts : []) {
    const pid = String(row.id ?? "");
    if (!pid) continue;
    mergedById.set(pid, {
      product_id: pid,
      remote_listing_id: pid,
      sku_id: (row.external_sku_id as string | null) ?? null,
      sku_code: (row.external_sku_code as string | null) ?? null,
      final_sold_price_krw: Number(row.final_bid_amount ?? row.fixed_price ?? row.current_price ?? 0),
      sold_at: (row.sale_completed_at as string | null) ?? (row.updated_at as string | null) ?? null,
    });
  }

  for (const item of Array.isArray(paidItems) ? paidItems : []) {
    const prod = item.products as Record<string, unknown> | null;
    const pid = String(item.product_id ?? prod?.id ?? "");
    if (!pid || prod?.cross_channel_sold_at) continue;
    if (!mergedById.has(pid)) {
      mergedById.set(pid, {
        product_id: pid,
        remote_listing_id: pid,
        sku_id: (prod?.external_sku_id as string | null) ?? null,
        sku_code: (prod?.external_sku_code as string | null) ?? null,
        final_sold_price_krw: Number(item.unit_price ?? 0),
        sold_at: (item.paid_at as string | null) ?? null,
      });
    }
  }

  return NextResponse.json({ ok: true, orders: Array.from(mergedById.values()) });
}
