// POST /routes/:id/duplicate — the owner gets a private copy to change.

import { NextRequest, NextResponse } from "next/server";
import { successResponse, errorResponse } from "@/lib/api/response";
import { authorizeRoute } from "@/lib/trip-collab/authorize";
import { duplicateRoute, frameFor, getRouteById, withShareKey } from "@/lib/routes/route-service";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const authz = await authorizeRoute(req, (await params).id, "owner");
    if ("error" in authz) return authz.error;
    const route = await getRouteById(authz.routeId);
    if (!route) return NextResponse.json(errorResponse("Route not found", "NOT_FOUND"), { status: 404 });
    const copy = await duplicateRoute(route, authz.userId);
    return NextResponse.json(successResponse(withShareKey(frameFor(copy, authz.userId))), { status: 201 });
  } catch (err) {
    console.error("[POST /api/routes/:id/duplicate]", err);
    return NextResponse.json(errorResponse("Failed to copy route", "DB_ERROR"), { status: 500 });
  }
}

export { OPTIONS } from "@/lib/api/cors";
