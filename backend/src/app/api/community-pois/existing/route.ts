// POST /api/community-pois/existing  { latitude, longitude, name? }
// → places and pending submissions that may be the same as the one being added.
//
// For points picked on the map or by GPS in the add-a-place form (a pasted link gets this list
// from resolve-link). Database only, no Google call. POST so the name stays out of URLs and logs.

import { NextRequest, NextResponse } from "next/server";
import { getUserFromRequest } from "@/lib/auth/tokens";
import { successResponse, errorResponse } from "@/lib/api/response";
import { findExistingPlaces } from "@/lib/place-link/duplicates";

export async function POST(req: NextRequest) {
  const user = await getUserFromRequest(req);
  if (!user) {
    return NextResponse.json(errorResponse("יש להתחבר", "AUTH_ERROR"), { status: 401 });
  }

  const body = await req.json().catch(() => null) as { latitude?: unknown; longitude?: unknown; name?: unknown } | null;
  const latitude = Number(body?.latitude);
  const longitude = Number(body?.longitude);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
    return NextResponse.json(errorResponse("latitude and longitude are required", "VALIDATION_ERROR"), { status: 400 });
  }
  const name = typeof body?.name === "string" && body.name.trim() ? body.name.trim().slice(0, 120) : null;

  try {
    return NextResponse.json(successResponse(await findExistingPlaces({ latitude, longitude }, name, null)));
  } catch (err) {
    console.error("[POST /api/community-pois/existing]", err);
    return NextResponse.json(errorResponse("Failed to check existing places", "DB_ERROR"), { status: 500 });
  }
}

export { OPTIONS } from "@/lib/api/cors";
