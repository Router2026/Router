// PATCH /api/admin/locations/difficulty  { ids: number[], difficulty: string | null }
// Sets the difficulty of many places at once (null = not rated). Admin only.

import { NextRequest, NextResponse, after } from "next/server";
import { embedPlaces } from "@/lib/embeddings/embed-places";
import { getUserFromRequest } from "@/lib/auth/tokens";
import { successResponse, errorResponse } from "@/lib/api/response";
import { setDifficultyBulk } from "@/lib/locations/location-service";
import { isDifficulty } from "@/lib/locations/difficulty";

const MAX_IDS = 500;

export async function PATCH(req: NextRequest) {
  const auth = await getUserFromRequest(req);
  if (!auth?.is_admin) {
    return NextResponse.json(errorResponse("Unauthorized", "AUTH_ERROR"), { status: 401 });
  }

  const body = await req.json().catch(() => null) as { ids?: unknown; difficulty?: unknown } | null;
  const ids = Array.isArray(body?.ids) ? body.ids : [];
  const validIds = ids.length > 0 && ids.length <= MAX_IDS && ids.every(id => Number.isInteger(id) && (id as number) > 0);
  const difficulty = body?.difficulty ?? null;
  if (!validIds || (difficulty !== null && !isDifficulty(difficulty))) {
    return NextResponse.json(
      errorResponse(`ids (1–${MAX_IDS} place ids) and a valid difficulty or null are required`, "VALIDATION_ERROR"),
      { status: 400 },
    );
  }

  try {
    const updated = await setDifficultyBulk(ids as number[], difficulty);
    after(() => embedPlaces(ids as number[])); // difficulty is part of the search text
    return NextResponse.json(successResponse({ updated }));
  } catch (err) {
    console.error("[PATCH /api/admin/locations/difficulty]", err);
    return NextResponse.json(errorResponse("Failed to update difficulty", "DB_ERROR"), { status: 500 });
  }
}

export { OPTIONS } from "@/lib/api/cors";
