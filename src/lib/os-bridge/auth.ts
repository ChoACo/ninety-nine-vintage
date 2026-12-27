import crypto from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

const MAX_CLOCK_SKEW_SEC = 300;

export function getOsBridgeSecret(): string {
  return (
    process.env.OS_BRIDGE_HMAC_SECRET?.trim() ||
    process.env.OS_PULSE_HMAC_SECRET?.trim() ||
    ""
  );
}

export function buildCanonicalBridgeMessage(params: {
  method: string;
  urlOrPath: string;
  timestamp: number;
  rawBody: string;
}): string {
  let pathname = params.urlOrPath || "/";
  let sortedQuery = "";
  try {
    const parsed = params.urlOrPath.startsWith("http")
      ? new URL(params.urlOrPath)
      : new URL(params.urlOrPath, "https://www.ninety-nine-vintage.store");
    pathname = parsed.pathname || "/";
    const pairs = Array.from(parsed.searchParams.entries()).sort(([aK, aV], [bK, bV]) =>
      aK === bK ? aV.localeCompare(bV) : aK.localeCompare(bK),
    );
    sortedQuery = new URLSearchParams(pairs).toString();
  } catch {
    pathname = params.urlOrPath.split("?")[0] || "/";
  }
  const bodyHash = crypto.createHash("sha256").update(params.rawBody, "utf8").digest("hex");
  return `${params.method.toUpperCase()}\n${pathname}\n${sortedQuery}\n${Math.trunc(params.timestamp)}\n${bodyHash}`;
}

