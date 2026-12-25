// POST /api/ai/day-check
// For the planner form, before a route is made: the forecast for the area on the trip day, pinned
// stops it makes risky, and pinned stops that can't work together. No model and no quota; open to
// guests, who fill in the form before signing in. Takes the same body as generate-route.

import { NextRequest, NextResponse } from "next/server";
import { successResponse, errorResponse } from "@/lib/api/response";
import { rawDb } from "@/lib/db/raw-client";
import { parseRouteRequest } from "@/lib/ai-route/http";
import { resolveConstraints } from "@/lib/trip-agents/day-request";
import { findPinConflicts } from "@/lib/trip-agents/day-constraints";
import { checkDayWeather } from "@/lib/trip-agents/day-weather";
import { israelToday } from "@/lib/trip-agents/llm";
import { resolveTripDay } from "@/lib/trip-agents/wizard";

export async function POST(req: NextRequest) {
  const parsed = parseRouteRequest(await req.json().catch(() => null));
  if (!parsed.ok) return NextResponse.json(errorResponse(parsed.message, "VALIDATION_ERROR"), { status: 400 });
  const input = parsed.value;
  try {
    const { rows } = await rawDb.query<{ center_lat: string; center_lng: string }>(
      `SELECT center_lat, center_lng FROM regions WHERE name = $1 OR slug = $1 LIMIT 1`, [input.region],
    );
    if (!rows[0]) return NextResponse.json(errorResponse("האזור שנבחר לא נמצא", "UNKNOWN_REGION"), { status: 400 });

    const day = resolveTripDay(input);
    const constraints = input.rules ? await resolveConstraints(input.rules) : null;
    const conflicts = constraints ? findPinConflicts(constraints, { dayStart: day.dayStart, dayEnd: day.dayEnd, origin: input.start }) : [];
    const { weather, pinRisks } = await checkDayWeather(
      { lat: Number(rows[0].center_lat), lng: Number(rows[0].center_lng) }, day.date, constraints?.pinned ?? [], { today: israelToday(new Date()).date },
    );
    return NextResponse.json(successResponse({ date: day.date, notice: day.notice, weather, pin_risks: pinRisks, conflicts }));
  } catch (err) {
    console.error("[POST /api/ai/day-check]", err);
    return NextResponse.json(errorResponse("הבדיקה נכשלה", "CHECK_ERROR"), { status: 500 });
  }
}

export { OPTIONS } from "@/lib/api/cors";
