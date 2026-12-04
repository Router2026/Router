// src/app/api/trips/public/route.ts
// GET /trips/public — list public trips with optional filters
// POST /trips/public — create a new trip (authenticated)
//
// OPTIMIZATION (infinite scroll): GET now returns pagination metadata
// (`has_more`) alongside `items`, computed via a cheap "fetch limit+1" trick
// in the service layer (no extra COUNT(*) round-trip). Default page size is
// 10 instead of 50 — the Community feed loads in small pages and fetches the
// next page only when the user scrolls near the end of the list.
//
// Response shape change: previously `data` was `PublicTrip[]`. It is now
// `{ items: PublicTrip[]; has_more: boolean }`. The only frontend consumer
// (usePublicTrips / PublicTrips.tsx) has been updated to match.
//
// Caching: in-memory cache keyed by filters + limit + offset (30 s TTL),
// cleared on every write that changes the feed (see feed-cache.ts). No CDN
// caching: a shared cache can't be cleared on publish, and the author must
// see their route right away.

import { NextRequest, NextResponse } from "next/server";
import { getUserFromRequest } from "@/lib/auth/tokens";
import { successResponse, errorResponse } from "@/lib/api/response";
import {
  getPublicTripsPaginated, createTrip,
  type PaginatedTrips, type PublicTripsSort,
} from "@/lib/public-trips/public-trips-service";
import type { RouteStop } from "@/lib/routes/route-service";
import { getCachedFeed, setCachedFeed, invalidatePublicTripsCache } from "@/lib/public-trips/feed-cache";

const DEFAULT_PAGE_SIZE = 10;
const MAX_PAGE_SIZE = 50;
const NO_SHARED_CACHE = { "Cache-Control": "private, no-cache" };

export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const userIdParam = sp.get("user_id") ? Number.parseInt(sp.get("user_id")!, 10) : undefined;

    const rawLimit = sp.get("limit") ? Number.parseInt(sp.get("limit")!, 10) : DEFAULT_PAGE_SIZE;
    const limit = Math.min(Number.isNaN(rawLimit) || rawLimit <= 0 ? DEFAULT_PAGE_SIZE : rawLimit, MAX_PAGE_SIZE);
    const rawOffset = sp.get("offset") ? Number.parseInt(sp.get("offset")!, 10) : 0;
    const offset = Number.isNaN(rawOffset) || rawOffset < 0 ? 0 : rawOffset;
    const sort: PublicTripsSort = sp.get("sort") === "top" ? "top" : "new";

    const filters = {
      user_id:    userIdParam && !Number.isNaN(userIdParam) ? userIdParam : undefined,
      region:     sp.get("region")     || undefined,
      difficulty: sp.get("difficulty") || undefined,
      style:      sp.get("style")      || undefined,
      group_type: sp.get("group_type") || undefined,
      q:          sp.get("q")?.trim().slice(0, 100) || undefined,
      sort,
      limit,
      offset,
    };

    // Cache key includes limit/offset so each page is cached independently
    const cacheKey = JSON.stringify(filters);
    const cached = getCachedFeed<PaginatedTrips>(cacheKey);
    if (cached) {
      return NextResponse.json(successResponse(cached), { headers: { ...NO_SHARED_CACHE, "X-Cache": "HIT" } });
    }

    const result = await getPublicTripsPaginated(filters);
    setCachedFeed(cacheKey, result);

    return NextResponse.json(successResponse(result), { headers: { ...NO_SHARED_CACHE, "X-Cache": "MISS" } });
  } catch (err) {
    console.error("[GET /api/trips/public]", err);
    return NextResponse.json(errorResponse("Failed to fetch trips", "DB_ERROR"), { status: 500 });
  }
}

const str = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : undefined);

/** Keep only well-formed stops; the service clips the free-text fields. */
function parseStops(raw: unknown): RouteStop[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const stops = raw
    .filter((s): s is Record<string, unknown> => !!s && typeof s === "object")
    .map((s, i) => ({
      location_id:      Number.isInteger(s.location_id) && (s.location_id as number) > 0 ? (s.location_id as number) : undefined,
      poi_name:         str(s.poi_name)?.slice(0, 200),
      order_index:      i,
      arrival_time:     /^\d{1,2}:\d{2}$/.test(String(s.arrival_time ?? "")) ? String(s.arrival_time) : "09:00",
      duration_minutes: Math.min(24 * 60, Math.max(5, Math.round(num(s.duration_minutes) ?? 60))),
      smart_insight:    str(s.smart_insight),
      reason:           str(s.reason) ?? null,
    }))
    .filter(s => s.location_id || s.poi_name);
  return stops.length ? stops.slice(0, 50) : undefined;
}

export async function POST(req: NextRequest) {
  try {
    const auth = await getUserFromRequest(req);
    if (!auth) return NextResponse.json(errorResponse("Unauthorized", "AUTH_ERROR"), { status: 401 });

    const body = await req.json();
    if (!body.title?.trim()) {
      return NextResponse.json(errorResponse("title is required", "VALIDATION_ERROR"), { status: 400 });
    }

    const { trip, xp } = await createTrip(auth.id, {
      title:          body.title.trim().slice(0, 200),
      description:    str(body.description),
      is_public:      body.is_public === true,
      location_ids:   Array.isArray(body.location_ids)
        ? body.location_ids.filter((x: unknown) => Number.isInteger(x) && (x as number) > 0)
        : [],
      stops:          parseStops(body.stops),
      region:         str(body.region),
      difficulty:     str(body.difficulty)?.slice(0, 50),
      group_type:     str(body.group_type)?.slice(0, 50),
      style:          str(body.style)?.slice(0, 50),
      total_duration_hours: num(body.total_duration_hours),
      total_distance_km:    num(body.total_distance_km),
      why:                  str(body.why) ?? null,
      user_description:     str(body.user_description),
      points_of_interest:   str(body.points_of_interest),
      recommended_stops:    str(body.recommended_stops),
    });

    invalidatePublicTripsCache();
    return NextResponse.json(successResponse({ ...trip, xp_awarded: xp }), { status: 201 });
  } catch (err) {
    console.error("[POST /api/trips/public]", err);
    return NextResponse.json(errorResponse("Failed to create trip", "DB_ERROR"), { status: 500 });
  }
}

export { OPTIONS } from "@/lib/api/cors";
