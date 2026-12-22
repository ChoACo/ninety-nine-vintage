import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { createSupabaseServerClients } from "@/lib/supabase/server";
import { normalizeProductBrand } from "@/lib/catalog/brand";
import { verifyOsBridgeRequest } from "@/lib/os-bridge/auth";

const FIXED_PRODUCT_OPEN_UNTIL = "9999-12-31T23:59:59.000Z";

export async function POST(request: Request) {
  const rawBody = await request.text();
  const auth = verifyOsBridgeRequest(rawBody, request.headers);
  if (!auth.ok) {
    return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
  }

  let body: Record<string, unknown>;
  try {
    body = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "invalid_json" }, { status: 400 });
  }

  const externalSkuId = String(body.external_sku_id ?? body.sku_id ?? "").trim();
  const externalSkuCode = String(body.external_sku_code ?? body.sku_code ?? "").trim();
  const title = String(body.title ?? "").trim().slice(0, 160);
  const description = String(body.description ?? "").trim().slice(0, 10_000);
  const saleType = body.sale_type === "fixed" ? "fixed" : "auction";
  const priceKrw = Number(body.fixed_price ?? body.starting_price ?? body.price_krw ?? 0);
  const imageUrls = Array.isArray(body.image_urls)
    ? body.image_urls.filter((u): u is string => typeof u === "string" && /^https?:\/\//u.test(u))
    : [];

  if (!externalSkuId || !title || !Number.isSafeInteger(priceKrw) || priceKrw <= 0 || imageUrls.length === 0) {
    return NextResponse.json(
      { ok: false, error: "invalid_product_payload" },
      { status: 400 },
    );
  }

  const { admin } = createSupabaseServerClients();
  const storeSlug = String(body.store_slug ?? "ninety-nine").trim();
  const { data: storeRow } = await admin
    .from("stores")
    .select("id")
    .eq("slug", storeSlug)
    .maybeSingle();

  const storeId = storeRow?.id;
  if (!storeId) {
    return NextResponse.json({ ok: false, error: `store_not_found:${storeSlug}` }, { status: 404 });
  }

  const normalizedBrand = normalizeProductBrand(String(body.brand ?? "기타") || "기타");
  const nowIso = new Date().toISOString();
  const closesAt =
    saleType === "fixed"
      ? FIXED_PRODUCT_OPEN_UNTIL
      : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

  const upsertRow = {
    id: crypto.randomUUID(),
    external_sku_id: externalSkuId,
    external_sku_code: externalSkuCode || null,
    title,
    enhanced_title: String(body.enhanced_title ?? title).trim().slice(0, 160),
    description,
    category: String(body.category ?? "기타").trim() || "기타",
    category_id: typeof body.category_id === "string" ? body.category_id : null,
    gender: ["남성", "여성", "공용"].includes(String(body.gender ?? "")) ? String(body.gender) : "공용",
    brand: normalizedBrand.brand,
    brand_slug: normalizedBrand.brandSlug,
    brand_source: "explicit",
    store_id: storeId,
    sale_type: saleType,
    fixed_price: saleType === "fixed" ? priceKrw : null,
    starting_price: priceKrw,
    current_price: priceKrw,
    bid_increment: 1000,
    image_urls: imageUrls,
    thumbnail_urls: imageUrls,
    publish_at: nowIso,
    closes_at: closesAt,
    status: "active",
    size_label: String(body.size_label ?? body.size ?? "").trim(),
    condition_grade: String(body.condition_grade ?? "A").trim() || "A",
    storage_class: body.storage_class === "large" ? "large" : "small",
    hashtags: Array.isArray(body.hashtags) ? body.hashtags.slice(0, 8) : [],
    ai_enhanced: true,
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: product, error } = await (admin.from("products") as any)
    .upsert(upsertRow, { onConflict: "external_sku_id" })
    .select("id, sale_type, status")
    .single();

  if (error || !product) {
    return NextResponse.json(
      { ok: false, error: error?.message ?? "product_upsert_failed" },
      { status: 500 },
    );
  }

  const remoteUrl =
    product.sale_type === "fixed"
      ? `https://www.ninety-nine-vintage.store/shop/${product.id}`
      : `https://www.ninety-nine-vintage.store/bidding/${product.id}`;

  return NextResponse.json({
    ok: true,
    verified: true,
    status: "ACTIVE",
    product_id: product.id,
    remote_listing_id: product.id,
    remote_url: remoteUrl,
    sale_type: product.sale_type,
  });
}
