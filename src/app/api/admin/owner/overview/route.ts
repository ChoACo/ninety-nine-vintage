import {
  authenticateOwnerAccessRequest,
  ownerAccessErrorResponse,
  ownerAccessJsonResponse,
} from "@/lib/ownerAccess/server";

export async function GET(request: Request) {
  try {
    const access = await authenticateOwnerAccessRequest(request);
    const [{ data: stores, error: storeError }, { data: orders }, { count: auditCount }] = await Promise.all([
      access.admin.from("stores").select("id, name, slug, description, operator_id, is_active").order("name"),
      access.admin.from("commerce_orders").select("id, status, total, created_at").order("created_at", { ascending: false }).limit(100),
      access.admin.from("security_activity_logs").select("id", { count: "exact", head: true }),
    ]);
    if (storeError) return ownerAccessJsonResponse({ error: "owner_overview_unavailable" }, 503);
    return ownerAccessJsonResponse({ stores: stores ?? [], orders: orders ?? [], auditCount: auditCount ?? 0 });
  } catch (error) {
    return ownerAccessErrorResponse(error);
  }
}
