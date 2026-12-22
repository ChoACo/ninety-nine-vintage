import { NextResponse } from "next/server";
import { getOsBridgeSecret, verifyOsBridgeRequest } from "@/lib/os-bridge/auth";

export async function GET(request: Request) {
  const auth = verifyOsBridgeRequest("", request.headers);
  if (!auth.ok) {
    return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
  }
  return NextResponse.json({
    ok: true,
    bridge: "os-v3",
    hmac_configured: Boolean(getOsBridgeSecret()),
    r2_configured: Boolean(
      process.env.R2_ACCOUNT_ID && process.env.R2_BUCKET_NAME && process.env.R2_PUBLIC_URL_DOMAIN,
    ),
    server_time: new Date().toISOString(),
  });
}
