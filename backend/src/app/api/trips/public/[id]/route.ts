/* eslint-disable @typescript-eslint/no-explicit-any */
// src/app/api/trips/public/[id]/route.ts

import { NextRequest, NextResponse } from "next/server";
import { successResponse, errorResponse } from "@/lib/api/response";
import { getPublicTripById, updateRouteStops, publishRoute } from "@/lib/public-trips/public-trips-service";
import { updateRouteMedia } from "@/lib/public-trips/route-social-service";
import { getUserFromRequest } from "@/lib/auth/tokens";
import { invalidatePublicTripsCache } from "@/lib/public-trips/feed-cache";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const tripId = Number.parseInt(id, 10);
    if (Number.isNaN(tripId)) {
      return NextResponse.json(errorResponse("Invalid trip id", "VALIDATION_ERROR"), { status: 400 });
    }
    const trip = await getPublicTripById(tripId);
    // The community page shows published routes only. An unpublished one is for its owner
    // (or an admin); anyone else gets the same 404 as a missing id, so private routes can't
    // be read or probed by id.
    if (trip && !trip.is_public) {
      const viewer = await getUserFromRequest(req);
      if (!viewer || (!viewer.is_admin && viewer.id !== trip.user_id)) {
        return NextResponse.json(errorResponse("Trip not found", "NOT_FOUND"), { status: 404 });
      }
    }
    if (!trip) {
      return NextResponse.json(errorResponse("Trip not found", "NOT_FOUND"), { status: 404 });
    }
    return NextResponse.json(successResponse(trip));
  } catch (err) {
    console.error("[GET /api/trips/public/:id]", err);
    return NextResponse.json(errorResponse("Failed to fetch trip", "DB_ERROR"), { status: 500 });
  }
}

const MEDIA_FIELDS = ["user_description", "image_url", "video_url", "points_of_interest", "recommended_stops"] as const;

/** The media / description fields present in the body, or null when there are none. */
function pickMedia(body: Record<string, unknown>): Partial<Record<(typeof MEDIA_FIELDS)[number], string>> | null {
  if (!MEDIA_FIELDS.some(f => f in body)) return null;
  return {
    user_description:   body.user_description as string | undefined,
    image_url:          body.image_url as string | undefined,
    video_url:          body.video_url as string | undefined,
    points_of_interest: body.points_of_interest as string | undefined,
    recommended_stops:  body.recommended_stops as string | undefined,
  };
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await getUserFromRequest(req);
    if (!auth) return NextResponse.json(errorResponse("Unauthorized", "AUTH_ERROR"), { status: 401 });

    const { id } = await params;
    const tripId = Number.parseInt(id, 10);
    if (Number.isNaN(tripId)) return NextResponse.json(errorResponse("Invalid trip id", "VALIDATION_ERROR"), { status: 400 });

    const body = await req.json();

    // Branch 1 — Publish: flip is_public flag and award XP
    if (body.is_public === true) {
      // The publish dialog's title and texts come with the same request.
      if (body.title !== undefined && (typeof body.title !== "string" || body.title.trim().length < 2)) {
        return NextResponse.json(errorResponse("Title must be at least 2 characters", "VALIDATION_ERROR"), { status: 400 });
      }
      const media = pickMedia(body);
      const { trip, xp } = await publishRoute(tripId, auth.id, {
        title: body.title,
        user_description: media?.user_description,
        points_of_interest: media?.points_of_interest,
        recommended_stops: media?.recommended_stops,
      });
      invalidatePublicTripsCache();
      return NextResponse.json(successResponse({ ...trip, xp_awarded: xp }));
    }

    // Branch 2 — Media / description update: any of these fields present
    const media = pickMedia(body);
    if (media) {
      await updateRouteMedia(tripId, auth.id, media);
      invalidatePublicTripsCache();
      const updated = await getPublicTripById(tripId);
      return NextResponse.json(successResponse(updated));
    }

    // Branch 3 — Stop reordering
    if (!Array.isArray(body.location_ids)) {
      return NextResponse.json(errorResponse("location_ids array, is_public flag, or media fields required", "VALIDATION_ERROR"), { status: 400 });
    }
    await updateRouteStops(tripId, auth.id, body.location_ids);
    invalidatePublicTripsCache();
    const updated = await getPublicTripById(tripId);
    return NextResponse.json(successResponse(updated));
  } catch (err: any) {
    if (err?.code === "NOT_FOUND") return NextResponse.json(errorResponse("Not authorized", "NOT_FOUND"), { status: 403 });
    console.error("[PATCH /api/trips/public/:id]", err);
    return NextResponse.json(errorResponse("Failed", "DB_ERROR"), { status: 500 });
  }
}

export { OPTIONS } from "@/lib/api/cors";
