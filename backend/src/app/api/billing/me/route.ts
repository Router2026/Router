// GET /api/billing/me — the signed-in user's plan and whether payments are on.
// While payments are off it answers { payments_enabled: false, plan: 'free', paid_features: [] }.
import { NextRequest, NextResponse } from "next/server";
import { getUserFromRequest } from "@/lib/auth/tokens";
import { getBillingStatus } from "@/lib/billing/entitlements";
import { successResponse, errorResponse } from "@/lib/api/response";

export async function GET(req: NextRequest) {
  try {
    const user = await getUserFromRequest(req);
    if (!user) return NextResponse.json(errorResponse("Unauthorized", "AUTH_ERROR"), { status: 401 });
    return NextResponse.json(successResponse(await getBillingStatus(Number(user.id))));
  } catch (err) {
    console.error("[GET /api/billing/me]", err);
    return NextResponse.json(errorResponse("Failed to load billing status", "SERVER_ERROR"), { status: 500 });
  }
}

export { OPTIONS } from "@/lib/api/cors";
