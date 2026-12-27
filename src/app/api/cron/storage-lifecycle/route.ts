import "server-only";
import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { verifyCronBearer } from "@/lib/cron/auth";
import {
  cleanupExpiredStorageRecords,
  type ExpiredStorageRecord,
} from "@/lib/multicloud/cleanup";
import { getConfiguredStorageAdapters } from "@/lib/multicloud/factory";

export async function GET(request: Request) {
  const auth = verifyCronBearer(request.headers.get("authorization"));
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !supabaseKey) {
    return NextResponse.json({ error: "Supabase configuration missing" }, { status: 500 });
  }

  const supabase = createClient(supabaseUrl, supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  try {
    // Expired locator rows are scanned in bounded batches. Physical objects must
    // be deleted before their locator so failures remain observable and retryable.
    const nowIso = new Date().toISOString();
    const ninetyDaysAgo = new Date(Date.now() - 90 * 86_400_000).toISOString();
    const { data: expiredRecords, error: expiredError } = await supabase
      .from("multi_provider_records")
      .select("id,storage_provider_id,storage_key")
      .or(`expires_at.lt.${nowIso},and(expires_at.is.null,created_at.lt.${ninetyDaysAgo})`)
      .limit(100);

    if (expiredError) {
      throw new Error(`Failed to fetch expired records: ${expiredError.message}`);
    }

    const records = (expiredRecords ?? []) as ExpiredStorageRecord[];
    const adapters = getConfiguredStorageAdapters(supabase);
    const report = await cleanupExpiredStorageRecords(
      records,
      adapters,
      async (id) => {
        const { error: deleteError } = await supabase
        .from("multi_provider_records")
        .delete()
        .eq("id", id);
        if (deleteError) throw new Error(`locator_delete_failed: ${deleteError.message}`);
      },
    );

    // Q67: 45-day post-sold high-res media archival pass (physically delete non-kept high-res objects)
    const fortyFiveDaysAgo = new Date(Date.now() - 45 * 86_400_000).toISOString();
    let archivedSoldMediaCount = 0;
    let deletedHighResObjects = 0;
    const { data: oldSoldRows, error: oldSoldError } = await supabase
      .from("products")
      .select("id,image_urls,thumbnail_urls")
      .eq("status", "closed")
      .lt("sale_completed_at", fortyFiveDaysAgo)
      .is("high_res_archived_at", null)
      .limit(100);

    if (oldSoldError) {
      throw new Error(`Failed to fetch old sold products: ${oldSoldError.message}`);
    }

    const r2Adapter = adapters.get("r2");
    const sbAdapter = adapters.get("supabase");
    const r2Domain = (
      process.env.R2_PUBLIC_DOMAIN ||
      process.env.NEXT_PUBLIC_R2_PUBLIC_URL ||
      process.env.CLOUDFLARE_R2_PUBLIC_URL ||
      process.env.R2_PUBLIC_BASE_URL ||
      ""
    )
      .trim()
      .replace(/^https?:\/\//u, "")
      .replace(/\/.*$/u, "");
    const r2PublicBase = r2Domain ? `https://${r2Domain}` : "";

    for (const row of Array.isArray(oldSoldRows) ? oldSoldRows : []) {
      const imgs = Array.isArray(row.image_urls) ? (row.image_urls as string[]) : [];
      const thumbs = Array.isArray(row.thumbnail_urls) ? (row.thumbnail_urls as string[]) : [];
      const kept = (thumbs.length > 0 ? thumbs.slice(0, 1) : imgs.slice(0, 1)).filter(Boolean);
      const keptSet = new Set(kept);
      const toRemove = imgs.filter((u) => typeof u === "string" && u.length > 0 && !keptSet.has(u));

      let allDeleted = true;
      for (const url of toRemove) {
        try {
          if (r2Adapter && r2PublicBase && url.startsWith(r2PublicBase + "/")) {
            const key = decodeURIComponent(url.slice(r2PublicBase.length + 1).split("?")[0] ?? "");
            if (key) {
              await r2Adapter.delete(key);
              deletedHighResObjects += 1;
            }
          } else if (sbAdapter && url.includes("/storage/v1/object/public/product-images/")) {
            const key = decodeURIComponent(
              url.split("/storage/v1/object/public/product-images/")[1]?.split("?")[0] ?? "",
            );
            if (key) {
              await sbAdapter.delete(key);
              deletedHighResObjects += 1;
            }
          }
        } catch {
          allDeleted = false;
        }
      }

      if (!allDeleted) continue;
      const { error: archErr } = await supabase
        .from("products")
        .update({
          image_urls: kept,
          high_res_archived_at: nowIso,
        })
        .eq("id", row.id);
      if (!archErr) archivedSoldMediaCount += 1;
    }

    return NextResponse.json({
      success: report.failed.length === 0,
      scannedExpired: report.scanned,
      deletedExpired: report.deleted,
      archivedSoldMediaCount,
      deletedHighResObjects,
      failures: report.failed,
      timestamp: new Date().toISOString(),
    }, { status: report.failed.length === 0 ? 200 : 503 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Internal server error";
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
