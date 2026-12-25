// POST /api/ai/generate-route
// Plans a one-day nature route for any signed-in user (the TripPlanner form). All stops come
// from the `locations` table.
//
// Planner: the trip agents (src/lib/trip-agents/, agents 2–6; the form replaces agent 1). The backup
// is the non-AI planner (src/lib/ai-route/generate.ts) with agent 3's weather rules: it runs when the
// agents fail, time out or find nothing, when the daily AI budget is spent, and always when
// ROUTE_PLANNER=basic (switchable on Vercel without a deploy).

import { NextRequest, NextResponse } from "next/server";
import { successResponse, errorResponse } from "@/lib/api/response";
import { getUserFromRequest } from "@/lib/auth/tokens";
import { rawDb } from "@/lib/db/raw-client";
import { NoCandidatesError } from "@/lib/ai-route/generate";
import { planBasicRoute } from "@/lib/ai-route/backup";
import { parseRouteRequest, type ApiRoute, type ParsedRouteRequest } from "@/lib/ai-route/http";
import { ndjsonResponse, wantsNdjson, type StreamSend } from "@/lib/api/ndjson";
import type { StepListener } from "@/lib/trip-agents/progress";
import { consumeRouteQuota, refundRouteQuota } from "@/lib/ai-route/rate-limit";
import { consumeDailyAiBudget } from "@/lib/ai-route/daily-budget";
import { AgentsTimeoutError, planWithAgents, routePlanner } from "@/lib/trip-agents/wizard-planner";
import { WeatherBlockedError } from "@/lib/trip-agents/fallback-weather";
import { resolveTripDay } from "@/lib/trip-agents/wizard";
import { findPinConflicts, PinConflictError, type PinConflict } from "@/lib/trip-agents/day-constraints";
import { resolveConstraints } from "@/lib/trip-agents/day-request";

// The agents take ~25-38 s (capped at 80 s); the backup ~1-3 s. Fluid compute is on (up to 300 s on Hobby).
export const maxDuration = 90;

const WEATHER_BLOCKED_MESSAGE = "בתאריך הזה מזג האוויר לא מאפשר לטייל בבטחה במקומות באזור (שיטפונות, גשם כבד או חום קיצוני). נסו תאריך אחר או אזור אחר";

function fail(status: number, code: string, message: string, headers?: HeadersInit) {
  return NextResponse.json(errorResponse(message, code), { status, headers });
}

/** Pinned stops that can't work: the user fixes them, nothing is moved for them. */
function pinConflict(conflicts: PinConflict[]) {
  return { code: "PIN_CONFLICT", message: conflicts.map((c) => c.message).join(" "), conflicts };
}

