// GET   /api/users/me/ui-state — which one-time screens this account already saw
// PATCH /api/users/me/ui-state — { tour_done_at?: ISO | null, install_dismissed_at?: ISO | null }

import { NextRequest, NextResponse } from "next/server";
import { getUserFromRequest } from "@/lib/auth/tokens";
import { successResponse, errorResponse } from "@/lib/api/response";
import { getUiState, parseUiStatePatch, updateUiState } from "@/lib/users/ui-state";

export async function GET(req: NextRequest) {
  const auth = await getUserFromRequest(req);
  if (!auth) return NextResponse.json(errorResponse("Unauthorized", "AUTH_ERROR"), { status: 401 });
  try {
    return NextResponse.json(successResponse(await getUiState(auth.id)), { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[GET /api/users/me/ui-state]", err);
    return NextResponse.json(errorResponse("Failed to read UI state", "DB_ERROR"), { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await getUserFromRequest(req);
  if (!auth) return NextResponse.json(errorResponse("Unauthorized", "AUTH_ERROR"), { status: 401 });
  const patch = parseUiStatePatch(await req.json().catch(() => null));
  if (!patch) return NextResponse.json(errorResponse("No valid UI state fields", "VALIDATION_ERROR"), { status: 400 });
  try {
    return NextResponse.json(successResponse(await updateUiState(auth.id, patch)));
  } catch (err) {
    console.error("[PATCH /api/users/me/ui-state]", err);
    return NextResponse.json(errorResponse("Failed to save UI state", "DB_ERROR"), { status: 500 });
  }
}

export { OPTIONS } from "@/lib/api/cors";
