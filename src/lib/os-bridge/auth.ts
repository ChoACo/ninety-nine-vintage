import crypto from "node:crypto";

const MAX_CLOCK_SKEW_SEC = 300;

export function getOsBridgeSecret(): string {
  return (
    process.env.OS_BRIDGE_HMAC_SECRET?.trim() ||
    process.env.OS_PULSE_HMAC_SECRET?.trim() ||
    ""
  );
}

export function verifyOsBridgeRequest(
  rawBody: string,
  headers: Headers,
  nowSec = Math.floor(Date.now() / 1000),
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
  let signedPayload = rawBody;
  if (tsRaw) {
    const ts = Number.parseInt(tsRaw, 10);
    if (!Number.isFinite(ts) || Math.abs(nowSec - ts) > MAX_CLOCK_SKEW_SEC) {
      return { ok: false, status: 401, error: "timestamp_out_of_window" };
    }
    signedPayload = `${ts}.${rawBody}`;
  }

  const expected = crypto
    .createHmac("sha256", secret)
    .update(signedPayload, "utf8")
    .digest("hex");
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(sig, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, status: 401, error: "invalid_signature" };
  }
  return { ok: true };
}

export async function emitOrderWebhookToOsServer(
  eventType: "ORDER_PAID" | "ORDER_CANCELLED" | "ORDER_REFUNDED",
  payload: Record<string, unknown>,
): Promise<boolean> {
  const baseUrl = process.env.OS_SERVER_WEBHOOK_URL?.trim() || "";
  const secret = getOsBridgeSecret();
  if (!baseUrl || !secret) return false;

  const body = JSON.stringify({
    event_type: eventType,
    ...payload,
  });
  const sig = crypto.createHmac("sha256", secret).update(body, "utf8").digest("hex");
  const target = baseUrl.endsWith("/webhooks/vintage")
    ? baseUrl
    : `${baseUrl.replace(/\/+$/u, "")}/api/v3/control-plane/webhooks/vintage`;

  try {
    const res = await fetch(target, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Vintage-Signature": sig,
      },
      body,
      signal: AbortSignal.timeout(5_000),
    });
    return res.ok;
  } catch {
    return false;
  }
}
