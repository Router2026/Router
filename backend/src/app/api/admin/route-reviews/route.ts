// GET   /admin/route-reviews?list=pending|reviewed
// PATCH /admin/route-reviews { route_id, action: "approve" | "reject", note? }

import { NextRequest, NextResponse } from "next/server";
import { successResponse, errorResponse } from "@/lib/api/response";
import { getUserFromRequest } from "@/lib/auth/tokens";
import { listRoutesToReview, reviewRoute } from "@/lib/public-trips/route-review";

const denied = () => NextResponse.json(errorResponse("Unauthorized", "UNAUTHORIZED"), { status: 401 });

export async function GET(req: NextRequest) {
  try {
    if (!(await getUserFromRequest(req))?.is_admin) return denied();
    return NextResponse.json(successResponse(await listRoutesToReview(req.nextUrl.searchParams.get("list") === "reviewed" ? "reviewed" : "pending")));
  } catch (err) {
    console.error("[GET /api/admin/route-reviews]", err);
    return NextResponse.json(errorResponse("Failed", "DB_ERROR"), { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const admin = await getUserFromRequest(req);
    if (!admin?.is_admin) return denied();
    const body = await req.json().catch(() => null);
    if (!Number.isInteger(body?.route_id) || !["approve", "reject"].includes(body?.action)) {
      return NextResponse.json(errorResponse("route_id and action are required", "VALIDATION_ERROR"), { status: 400 });
    }
    const note = typeof body.note === "string" ? body.note.trim().slice(0, 120) : "";
    if (!(await reviewRoute(body.route_id, admin.id, body.action === "approve", note))) {
      return NextResponse.json(errorResponse("Route not found", "NOT_FOUND"), { status: 404 });
    }
    return NextResponse.json(successResponse({ ok: true }));
  } catch (err) {
    console.error("[PATCH /api/admin/route-reviews]", err);
    return NextResponse.json(errorResponse("Failed", "DB_ERROR"), { status: 500 });
  }
}

export { OPTIONS } from "@/lib/api/cors";
