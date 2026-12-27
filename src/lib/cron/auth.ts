import "server-only";
import crypto from "node:crypto";

export function verifyCronBearer(
  authHeader: string | null,
): { ok: true } | { ok: false; status: number; error: string } {
  const secret = process.env.CRON_SECRET?.trim() ?? "";
  if (!secret) {
    return { ok: false, status: 503, error: "cron_secret_not_configured" };
  }
  const expected = Buffer.from(`Bearer ${secret}`, "utf8");
  const supplied = Buffer.from((authHeader ?? "").trim(), "utf8");
  if (expected.length !== supplied.length || !crypto.timingSafeEqual(expected, supplied)) {
    return { ok: false, status: 401, error: "Unauthorized" };
  }
  return { ok: true };
}
