// POST /api/admin/locations/bulk  { places: [{ name, latitude, longitude, category, difficulty?,
//   description?, googlePlaceId?, coordsVerified? }] }
// → { created: [{ index, id, name }], skipped: [{ index, name, existingId, existingName }] }
//
// The admin "import from links" screen: places go straight onto the map (approved). Admin only.

import { NextRequest, NextResponse } from "next/server";
import { getUserFromRequest } from "@/lib/auth/tokens";
import { successResponse, errorResponse } from "@/lib/api/response";
import { createPlaces, parseNewPlaces } from "@/lib/place-link/bulk-create";
import { rawDb } from "@/lib/db/raw-client";

export async function POST(req: NextRequest) {
  const auth = await getUserFromRequest(req);
  if (!auth?.is_admin) {
    return NextResponse.json(errorResponse("Unauthorized", "AUTH_ERROR"), { status: 401 });
  }

  const places = parseNewPlaces(await req.json().catch(() => null));
  if (typeof places === "string") {
    return NextResponse.json(errorResponse(places, "VALIDATION_ERROR"), { status: 400 });
  }

  try {
    const { rows } = await rawDb.query<{ username: string | null }>(`SELECT username FROM users WHERE id = $1`, [auth.id]);
    const result = await createPlaces(places, rows[0]?.username ?? null);
    return NextResponse.json(successResponse(result), { status: result.created.length ? 201 : 200 });
  } catch (err) {
    console.error("[POST /api/admin/locations/bulk]", err);
    return NextResponse.json(errorResponse("Failed to create places", "DB_ERROR"), { status: 500 });
  }
}

export { OPTIONS } from "@/lib/api/cors";
