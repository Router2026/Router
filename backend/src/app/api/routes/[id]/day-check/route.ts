// GET /api/routes/:id/day-check?date=YYYY-MM-DD[&s=<share key>]
// What changed at a saved route's stops since it was planned (lib/trip-agents/trip-day-check.ts).
// Whoever may open the route may ask. No AI.

import { NextRequest, NextResponse } from "next/server";
import { errorResponse, successResponse } from "@/lib/api/response";
import { checkRateLimit, clientIp } from "@/lib/auth/rate-limit";
import { getUserFromRequest } from "@/lib/auth/tokens";
import { canViewRoute, getRouteById } from "@/lib/routes/route-service";
import { israelToday } from "@/lib/trip-agents/llm";
import { checkTripDay, type SavedRoute } from "@/lib/trip-agents/trip-day-check";

const PER_MINUTE = 20;

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const id = Number.parseInt((await params).id, 10);
    const date = req.nextUrl.searchParams.get("date") ?? israelToday(new Date()).date;
    if (Number.isNaN(id) || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) {
      return NextResponse.json(errorResponse("בקשה לא תקינה", "VALIDATION_ERROR"), { status: 400 });
    }
    const viewer = await getUserFromRequest(req);
    // Each check reads an outside forecast.
    if (!(await checkRateLimit(`day-check:${viewer?.id ?? clientIp(req)}`, PER_MINUTE, 60_000))) {
      return NextResponse.json(errorResponse("יותר מדי בקשות, נסו שוב בעוד דקה", "RATE_LIMITED"), { status: 429, headers: { "Retry-After": "60" } });
    }
    const route = await getRouteById(id);
    if (!route || !(await canViewRoute(route, viewer, req.nextUrl.searchParams.get("s")))) {
      return NextResponse.json(errorResponse("Route not found", "NOT_FOUND"), { status: 404 });
    }
    return NextResponse.json(successResponse(await checkTripDay(route as unknown as SavedRoute, date)));
  } catch (err) {
    console.error("[GET /api/routes/[id]/day-check]", err);
    return NextResponse.json(errorResponse("הבדיקה לא הצליחה", "DB_ERROR"), { status: 500 });
  }
}

export { OPTIONS } from "@/lib/api/cors";
