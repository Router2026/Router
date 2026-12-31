// PUT / DELETE /trips/public/:id/save — keep a community route in the user's saved routes, or drop it.

import { NextRequest, NextResponse } from "next/server";
import { successResponse, errorResponse } from "@/lib/api/response";
import { getUserFromRequest } from "@/lib/auth/tokens";
import { invalidatePublicTripsCache } from "@/lib/public-trips/feed-cache";
import { setRouteSaved } from "@/lib/public-trips/route-social-service";

type Ctx = { params: Promise<{ id: string }> };

async function save(req: NextRequest, { params }: Ctx, saved: boolean) {
  try {
    const user = await getUserFromRequest(req);
    if (!user) return NextResponse.json(errorResponse("Unauthorized", "AUTH_ERROR"), { status: 401 });
    const { id } = await params;
    if (!/^\d{1,9}$/.test(id)) return NextResponse.json(errorResponse("Invalid id", "VALIDATION_ERROR"), { status: 400 });
    const result = await setRouteSaved(Number(id), user.id, saved);
    if (!result) return NextResponse.json(errorResponse("Route not found", "NOT_FOUND"), { status: 404 });
    invalidatePublicTripsCache();
    return NextResponse.json(successResponse(result));
  } catch (err) {
    console.error("[/api/trips/public/:id/save]", err);
    return NextResponse.json(errorResponse("Failed", "DB_ERROR"), { status: 500 });
  }
}

export const PUT = (req: NextRequest, ctx: Ctx) => save(req, ctx, true);
export const DELETE = (req: NextRequest, ctx: Ctx) => save(req, ctx, false);
export { OPTIONS } from "@/lib/api/cors";
