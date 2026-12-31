// POST /api/ai/trip-agents — free-text request → full day plan by the six trip agents.
// Any verified user. A plan costs a free plan of the month or a credit, shared with the planner form
// (lib/ai-credits/plans.ts), on top of a per-minute limit; the tuning data (`debug`) goes to admins only.
// Body: { query, tweak?, near? }; `tweak` re-runs the request with one change ("easier", ...).
// When the agents fail, time out or are switched off (ROUTE_PLANNER=basic), the non-AI backup planner
// builds the day for the region named in the text, and the plan is given back.
//
// Response: NDJSON stream (one JSON object per line), so the UI can show progress during the
// ~25 s run:
//   {"type":"step","step":"search","phase":"done","detail":"מצאתי 8 מקומות מתאימים..."}
//   ...
//   {"type":"result","data":{"plan":ClientPlan,"debug"?:{...}}}
//   or {"type":"error","code":"...","message":"..."}

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { errorResponse } from "@/lib/api/response";
import { ndjsonResponse } from "@/lib/api/ndjson";
import { checkRateLimit } from "@/lib/auth/rate-limit";
import { startPlan, type AiRun } from "@/lib/ai-credits/plans";
import { rememberDevice } from "@/lib/ai-credits/devices";
import { MAX_QUERY_CHARS } from "@/lib/trip-agents/intent-agent";
import { applyTweak, NearSchema, TweakSchema } from "@/lib/trip-agents/tweaks";
import { AGENTS_BUDGET_MS, AgentsTimeoutError, routePlanner } from "@/lib/trip-agents/wizard-planner";
import { backupRequest, backupToClientPlan, resolveBackupRegion } from "@/lib/trip-agents/backup-plan";
import { resolveTripDay } from "@/lib/trip-agents/wizard";
import { planBasicRoute } from "@/lib/ai-route/backup";
import { NoCandidatesError } from "@/lib/ai-route/generate";
import { WeatherBlockedError } from "@/lib/trip-agents/fallback-weather";

export const maxDuration = 90; // agents get 80 s, then the backup planner

/** One request = ~5 model calls + weather + DB searches. */
const RATE_LIMIT_PER_MIN = 6;

const BodySchema = z.object({
  query: z.string().trim().min(3).max(MAX_QUERY_CHARS),
  /** "Tweak the plan" button: the same request with one change (see lib/trip-agents/tweaks.ts). */
  tweak: TweakSchema.optional(),
  /** The previous plan's middle, for the "less driving" tweak. */
  near: NearSchema.nullable().optional(),
});

export async function POST(req: NextRequest) {
  const { getUserFromRequest } = await import("@/lib/auth/tokens");
  const user = await getUserFromRequest(req);
  if (!user) {
    return NextResponse.json(errorResponse("יש להתחבר כדי לתכנן מסלול", "AUTH_REQUIRED"), { status: 401 });
  }
  const isAdmin = !!user.is_admin;
  if (!(await checkRateLimit(`trip-agents:${user.id}`, RATE_LIMIT_PER_MIN, 60_000))) {
    return NextResponse.json(errorResponse("יותר מדי בקשות, נסו שוב בעוד דקה", "RATE_LIMITED"), {
      status: 429,
      headers: { "Retry-After": "60" },
    });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(errorResponse("Invalid JSON body", "VALIDATION_ERROR"), { status: 400 });
  }
  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(errorResponse(`הבקשה צריכה להיות באורך 3-${MAX_QUERY_CHARS} תווים`, "VALIDATION_ERROR"), { status: 400 });
  }
  const { query, tweak, near } = parsed.data;

  // Charged only for valid requests.
  let run: AiRun | null = null;
  if (routePlanner() === "agents") {
    await rememberDevice(req, user.id);
    const started = await startPlan(user, "plan_text");
    if ("refused" in started) {
      const { status, code, message, allowance } = started.refused;
      return NextResponse.json({ data: null, error: { code, message, allowance } }, { status });
    }
    run = started.run;
  }

  return ndjsonResponse(async (send) => {
    // 1. The trip agents, within a time budget (the request has 90 s; the backup needs a few).
    let agentsError: unknown = null;
    if (run) {
      try {
        const [{ runTripPipeline }, { toClientPlan, toDebug }] = await Promise.all([
          import("@/lib/trip-agents/pipeline"),
          import("@/lib/trip-agents/client"),
        ]);
        const result = await run.track(() => withTimeBudget(AGENTS_BUDGET_MS, (live) => runTripPipeline(query, {
          // A late run keeps going in the background: its progress must not reach the client any more.
          onStep: (step, phase, detail) => { if (live()) send({ type: "step", step, phase, ...(detail ? { detail } : {}) }); },
          refineIntent: (intent) => applyTweak(intent, tweak, near),
        })));
        if (result.plan.stops.length === 0) {
          await run.finish(false); // nothing to show, nothing to pay
          send({ type: "error", code: "NO_PLACES", message: "לא מצאנו מקומות שמתאימים לבקשה. נסו לנסח אחרת או להרחיב את האזור." });
        } else {
          await run.finish(true);
          send({ type: "result", data: { plan: { ...toClientPlan(result), ai_run_id: run.id }, ...(isAdmin ? { debug: toDebug(result) } : {}) } });
        }
        return;
      } catch (err) {
        agentsError = err;
        console.error(`[POST /api/ai/trip-agents] agents ${err instanceof AgentsTimeoutError ? "timed out" : "failed"}; trying the backup planner`, err);
      }
    }

    // 2. The backup planner, for the region named in the text (read without a model). Not an AI plan.
    await run?.finish(false);
    try {
      const region = await resolveBackupRegion(query);
      if (!region) {
        send({ type: "error", code: "GENERATION_ERROR", message: "לא הצלחנו לבנות מסלול כרגע. נסו שוב בעוד רגע, או כתבו גם את האזור." });
        return;
      }
      send({ type: "step", step: "fallback", phase: "start", detail: agentsError ? "הסוכנים לא הצליחו הפעם, עובר לתכנון מהיר" : "בונה מסלול מהיר מהמקומות המומלצים" });
      const day = resolveTripDay({ date: null, dayStart: "08:00", dayEnd: "17:00" });
      const route = await planBasicRoute(backupRequest(query, region, { date: day.date, start: day.dayStart, end: day.dayEnd }), region, user.id, send);
      send({ type: "result", data: { plan: backupToClientPlan({ ...route, trip_date: day.date, notice: day.notice }, day.date) } });
    } catch (err) {
      if (err instanceof NoCandidatesError) {
        send({ type: "error", code: "NO_PLACES", message: "לא מצאנו מקומות באזור הזה. נסו אזור אחר." });
      } else if (err instanceof WeatherBlockedError) {
        send({ type: "error", code: "WEATHER_BLOCKED", message: "היום מזג האוויר לא מאפשר לטייל בבטחה באזור. נסו אזור אחר או יום אחר." });
      } else {
        console.error("[POST /api/ai/trip-agents] backup", err);
        send({ type: "error", code: "GENERATION_ERROR", message: "לא הצלחנו לבנות מסלול כרגע. נסו שוב בעוד רגע." });
      }
    }
  });
}

/** Runs `fn` but gives up after `ms`; `live()` turns false once it has given up. */
async function withTimeBudget<T>(ms: number, fn: (live: () => boolean) => Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => { timedOut = true; reject(new AgentsTimeoutError()); }, ms);
  });
  try {
    return await Promise.race([fn(() => !timedOut), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export { OPTIONS } from "@/lib/api/cors";
