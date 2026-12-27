import {
  authenticateOwnerAccessRequest,
  ownerAccessErrorResponse,
  ownerAccessJsonResponse,
} from "@/lib/ownerAccess/server";
import { flushPendingOsWebhookOutbox, getOsBridgeSecret } from "@/lib/os-bridge/auth";
import { readR2BucketName, readR2PublicDomain } from "@/lib/os-bridge/r2Presign";

export async function GET(request: Request) {
  try {
    const access = await authenticateOwnerAccessRequest(request);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const adminAny = access.admin as any;
    const { data: rows } = await adminAny
      .from("os_webhook_outbox")
      .select("id, event_type, status, attempt_count, last_error, created_at")
      .order("created_at", { ascending: false })
      .limit(20);

    const list = Array.isArray(rows) ? rows : [];
    const counts = { PENDING: 0, DELIVERED: 0, FAILED: 0 };
    for (const r of list) {
      const st = String(r.status ?? "");
      if (st === "PENDING" || st === "DELIVERED" || st === "FAILED") {
        counts[st] += 1;
      }
    }
    return ownerAccessJsonResponse({
      bridge: {
        hmacConfigured: Boolean(getOsBridgeSecret()),
        r2Configured: Boolean(
          process.env.R2_ACCOUNT_ID?.trim() && readR2BucketName() && readR2PublicDomain(),
        ),
        webhookUrlConfigured: Boolean(process.env.OS_SERVER_WEBHOOK_URL?.trim()),
      },
      outbox: { counts, recent: list },
    });
  } catch (error) {
    return ownerAccessErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const access = await authenticateOwnerAccessRequest(request);
    const flushed = await flushPendingOsWebhookOutbox(access.admin, 20);
    return ownerAccessJsonResponse({ ok: true, flushed });
  } catch (error) {
    return ownerAccessErrorResponse(error);
  }
}
