// src/app/api/trips/public/route.ts
// GET /trips/public — list public trips with optional filters
// POST /trips/public — create a new trip (authenticated)
//
// GET: the search itself is lib/public-trips/route-search.ts, over the public routes kept in memory for
// 30 s and cleared on every write that changes the feed (feed-cache.ts). No CDN caching: a shared cache
// can't be cleared on publish, and the author must see their route right away.
//   q, region, difficulty, style, group_type, duration=short|half|full, max_km, lat+lng, within_km,
//   sort=relevance|new|top|rating|duration|near, limit, offset
// Answers { items, total, has_more, relaxed, suggestion }.

import { NextRequest, NextResponse, after } from "next/server";
import { getUserFromRequest } from "@/lib/auth/tokens";
import { successResponse, errorResponse } from "@/lib/api/response";
import { isOwnAiPlan } from "@/lib/ai-credits/plans";
import { createTrip } from "@/lib/public-trips/public-trips-service";
import { allPublicRoutes, countSearch } from "@/lib/public-trips/route-feed";
import { ROUTE_SORTS, searchRoutes, type DurationBucket, type RouteSort } from "@/lib/public-trips/route-search";
import type { RouteStop } from "@/lib/routes/route-service";
import { invalidatePublicTripsCache } from "@/lib/public-trips/feed-cache";

const DEFAULT_PAGE_SIZE = 10;
const MAX_PAGE_SIZE = 50;
const NO_SHARED_CACHE = { "Cache-Control": "private, no-cache" };

export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const text = (k: string) => sp.get(k)?.trim().slice(0, 100) || undefined;
    const number = (k: string) => { const v = Number.parseFloat(sp.get(k) ?? ""); return Number.isFinite(v) ? v : undefined; };
    const limit = Math.floor(number("limit") ?? DEFAULT_PAGE_SIZE);
    const offset = Math.max(0, Math.floor(number("offset") ?? 0));
    const lat = number("lat"), lng = number("lng");
    const duration = text("duration"), sort = text("sort");
    const q = text("q");

    const result = searchRoutes(await allPublicRoutes(), {
      q,
      region: text("region"), difficulty: text("difficulty"), style: text("style"), group_type: text("group_type"),
      duration: ["short", "half", "full"].includes(duration ?? "") ? (duration as DurationBucket) : undefined,
      max_km: number("max_km"), within_km: number("within_km"),
      from: lat !== undefined && lng !== undefined && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : undefined,
      sort: (ROUTE_SORTS as readonly string[]).includes(sort ?? "") ? (sort as RouteSort) : undefined,
      limit: limit > 0 ? Math.min(limit, MAX_PAGE_SIZE) : DEFAULT_PAGE_SIZE,
      offset,
    });
    // `searched` is sent once per search a person made, not for every page or filter change.
    if (q && sp.get("searched") && offset === 0 && result.total > 0) after(() => countSearch(q));
    return NextResponse.json(successResponse(result), { headers: NO_SHARED_CACHE });
  } catch (err) {
    console.error("[GET /api/trips/public]", err);
    return NextResponse.json(errorResponse("Failed to fetch trips", "DB_ERROR"), { status: 500 });
  }
}

const str = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : undefined);

/** Keep only well-formed stops; the service clips the free-text fields and checks the position. */
function parseStops(raw: unknown): RouteStop[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const stops = raw
    .filter((s): s is Record<string, unknown> => !!s && typeof s === "object")
    .map((s, i) => ({
      location_id:      Number.isInteger(s.location_id) && (s.location_id as number) > 0 ? (s.location_id as number) : undefined,
      poi_name:         str(s.poi_name)?.slice(0, 200),
      latitude:         typeof s.latitude === "number" ? s.latitude : undefined,
      longitude:        typeof s.longitude === "number" ? s.longitude : undefined,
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

    const plannedBy = (await isOwnAiPlan(body.ai_run_id, auth.id)) ? "ai" : "manual";
    const trip = await createTrip(auth.id, {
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
      style:          str(body.style)?.slice(0, 100),
      total_duration_hours: num(body.total_duration_hours),
      total_distance_km:    num(body.total_distance_km),
      why:                  str(body.why) ?? null,
      user_description:     str(body.user_description),
      points_of_interest:   str(body.points_of_interest),
      recommended_stops:    str(body.recommended_stops),
      best_seasons: body.best_seasons, entry_cost: body.entry_cost, needs_booking: body.needs_booking, is_circular: body.is_circular,
    }, plannedBy);

    invalidatePublicTripsCache();
    return NextResponse.json(successResponse(trip), { status: 201 });
  } catch (err) {
    console.error("[POST /api/trips/public]", err);
    return NextResponse.json(errorResponse("Failed to create trip", "DB_ERROR"), { status: 500 });
  }
}

export { OPTIONS } from "@/lib/api/cors";
