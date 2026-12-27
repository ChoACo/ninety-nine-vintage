import { NextResponse } from "next/server";
import { createSupabaseServerClients } from "@/lib/supabase/server";
import { verifyOsBridgeRequest } from "@/lib/os-bridge/auth";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const rawBody = await request.text();
  const auth = verifyOsBridgeRequest(rawBody, request.headers, {
    method: request.method,
    url: request.url,
  });
  if (!auth.ok) {
    return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
  }

  const { id } = await context.params;
  let body: { price_krw?: number; sku_id?: string };
  try {
    body = JSON.parse(rawBody) as { price_krw?: number; sku_id?: string };
  } catch {
    return NextResponse.json({ ok: false, error: "invalid_json" }, { status: 400 });
  }

  const newPrice = Number(body.price_krw ?? 0);
  if (!Number.isSafeInteger(newPrice) || newPrice <= 0) {
    return NextResponse.json({ ok: false, error: "invalid_price_krw" }, { status: 400 });
  }

  const { admin } = createSupabaseServerClients();
  const { data: existing } = await admin
    .from("products")
    .select("id, title, brand, sale_type, status, participant_count, current_price, fixed_price")
    .eq("id", id)
    .maybeSingle();

  if (!existing) {
    return NextResponse.json({ ok: false, error: "product_not_found" }, { status: 404 });
  }

  if (existing.sale_type === "auction" && (existing.status !== "active" || Number(existing.participant_count ?? 0) > 0)) {
    return NextResponse.json(
      { ok: false, error: "auction_price_locked_with_bids_or_closed" },
      { status: 409 },
    );
  }

  const oldPrice = Number(existing.fixed_price ?? existing.current_price ?? 0);
  const updateFields =
    existing.sale_type === "fixed"
      ? { starting_price: newPrice, fixed_price: newPrice, current_price: newPrice }
      : { starting_price: newPrice, current_price: newPrice };

  const { error } = await admin.from("products").update(updateFields).eq("id", id);
  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }

  if (oldPrice > newPrice) {
    const discountPct = Math.min(90, Math.round(((oldPrice - newPrice) / oldPrice) * 100));
    await admin.from("storefront_activity_pulses").upsert(
      {
        idempotency_key: `price-drop:${id}:${newPrice}`,
        event_type: "PRICE_DROP",
        channel_label: "가격 인하",
        title: String(existing.title ?? "빈티지 상품"),
        brand: existing.brand ?? null,
        price_krw: newPrice,
        discount_pct: discountPct,
        product_id: id,
      },
      { onConflict: "idempotency_key", ignoreDuplicates: true },
    );
  }

  return NextResponse.json({
    ok: true,
    product_id: id,
    price_krw: newPrice,
  });
}
