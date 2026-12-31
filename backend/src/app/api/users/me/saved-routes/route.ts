// GET /users/me/saved-routes — the community routes the user saved, newest save first.

import { NextRequest, NextResponse } from "next/server";
import { successResponse, errorResponse } from "@/lib/api/response";
import { getUserFromRequest } from "@/lib/auth/tokens";
import { allPublicRoutes } from "@/lib/public-trips/route-feed";
import { getSavedRouteIds } from "@/lib/public-trips/route-social-service";

export async function GET(req: NextRequest) {
  try {
    const user = await getUserFromRequest(req);
    if (!user) return NextResponse.json(errorResponse("Unauthorized", "AUTH_ERROR"), { status: 401 });
    const [ids, all] = await Promise.all([getSavedRouteIds(user.id), allPublicRoutes()]);
    const byId = new Map(all.map((t) => [t.id, t]));
    return NextResponse.json(successResponse(ids.flatMap((id) => byId.get(id) ?? [])));
  } catch (err) {
    console.error("[GET /api/users/me/saved-routes]", err);
    return NextResponse.json(errorResponse("Failed", "DB_ERROR"), { status: 500 });
  }
}

export { OPTIONS } from "@/lib/api/cors";
