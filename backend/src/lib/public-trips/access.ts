// Who may see a community route and what hangs off it (comments, likes, ratings, photos):
// anyone once it's published; before that only its owner or an admin. Anyone else gets the
// same 404 as a missing id, so unpublished routes can't be read or probed by id.

import { NextResponse } from "next/server";
import { rawDb } from "@/lib/db/raw-client";
import { errorResponse } from "@/lib/api/response";

export async function canSeePublicTrip(
  routeId: number,
  viewer: { id: number; is_admin?: boolean } | null,
): Promise<boolean> {
  const { rows } = await rawDb.query(`SELECT user_id, is_public FROM routes WHERE id = $1`, [routeId]);
  const route = rows[0] as { user_id: number | null; is_public: boolean | null } | undefined;
  if (!route) return false;
  if (route.is_public) return true;
  return !!viewer && (!!viewer.is_admin || viewer.id === route.user_id);
}

export function publicTripNotFound(): NextResponse {
  return NextResponse.json(errorResponse("Trip not found", "NOT_FOUND"), { status: 404 });
}
