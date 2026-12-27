import {
  authenticateOwnerAccessRequest,
  ownerAccessErrorResponse,
  ownerAccessJsonResponse,
} from "@/lib/ownerAccess/server";

// Hidden test-member shipping bypassed the canonical order and fulfillment
// state machine. It remains deliberately retired rather than providing a
// second write path into shipment state.
export async function POST(request: Request) {
  try {
    await authenticateOwnerAccessRequest(request);
    return ownerAccessJsonResponse({ error: "test_member_shipping_retired" }, 410);
  } catch (error) {
    return ownerAccessErrorResponse(error);
  }
}

export async function PATCH(request: Request) {
  try {
    await authenticateOwnerAccessRequest(request);
    return ownerAccessJsonResponse({ error: "test_member_shipping_retired" }, 410);
  } catch (error) {
    return ownerAccessErrorResponse(error);
  }
}
