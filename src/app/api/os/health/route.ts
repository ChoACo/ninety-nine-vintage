import { NextResponse } from "next/server";
import { createSupabaseServerClients } from "@/lib/supabase/server";
import { flushPendingOsWebhookOutbox, getOsBridgeSecret, verifyOsBridgeRequest } from "@/lib/os-bridge/auth";
import { readR2BucketName, readR2PublicDomain } from "@/lib/os-bridge/r2Presign";

export async function GET(request: Request) {
  const auth = verifyOsBridgeRequest("", request.headers, {
    method: request.method,
    url: request.url,
  });
  if (!auth.ok) {
    return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
  }
  let outboxFlushed = 0;
  try {
    const { admin } = createSupabaseServerClients();
    outboxFlushed = await flushPendingOsWebhookOutbox(admin, 10);
  } catch {
    // Non-blocking opportunistic outbox flush.
  }
  return NextResponse.json({
    ok: true,
    bridge: "os-v3",
    hmac_configured: Boolean(getOsBridgeSecret()),
    r2_configured: Boolean(
      process.env.R2_ACCOUNT_ID?.trim() && readR2BucketName() && readR2PublicDomain(),
    ),
    outbox_flushed: outboxFlushed,
    server_time: new Date().toISOString(),
  });
}
