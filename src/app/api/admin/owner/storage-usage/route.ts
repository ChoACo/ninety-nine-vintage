import { getStorageUsageSummary } from "@/lib/multicloud/storageUsage";
import {
  authenticateOwnerAccessRequest,
  ownerAccessErrorResponse,
  ownerAccessJsonResponse,
} from "@/lib/ownerAccess/server";

export async function GET(request: Request) {
  try {
    await authenticateOwnerAccessRequest(request);
    const summary = await getStorageUsageSummary();
    return ownerAccessJsonResponse(summary as unknown as Record<string, unknown>);
  } catch (error) {
    const resp = ownerAccessErrorResponse(error);
    if (resp.status !== 500) return resp;
    return ownerAccessJsonResponse(
      { error: "storage_credentials_unavailable", message: "스토리지 연동 인증 키를 확인해 주세요" },
      503,
    );
  }
}
