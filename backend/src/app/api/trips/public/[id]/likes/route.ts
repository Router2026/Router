/* eslint-disable @typescript-eslint/no-explicit-any */
// src/app/api/trips/public/[id]/likes/route.ts
// POST /trips/public/:id/likes — toggle like (authenticated)
// GET  /trips/public/:id/likes — get like status

import { NextRequest, NextResponse } from "next/server";
import { getUserFromRequest } from "@/lib/auth/tokens";
import { canSeePublicTrip, publicTripNotFound } from "@/lib/public-trips/access";
import { successResponse, errorResponse } from "@/lib/api/response";
import { toggleRouteLike, getRouteLikeStatus } from "@/lib/public-trips/route-social-service";

type Params = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Params) {
  try {
    const { id } = await params;
    const routeId = Number.parseInt(id, 10);
    if (Number.isNaN(routeId)) return NextResponse.json(errorResponse("Invalid id", "VALIDATION_ERROR"), { status: 400 });

    const auth = await getUserFromRequest(req).catch(() => null);
    // Unpublished: only its owner or an admin (see canSeePublicTrip).
    if (!(await canSeePublicTrip(routeId, auth))) return publicTripNotFound();
    const result = await getRouteLikeStatus(routeId, auth?.id ?? null);
    return NextResponse.json(successResponse(result));
  } catch (err) {
    console.error("[GET /trips/public/:id/likes]", err);
    return NextResponse.json(errorResponse("Failed", "DB_ERROR"), { status: 500 });
  }
}

export async function POST(req: NextRequest, { params }: Params) {
  try {
    const auth = await getUserFromRequest(req);
    if (!auth) return NextResponse.json(errorResponse("Unauthorized", "AUTH_ERROR"), { status: 401 });

    const { id } = await params;
    const routeId = Number.parseInt(id, 10);
    if (Number.isNaN(routeId)) return NextResponse.json(errorResponse("Invalid id", "VALIDATION_ERROR"), { status: 400 });
    // Unpublished: only its owner or an admin (see canSeePublicTrip).
    if (!(await canSeePublicTrip(routeId, auth))) return publicTripNotFound();

    const result = await toggleRouteLike(routeId, auth.id);
    return NextResponse.json(successResponse(result));
  } catch (err: any) {
    if (err?.code === "SELF_LIKE") return NextResponse.json(errorResponse(err.message, "SELF_LIKE"), { status: 403 });
    if (err?.code === "NOT_FOUND") return NextResponse.json(errorResponse("Route not found", "NOT_FOUND"), { status: 404 });
    console.error("[POST /trips/public/:id/likes]", err);
    return NextResponse.json(errorResponse("Failed", "DB_ERROR"), { status: 500 });
  }
}

export { OPTIONS } from "@/lib/api/cors";
