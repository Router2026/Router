import { NextRequest, NextResponse } from "next/server";
import { getRouteById, deleteRoute, updateRoute, canViewRoute, isRoutePerson, withShareKey, forOutsiders, frameFor } from "@/lib/routes/route-service";
import { syncRouteCredits } from "@/lib/ai-credits/contributions";
import { getUserFromRequest } from "@/lib/auth/tokens";
import { routeNameProblem } from "@/lib/routes/route-name";
import { successResponse, errorResponse } from "@/lib/api/response";
import { invalidatePublicTripsCache } from "@/lib/public-trips/feed-cache";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const route = await getRouteById(Number.parseInt(id));
    const viewer = await getUserFromRequest(req);
    // `s` is the key from a shared link (lib/routes/share-link.ts).
    const key = req.nextUrl.searchParams.get("s");
    // A private route answers 404 like a missing one, so ids can't be probed for existence.
    if (!route || !(await canViewRoute(route, viewer, key))) {
      return NextResponse.json(errorResponse("Route not found", "NOT_FOUND"), { status: 404 });
    }
    // The route's people get the link key so they can share; nobody else gets the version or the start point.
    const body = (await isRoutePerson(route, viewer)) ? withShareKey(frameFor(route, viewer?.id)) : forOutsiders(route);
    return NextResponse.json(successResponse(body));
  } catch (err) {
    console.error("[GET /api/routes/[id]]", err);
    return NextResponse.json(errorResponse("Failed to fetch route", "DB_ERROR"), { status: 500 });
  }
}

/**
 * Changing a route needs a signed-in owner (or an admin). Returns the route id, or the error
 * response to send.
 */
async function authorizeOwner(req: NextRequest, rawId: string): Promise<{ routeId: number; userId: number; ownerId: number | undefined } | { error: NextResponse }> {
  const auth = await getUserFromRequest(req);
  if (!auth) {
    return { error: NextResponse.json(errorResponse("Unauthorized", "AUTH_ERROR"), { status: 401 }) };
  }
  const routeId = Number.parseInt(rawId, 10);
  if (Number.isNaN(routeId)) {
    return { error: NextResponse.json(errorResponse("Invalid route id", "VALIDATION_ERROR"), { status: 400 }) };
  }
  const existing = await getRouteById(routeId);
  if (!existing) {
    return { error: NextResponse.json(errorResponse("Route not found", "NOT_FOUND"), { status: 404 }) };
  }
  if (!auth.is_admin && existing.user_id !== auth.id) {
    return { error: NextResponse.json(errorResponse("Forbidden", "FORBIDDEN"), { status: 403 }) };
  }
  return { routeId, userId: auth.id, ownerId: existing.user_id };
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const authz = await authorizeOwner(req, id);
    if ("error" in authz) return authz.error;

    await deleteRoute(authz.routeId);
    invalidatePublicTripsCache();
    await syncRouteCredits(authz.routeId, authz.ownerId); // credits given for it go back
    return NextResponse.json(successResponse({ deleted: true }));
  } catch (err) {
    console.error("[DELETE /api/routes/[id]]", err);
    return NextResponse.json(errorResponse("Failed to delete route", "DB_ERROR"), { status: 500 });
  }
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const authz = await authorizeOwner(req, id);
    if ("error" in authz) return authz.error;

    const body = await req.json();
    if (body?.name !== undefined) {
      const nameProblem = routeNameProblem(body.name);
      if (nameProblem) return NextResponse.json(errorResponse(nameProblem, "VALIDATION_ERROR"), { status: 400 });
      body.name = body.name.trim();
    }
    const updated = await updateRoute(authz.routeId, body);
    invalidatePublicTripsCache();
    return NextResponse.json(successResponse(withShareKey(frameFor(updated, authz.userId))));
  } catch (err) {
    console.error("[PATCH /api/routes/[id]]", err);
    return NextResponse.json(errorResponse("Failed to update route", "DB_ERROR"), { status: 500 });
  }
}


export { OPTIONS } from "@/lib/api/cors";
