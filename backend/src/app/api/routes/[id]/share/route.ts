// src/app/api/routes/[id]/share/route.ts
// POST   /routes/:id/share — turn the route's share link on, award XP once per user per route
// DELETE /routes/:id/share — stop sharing: links sent so far stop working (owner only)
//
// The link is /TripDetail?id=…&s=<share_key> (lib/routes/share-link.ts). Both answer with the
// current key, so the client can build the next link.

import { NextRequest, NextResponse } from "next/server";
import { rawDb } from "@/lib/db/raw-client";
import { awardXp, XP_REWARDS } from "@/lib/xp/xp-service";
import { successResponse, errorResponse } from "@/lib/api/response";
import { authorizeRoute } from "@/lib/trip-collab/authorize";
import { shareKey } from "@/lib/routes/share-link";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    // The link opens the route to anyone who has it, so only the owner or a member may turn
    // it on, and only they earn the XP.
    const authz = await authorizeRoute(req, (await params).id, "member");
    if ("error" in authz) return authz.error;
    const { routeId } = authz;
    const auth = { id: authz.userId };

    const { rows: [route] } = await rawDb.query<{ share_version: number }>(
      `UPDATE routes SET link_shared = TRUE, share_count = COALESCE(share_count, 0) + 1
       WHERE id = $1 RETURNING share_version`,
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
      share_key:   shareKey(routeId, route.share_version),
      xp_awarded:  xpAwarded,
      xp:          xpResult,
    }));
  } catch (err) {
    console.error("[POST /api/routes/:id/share]", err);
    return NextResponse.json(errorResponse("Failed to share trip", "DB_ERROR"), { status: 500 });
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authz = await authorizeRoute(req, (await params).id, "owner");
    if ("error" in authz) return authz.error;
    // A new version changes the key, so every link sent so far stops working, even after
    // sharing is turned on again.
    const { rows: [route] } = await rawDb.query<{ share_version: number }>(
      `UPDATE routes SET link_shared = FALSE, share_version = share_version + 1
       WHERE id = $1 RETURNING share_version`,
      [authz.routeId]
    );
    return NextResponse.json(successResponse({
      shared:    false,
      share_key: shareKey(authz.routeId, route.share_version),
    }));
  } catch (err) {
    console.error("[DELETE /api/routes/:id/share]", err);
    return NextResponse.json(errorResponse("Failed to stop sharing", "DB_ERROR"), { status: 500 });
  }
}

export { OPTIONS } from "@/lib/api/cors";
