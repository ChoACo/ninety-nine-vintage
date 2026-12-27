import { NextResponse } from "next/server";
import { createSupabaseServerClients } from "@/lib/supabase/server";
import { getOsBridgeSecret, verifyOsBridgeRequest } from "@/lib/os-bridge/auth";
import {
  validateIncomingPulse,
  verifyPulseSignature,
} from "@/lib/pulse/pulseContract";

export async function POST(request: Request) {
  const secret = getOsBridgeSecret();
  if (!secret) {
    return NextResponse.json(
      { ok: false, error: "pulse_secret_not_configured" },
      { status: 503 },
    );
  }

  const rawBody = await request.text();
  const signature = request.headers.get("x-nnos-signature");
  const bridgeCheck = verifyOsBridgeRequest(rawBody, request.headers, {
    method: request.method,
    url: request.url,
  });
  if (!bridgeCheck.ok && !verifyPulseSignature(rawBody, signature, secret)) {
    return NextResponse.json({ ok: false, error: "invalid_signature" }, { status: 401 });
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ ok: false, error: "invalid_json" }, { status: 400 });
  }

  const payload = validateIncomingPulse(parsed);
  if (!payload) {
    return NextResponse.json({ ok: false, error: "invalid_pulse_payload" }, { status: 400 });
  }

  try {
    const { admin } = createSupabaseServerClients();
    const { error } = await admin.from("storefront_activity_pulses").upsert(
      {
        idempotency_key: payload.idempotency_key,
        event_type: payload.event_type,
        channel_label: payload.channel_label,
        title: payload.title,
        brand: payload.brand ?? null,
        thumbnail_url: payload.thumbnail_url ?? null,
        price_krw: payload.price_krw ?? null,
        discount_pct: payload.discount_pct ?? null,
        product_id: payload.product_id ?? null,
      },
      { onConflict: "idempotency_key", ignoreDuplicates: true },
    );

    if (error) {
      return NextResponse.json(
        { ok: false, error: error.message ?? "pulse_persist_failed" },
        { status: 503 },
      );
    }
    return NextResponse.json({ ok: true, idempotency_key: payload.idempotency_key });
  } catch {
    return NextResponse.json({ ok: false, error: "pulse_storage_unavailable" }, { status: 503 });
  }
}
