// src/app/api/routes/[id]/share/route.ts
// POST /routes/:id/share — mark route as shared, award XP once per user per route

import { NextRequest, NextResponse } from "next/server";
import { rawDb } from "@/lib/db/raw-client";
import { awardXp, XP_REWARDS } from "@/lib/xp/xp-service";
import { successResponse, errorResponse } from "@/lib/api/response";
import { authorizeRoute } from "@/lib/trip-collab/authorize";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    // Sharing opens the route to anyone with the link (see canViewRoute), so only the owner
    // or a member may do it — and only they earn the XP.
    const authz = await authorizeRoute(req, (await params).id, "member");
    if ("error" in authz) return authz.error;
    const { routeId } = authz;
    const auth = { id: authz.userId };

    // Increment share_count on route
    await rawDb.query(
      `UPDATE routes SET share_count = COALESCE(share_count, 0) + 1 WHERE id = $1`,
      [routeId]
    );

    // Award XP only once per user-route pair
    const { rows } = await rawDb.query(
      `INSERT INTO trip_shares (user_id, route_id)
       VALUES ($1, $2)
       ON CONFLICT (user_id, route_id) DO NOTHING
       RETURNING id`,
      [auth.id, routeId]
    );

    const xpAwarded = rows.length > 0;
    let xpResult = null;
    if (xpAwarded) {
      xpResult = await awardXp(auth.id, XP_REWARDS.TRIP_SHARED);
    }

    return NextResponse.json(successResponse({
      shared:      true,
      xp_awarded:  xpAwarded,
      xp:          xpResult,
    }));
  } catch (err) {
    console.error("[POST /api/routes/:id/share]", err);
    return NextResponse.json(errorResponse("Failed to share trip", "DB_ERROR"), { status: 500 });
  }
}

export { OPTIONS } from "@/lib/api/cors";