export async function POST(req: NextRequest) {
  const user = await getUserFromRequest(req);
  if (!user) return fail(401, "AUTH_REQUIRED", "יש להתחבר כדי ליצור מסלול");

  const body = await req.json().catch(() => null);
  const parsed = parseRouteRequest(body);
  if (!parsed.ok) return fail(400, "VALIDATION_ERROR", parsed.message);
  // Pin the real trip day once, so the agents, the backup planner and the weather check agree.
  const day = resolveTripDay(parsed.value);
  const input: ParsedRouteRequest = { ...parsed.value, date: day.date, dayStart: day.dayStart, dayEnd: day.dayEnd };
  const withDay = (route: ApiRoute): ApiRoute => ({ ...route, trip_date: day.date, notice: day.notice });

  /** Set once the plan is counted, so a failed plan can be given back. */
  let charged = false;
  try {
    const { rows: regionRows } = await rawDb.query<{ id: number; name: string; slug: string }>(
      `SELECT id, name, slug FROM regions WHERE name = $1 OR slug = $1 LIMIT 1`,
      [input.region],
    );
    const region = regionRows[0];
    if (!region) return fail(400, "UNKNOWN_REGION", "האזור שנבחר לא נמצא");

    if (input.rules) {
      input.constraints = await resolveConstraints(input.rules);
      const conflicts = findPinConflicts(input.constraints, { dayStart: day.dayStart, dayEnd: day.dayEnd, origin: input.start });
      if (conflicts.length) return NextResponse.json({ data: null, error: pinConflict(conflicts) }, { status: 422 });
    }

    // Counted only after the request is valid, so typos do not burn quota. Admins tune the
    // planner and aren't capped.
    const quota = user.is_admin ? null : await consumeRouteQuota(user.id);
    const rateHeaders: Record<string, string> = quota ? {
      "X-RateLimit-Limit": String(quota.limit),
      "X-RateLimit-Remaining": String(quota.remaining),
      "X-RateLimit-Reset": String(Math.floor(quota.resetAt.getTime() / 1000)),
    } : {};
    if (quota && !quota.allowed) {
      const retryAfter = Math.max(1, Math.ceil((quota.resetAt.getTime() - Date.now()) / 1000));
      return fail(429, "DAILY_QUOTA", `ניצלת את ${quota.limit} התכנונים של היום. אפשר לתכנן שוב מחר`, {
        ...rateHeaders,
        "Retry-After": String(retryAfter),
      });
    }

    // Site-wide daily cap: once it runs out, plan without any model (deterministic planner).
    const useModels = await consumeDailyAiBudget();

    // With `Accept: application/x-ndjson` the client gets the agents' progress live, then the
    // route; otherwise one JSON response as before.
    if (wantsNdjson(req)) {
      return ndjsonResponse(async (send) => {
        try {
          const route = await planForUser(input, region, user.id, useModels, send);
          send({ type: "result", data: withDay(route) });
        } catch (err) {
          // No route came out of it: give the plan back.
          if (quota) await refundRouteQuota(user.id);
          if (err instanceof NoCandidatesError) {
            send({ type: "error", code: "NO_LOCATIONS", message: "לא נמצאו מקומות באזור שנבחר" });
            return;
          }
          if (err instanceof PinConflictError) {
            send({ type: "error", ...pinConflict(err.conflicts) });
            return;
          }
          if (err instanceof WeatherBlockedError) {
            send({ type: "error", code: "WEATHER_BLOCKED", message: WEATHER_BLOCKED_MESSAGE });
            return;
          }
          console.error("[POST /api/ai/generate-route] stream", err);
          send({ type: "error", code: "GENERATION_ERROR", message: "יצירת המסלול נכשלה. נסו שוב בעוד רגע" });
        }
      }, rateHeaders);
    }

    charged = quota !== null;
    const route = await planForUser(input, region, user.id, useModels);
    return NextResponse.json(successResponse(withDay(route)), { status: 200, headers: rateHeaders });
  } catch (err) {
    if (charged) await refundRouteQuota(user.id);
    if (err instanceof NoCandidatesError) {
      return fail(404, "NO_LOCATIONS", "לא נמצאו מקומות באזור שנבחר");
    }
    if (err instanceof PinConflictError) {
      return NextResponse.json({ data: null, error: pinConflict(err.conflicts) }, { status: 422 });
    }
    if (err instanceof WeatherBlockedError) {
      return fail(422, "WEATHER_BLOCKED", WEATHER_BLOCKED_MESSAGE);
    }
    // Details stay in server logs; the client gets a generic message.
    console.error("[POST /api/ai/generate-route]", err);
    return fail(500, "GENERATION_ERROR", "יצירת המסלול נכשלה. נסו שוב בעוד רגע");
  }
}

/**
 * 1. Trip agents (default); any failure falls through to 2. the non-AI planner with the weather
 * rules (also when ROUTE_PLANNER=basic, or with `useModels: false` once the daily AI budget is
 * spent). `send` streams progress lines to the client when given.
 */
async function planForUser(
  input: ParsedRouteRequest,
  region: { id: number; name: string; slug: string },
  userId: number | string,
  useModels: boolean,
  send?: StreamSend,
): Promise<ApiRoute> {
  if (useModels && routePlanner() === "agents") {
    const started = Date.now();
    try {
      const onStep: StepListener | undefined = send && ((step, phase, detail) => send({ type: "step", step, phase, ...(detail ? { detail } : {}) }));
      const agentRoute = await planWithAgents(input, region, undefined, onStep);
      if (agentRoute) {
        console.info("[ai-route] planned", JSON.stringify({
          userId, regionId: region.id, planner: "agents", stops: agentRoute.stops.length, ms: Date.now() - started,
        }));
        return agentRoute;
      }
      console.warn("[ai-route] agents found fewer than 2 stops; using the backup planner");
    } catch (err) {
      if (err instanceof PinConflictError) throw err; // the backup can't solve it either
      console.error(`[ai-route] agents ${err instanceof AgentsTimeoutError ? "timed out" : "failed"}; using the backup planner`, err);
    }
    send?.({ type: "step", step: "fallback", phase: "start", detail: "הסוכנים לא סיימו בזמן — עובר לתכנון מהיר" });
  }

  if (input.constraints) {
    const { planConstrainedBackup } = await import("@/lib/trip-agents/constrained-backup");
    const route = await planConstrainedBackup(input, region);
    send?.({ type: "step", step: "fallback", phase: "done", detail: `${route.stops.length} עצירות` });
    console.info("[ai-route] planned", JSON.stringify({ userId, regionId: region.id, planner: "constrained-basic", stops: route.stops.length }));
    return route;
  }
  return planBasicRoute(input, region, userId, send);
}

export { OPTIONS } from "@/lib/api/cors";