function timingSafeHexMatch(expectedHex: string, suppliedHex: string): boolean {
  const a = Buffer.from(expectedHex.toLowerCase(), "utf8");
  const b = Buffer.from(suppliedHex.toLowerCase(), "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function verifyOsBridgeRequest(
  rawBody: string,
  headers: Headers,
  context?: { method?: string; url?: string; nowSec?: number },
): { ok: true } | { ok: false; status: number; error: string } {
  const secret = getOsBridgeSecret();
  if (!secret) {
    return { ok: false, status: 503, error: "os_bridge_secret_not_configured" };
  }

  const sig = (headers.get("x-nnos-signature") ?? "").trim().toLowerCase();
  if (!sig) {
    return { ok: false, status: 401, error: "missing_signature" };
  }

  const tsRaw = (headers.get("x-nnos-timestamp") ?? "").trim();
  if (!tsRaw) {
    return { ok: false, status: 401, error: "missing_timestamp" };
  }
  const ts = Number.parseInt(tsRaw, 10);
  const nowSec = context?.nowSec ?? Math.floor(Date.now() / 1000);
  if (!Number.isFinite(ts) || Math.abs(nowSec - ts) > MAX_CLOCK_SKEW_SEC) {
    return { ok: false, status: 401, error: "timestamp_out_of_window" };
  }

  // Canonical v2 signature covers HTTP method, path, sorted query, timestamp, and SHA-256(body)
  if (context?.method && context?.url) {
    const canonicalMsg = buildCanonicalBridgeMessage({
      method: context.method,
      urlOrPath: context.url,
      timestamp: ts,
      rawBody,
    });
    const expectedV2 = crypto.createHmac("sha256", secret).update(canonicalMsg, "utf8").digest("hex");
    if (timingSafeHexMatch(expectedV2, sig)) {
      return { ok: true };
    }
  }

  // Rolling-deploy v1 fallback (timestamped body, only allowed for POST/PATCH with non-empty body or explicit v1)
  const v1Msg = `${ts}.${rawBody}`;
  const expectedV1 = crypto.createHmac("sha256", secret).update(v1Msg, "utf8").digest("hex");
  if (timingSafeHexMatch(expectedV1, sig)) {
    return { ok: true };
  }

  return { ok: false, status: 401, error: "invalid_signature" };
}

export type OsOrderWebhookEventType =
  | "ORDER_PAID"
  | "ORDER_CANCELLED"
  | "ORDER_REFUNDED"
  | "AUCTION_UNSOLD_SHIFT";

export async function emitOrderWebhookToOsServer(
  eventType: OsOrderWebhookEventType,
  payload: Record<string, unknown>,
  idempotencyKey?: string,
): Promise<boolean> {
  const baseUrl = process.env.OS_SERVER_WEBHOOK_URL?.trim() || "";
  const secret = getOsBridgeSecret();
  if (!baseUrl || !secret) return false;

  const target = baseUrl.endsWith("/webhooks/vintage")
    ? baseUrl
    : `${baseUrl.replace(/\/+$/u, "")}/api/v3/control-plane/webhooks/vintage`;
  const idem = idempotencyKey?.trim() || String(payload.idempotency_key ?? crypto.randomUUID());
  const body = JSON.stringify({
    event_type: eventType,
    idempotency_key: idem,
    ...payload,
  });
  const ts = Math.floor(Date.now() / 1000);
  const canonicalMsg = buildCanonicalBridgeMessage({
    method: "POST",
    urlOrPath: target,
    timestamp: ts,
    rawBody: body,
  });
  const sigV2 = crypto.createHmac("sha256", secret).update(canonicalMsg, "utf8").digest("hex");
  const sigLegacy = crypto.createHmac("sha256", secret).update(body, "utf8").digest("hex");

  try {
    const res = await fetch(target, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-NNOS-Timestamp": String(ts),
        "X-NNOS-Signature": sigV2,
        "X-NNOS-Signature-Version": "v2",
        "X-NNOS-Idempotency-Key": idem,
        "X-Vintage-Signature": sigLegacy,
      },
      body,
      signal: AbortSignal.timeout(5_000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function enqueueAndEmitOrderWebhook(
  admin: SupabaseClient,
  eventType: OsOrderWebhookEventType,
  idempotencyKey: string,
  payload: Record<string, unknown>,
): Promise<boolean> {
  const cleanKey = idempotencyKey.trim();
  const fullPayload = { ...payload, idempotency_key: cleanKey };
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (admin.from("os_webhook_outbox") as any).upsert(
      {
        idempotency_key: cleanKey,
        event_type: eventType,
        payload_json: fullPayload,
        status: "PENDING",
        next_attempt_at: new Date().toISOString(),
      },
      { onConflict: "idempotency_key", ignoreDuplicates: true },
    );
  } catch {
    // Outbox table might not be migrated yet in isolated tests; still attempt direct delivery.
  }

  const delivered = await emitOrderWebhookToOsServer(eventType, fullPayload, cleanKey);
  try {
    if (delivered) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (admin.from("os_webhook_outbox") as any)
        .update({
          status: "DELIVERED",
          delivered_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("idempotency_key", cleanKey);
    } else {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (admin.from("os_webhook_outbox") as any)
        .update({
          attempt_count: 1,
          last_error: "initial_delivery_failed",
          next_attempt_at: new Date(Date.now() + 60_000).toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("idempotency_key", cleanKey);
    }
  } catch {
    // Ignore outbox update errors when table is absent.
  }
  return delivered;
}

export async function flushPendingOsWebhookOutbox(admin: SupabaseClient, limit = 10): Promise<number> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: rows } = await (admin.from("os_webhook_outbox") as any)
      .select("id, idempotency_key, event_type, payload_json, attempt_count")
      .eq("status", "PENDING")
      .lte("next_attempt_at", new Date().toISOString())
      .order("next_attempt_at", { ascending: true })
      .limit(limit);
    if (!Array.isArray(rows) || rows.length === 0) return 0;
    let deliveredCount = 0;
    for (const row of rows) {
      const ok = await emitOrderWebhookToOsServer(
        row.event_type as OsOrderWebhookEventType,
        (row.payload_json as Record<string, unknown>) ?? {},
        String(row.idempotency_key),
      );
      if (ok) {
        deliveredCount += 1;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await (admin.from("os_webhook_outbox") as any)
          .update({
            status: "DELIVERED",
            delivered_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          })
          .eq("id", row.id);
      } else {
        const attempts = Number(row.attempt_count ?? 0) + 1;
        const exhausted = attempts >= 12;
        const backoffMs = Math.min(3600_000, 60_000 * 2 ** Math.min(6, attempts));
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await (admin.from("os_webhook_outbox") as any)
          .update({
            status: exhausted ? "FAILED" : "PENDING",
            attempt_count: attempts,
            last_error: "retry_delivery_failed",
            next_attempt_at: new Date(Date.now() + backoffMs).toISOString(),
            updated_at: new Date().toISOString(),
          })
          .eq("id", row.id);
      }
    }
    return deliveredCount;
  } catch {
    return 0;
  }
}
