import { NextResponse } from "next/server";
import { createSupabaseServerClients } from "@/lib/supabase/server";
import { normalizeProductBrand } from "@/lib/catalog/brand";
import { verifyOsBridgeRequest } from "@/lib/os-bridge/auth";

const FIXED_PRODUCT_OPEN_UNTIL = "9999-12-31T23:59:59.000Z";
const CANONICAL_STOREFRONT_ORIGIN = "https://www.ninety-nine-vintage.store";

type UpsertedProductRow = {
  id: string;
  sale_type: string;
  status: string;
  participant_count?: number;
};

export async function POST(request: Request) {
  const rawBody = await request.text();
  const auth = verifyOsBridgeRequest(rawBody, request.headers, {
    method: request.method,
    url: request.url,
  });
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
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const adminAny = admin as any;
  const idempotencyKey = (request.headers.get("x-nnos-idempotency-key") ?? "").trim();
  if (idempotencyKey) {
    const { data: cached } = await adminAny
      .from("os_webhook_idempotency")
      .select("response_json")
      .eq("idempotency_key", idempotencyKey)
      .maybeSingle();
    if (cached?.response_json) {
      return NextResponse.json(cached.response_json);
    }
  }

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

  const normalizedBrand = normalizeProductBrand(String(body.brand ?? "기타") || "기타") ?? {
    brand: "기타",
    brandSlug: "etc",
  };
  const nowIso = new Date().toISOString();
  const closesAt =
    saleType === "fixed"
      ? FIXED_PRODUCT_OPEN_UNTIL
      : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const gender = ["남성", "여성", "공용"].includes(String(body.gender ?? "")) ? String(body.gender) : "공용";
  const category = String(body.category ?? "기타").trim() || "기타";
  const categoryId = typeof body.category_id === "string" && body.category_id.trim() ? body.category_id.trim() : null;
  const enhancedTitle = String(body.enhanced_title ?? title).trim().slice(0, 160);
  const sizeLabel = String(body.size_label ?? body.size ?? "").trim();
  const conditionGrade = String(body.condition_grade ?? "A").trim() || "A";
  const storageClass = body.storage_class === "large" ? "large" : "small";
  const aiCurationScore = Math.max(
    0,
    Math.min(100, Math.round(Number(body.ai_curation_score ?? 50) || 50)),
  );
  const rawFloor = Number(body.autonomous_floor_price_krw ?? 0);
  const autonomousFloorPriceKrw = Number.isFinite(rawFloor) && rawFloor > 0 ? Math.round(rawFloor) : null;
  const hashtags = Array.isArray(body.hashtags)
    ? body.hashtags.map((h) => String(h).trim()).filter(Boolean).slice(0, 8)
    : [];

  let product: UpsertedProductRow | null = null;

  // Prefer atomic DB RPC; fall back to lookup-or-update if migration not yet applied
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rpcRes = await (admin as any).rpc("upsert_os_bridge_product", {
    p_payload: {
      external_sku_id: externalSkuId,
      external_sku_code: externalSkuCode || null,
      title,
      enhanced_title: enhancedTitle,
      description,
      category,
      category_id: categoryId,
      gender,
      brand: normalizedBrand.brand,
      brand_slug: normalizedBrand.brandSlug,
      store_id: storeId,
      sale_type: saleType,
      price_krw: priceKrw,
      image_urls: imageUrls,
      closes_at: closesAt,
      size_label: sizeLabel,
      condition_grade: conditionGrade,
      storage_class: storageClass,
      ai_curation_score: aiCurationScore,
      autonomous_floor_price_krw: autonomousFloorPriceKrw,
      hashtags,
    },
  });

  if (!rpcRes.error && Array.isArray(rpcRes.data) && rpcRes.data[0]) {
    product = rpcRes.data[0] as UpsertedProductRow;
  } else if (!rpcRes.error && rpcRes.data && !Array.isArray(rpcRes.data)) {
    product = rpcRes.data as UpsertedProductRow;
  } else {
    // Safe non-clobbering lookup + conditional update/insert fallback (works even on partial index)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: existing } = await (admin.from("products") as any)
      .select("id, sale_type, status, participant_count")
      .eq("external_sku_id", externalSkuId)
      .maybeSingle();

    if (existing?.id) {
      const canUpdatePrice = existing.status === "active" && Number(existing.participant_count ?? 0) === 0;
      const patchPayload: Record<string, unknown> = {
        external_sku_code: externalSkuCode || null,
        title,
        enhanced_title: enhancedTitle,
        description,
        category,
        ...(categoryId ? { category_id: categoryId } : {}),
        gender,
        brand: normalizedBrand.brand,
        brand_slug: normalizedBrand.brandSlug,
        image_urls: imageUrls,
        thumbnail_urls: imageUrls,
        size_label: sizeLabel,
        condition_grade: conditionGrade,
        storage_class: storageClass,
        ai_curation_score: aiCurationScore,
        ...(autonomousFloorPriceKrw !== null ? { autonomous_floor_price_krw: autonomousFloorPriceKrw } : {}),
        hashtags,
      };
      if (canUpdatePrice) {
        patchPayload.starting_price = priceKrw;
        patchPayload.current_price = priceKrw;
        if (existing.sale_type === "fixed") {
          patchPayload.fixed_price = priceKrw;
        }
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data: updated, error: updateErr } = await (admin.from("products") as any)
        .update(patchPayload)
        .eq("id", existing.id)
        .select("id, sale_type, status")
        .single();
      if (updateErr || !updated) {
        return NextResponse.json(
          { ok: false, error: updateErr?.message ?? "product_update_failed" },
          { status: 500 },
        );
      }
      product = updated as UpsertedProductRow;
    } else {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data: inserted, error: insertErr } = await (admin.from("products") as any)
        .insert({
          external_sku_id: externalSkuId,
          external_sku_code: externalSkuCode || null,
          title,
          enhanced_title: enhancedTitle,
          description,
          category,
          category_id: categoryId,
          gender,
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
          size_label: sizeLabel,
          condition_grade: conditionGrade,
          storage_class: storageClass,
          ai_curation_score: aiCurationScore,
          autonomous_floor_price_krw: autonomousFloorPriceKrw,
          hashtags,
          ai_enhanced: true,
        })
        .select("id, sale_type, status")
        .single();
      if (insertErr || !inserted) {
        return NextResponse.json(
          { ok: false, error: insertErr?.message ?? "product_insert_failed" },
          { status: 500 },
        );
      }
      product = inserted as UpsertedProductRow;
    }
  }

  // Canonical product detail route in Next.js App Router is /auction/[id] for both fixed and auction items
  const remoteUrl = `${CANONICAL_STOREFRONT_ORIGIN}/auction/${product.id}`;
  const responseBody = {
    ok: true,
    verified: true,
    status: product.status === "active" ? "ACTIVE" : String(product.status).toUpperCase(),
    product_id: product.id,
    remote_listing_id: product.id,
    remote_url: remoteUrl,
    sale_type: product.sale_type,
  };

  if (idempotencyKey) {
    await adminAny.from("os_webhook_idempotency").upsert(
      {
        idempotency_key: idempotencyKey,
        endpoint: "/api/os/products",
        response_json: responseBody,
      },
      { onConflict: "idempotency_key" },
    );
  }

  return NextResponse.json(responseBody);
}
