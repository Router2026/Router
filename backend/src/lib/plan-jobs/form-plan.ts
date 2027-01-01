// The planner form's work, whoever asked for it: a plan in the background (./submit.ts) or
// POST /api/ai/generate-route.

import type { PlanRun } from "@/lib/ai-credits/plans";
import { planBasicRoute } from "@/lib/ai-route/backup";
import { NoCandidatesError } from "@/lib/ai-route/generate";
import { parseRouteRequest, type ApiRoute, type ParsedRouteRequest } from "@/lib/ai-route/http";
import type { StreamSend } from "@/lib/api/ndjson";
import { rawDb } from "@/lib/db/raw-client";
import { findPinConflicts, PinConflictError, type PinConflict } from "@/lib/trip-agents/day-constraints";
import { resolveConstraints } from "@/lib/trip-agents/day-request";
import { WeatherBlockedError } from "@/lib/trip-agents/fallback-weather";
import type { StepListener } from "@/lib/trip-agents/progress";
import { resolveTripDay } from "@/lib/trip-agents/wizard";
import { AgentsTimeoutError, planWithAgents } from "@/lib/trip-agents/wizard-planner";
import { PlanCanceledError } from "./canceled";

const WEATHER_BLOCKED_MESSAGE = "בתאריך הזה מזג האוויר לא מאפשר לטייל בבטחה במקומות באזור (שיטפונות, גשם כבד או חום קיצוני). נסו תאריך אחר או אזור אחר";

export interface PlanFailure { code: string; message: string; conflicts?: PinConflict[] }

/** Pinned stops that can't work: the user fixes them, nothing is moved for them. */
function pinConflict(conflicts: PinConflict[]): PlanFailure {
  return { code: "PIN_CONFLICT", message: conflicts.map((c) => c.message).join(" "), conflicts };
}

export interface FormPlan {
  input: ParsedRouteRequest;
  region: { id: number; name: string; slug: string };
  day: ReturnType<typeof resolveTripDay>;
}

/** Checks the answers before anything is charged or started. Throws only when the database does. */
export async function prepareForm(body: unknown): Promise<{ plan: FormPlan } | { status: number; error: PlanFailure }> {
  const parsed = parseRouteRequest(body);
  if (!parsed.ok) return { status: 400, error: { code: "VALIDATION_ERROR", message: parsed.message } };
  // Pin the real trip day once, so the agents, the backup planner and the weather check agree.
  const day = resolveTripDay(parsed.value);
  const input: ParsedRouteRequest = { ...parsed.value, date: day.date, dayStart: day.dayStart, dayEnd: day.dayEnd };
  const { rows } = await rawDb.query<FormPlan["region"]>(`SELECT id, name, slug FROM regions WHERE name = $1 OR slug = $1 LIMIT 1`, [input.region]);
  const region = rows[0];
  if (!region) return { status: 400, error: { code: "UNKNOWN_REGION", message: "האזור שנבחר לא נמצא" } };
  if (input.rules) {
    input.constraints = await resolveConstraints(input.rules);
    const conflicts = findPinConflicts(input.constraints, { dayStart: day.dayStart, dayEnd: day.dayEnd, origin: input.start });
    if (conflicts.length) return { status: 422, error: pinConflict(conflicts) };
  }
  return { plan: { input, region, day } };
}

/** What the user hears when no route came out. Details stay in the server logs. */
export function formFailure(err: unknown): { status: number; error: PlanFailure } {
  if (err instanceof NoCandidatesError) return { status: 404, error: { code: "NO_LOCATIONS", message: "לא נמצאו מקומות באזור שנבחר" } };
  if (err instanceof PinConflictError) return { status: 422, error: pinConflict(err.conflicts) };
  if (err instanceof WeatherBlockedError) return { status: 422, error: { code: "WEATHER_BLOCKED", message: WEATHER_BLOCKED_MESSAGE } };
  console.error("[form plan]", err);
  return { status: 500, error: { code: "GENERATION_ERROR", message: "יצירת המסלול נכשלה. נסו שוב בעוד רגע" } };
}

/** Plans the day, and closes the run. Throws what formFailure explains. */
export async function makeFormPlan({ input, region, day }: FormPlan, userId: number, run: PlanRun | null, send?: StreamSend): Promise<ApiRoute> {
  try {
    const route = await planForUser(input, region, userId, run, send);
    return { ...route, trip_date: day.date, notice: day.notice };
  } catch (err) {
    await run?.finish(false); // no route came out of it: nothing to pay
    throw err;
  }
}

/** The same, as progress lines and one last line. */
export async function runFormPlan(plan: FormPlan, userId: number, run: PlanRun | null, send: StreamSend): Promise<void> {
  let route: ApiRoute;
  try {
    route = await makeFormPlan(plan, userId, run, send);
  } catch (err) {
    if (err instanceof PlanCanceledError) throw err;
    send({ type: "error", ...formFailure(err).error });
    return;
  }
  send({ type: "result", data: route });
}

/**
 * 1. Trip agents (default); any failure falls through to 2. the non-AI planner with the weather
 * rules (also when ROUTE_PLANNER=basic: `run` is then null). The run is closed here: kept as an AI plan
 * when the agents made the route, given back when the backup did. `send` streams progress lines.
 */
async function planForUser(
  input: ParsedRouteRequest,
  region: { id: number; name: string; slug: string },
  userId: number | string,
  run: PlanRun | null,
  send?: StreamSend,
): Promise<ApiRoute> {
  if (run) {
    const started = Date.now();
    try {
      const onStep: StepListener | undefined = send && ((step, phase, detail) => send({ type: "step", step, phase, ...(detail ? { detail } : {}) }));
      const agentRoute = await run.track(() => planWithAgents(input, region, undefined, onStep));
      if (agentRoute) {
        await run.finish(true);
        console.info("[ai-route] planned", JSON.stringify({
          userId, regionId: region.id, planner: "agents", stops: agentRoute.stops.length, ms: Date.now() - started,
        }));
        // Only this id marks the saved route as AI-made (lib/ai-credits/plans.ts isOwnAiPlan).
        return { ...agentRoute, ai_run_id: run.id };
      }
      console.warn("[ai-route] agents found fewer than 2 stops; using the backup planner");
    } catch (err) {
      if (err instanceof PinConflictError || err instanceof PlanCanceledError) throw err; // the backup can't solve it either
      console.error(`[ai-route] agents ${err instanceof AgentsTimeoutError ? "timed out" : "failed"}; using the backup planner`, err);
    }
    await run.finish(false);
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
