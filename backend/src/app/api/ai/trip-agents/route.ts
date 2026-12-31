// POST /api/ai/trip-agents — free-text request → full day plan by the six trip agents.
// Any signed-in user. Non-admins share the route planner's daily quota (consumeRouteQuota), on
// top of a per-minute limit; the tuning data (`debug`) goes to admins only.
// Body: { query, tweak?, near? }; `tweak` re-runs the request with one change ("easier", ...).
// When the agents fail, time out, are switched off (ROUTE_PLANNER=basic) or the daily AI budget is
// spent, the non-AI backup planner builds the day for the region named in the text.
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
import { consumeRouteQuota, refundRouteQuota } from "@/lib/ai-route/rate-limit";
import { consumeDailyAiBudget } from "@/lib/ai-route/daily-budget";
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

  // Counted only for valid requests. Admins tune the agents and aren't capped daily.
  if (!isAdmin) {
    const quota = await consumeRouteQuota(user.id);
    if (!quota.allowed) {
      const retryAfter = Math.max(1, Math.ceil((quota.resetAt.getTime() - Date.now()) / 1000));
      return NextResponse.json(errorResponse(`ניצלת את ${quota.limit} התכנונים של היום. אפשר לתכנן שוב מחר`, "DAILY_QUOTA"), {
        status: 429,
        headers: { "Retry-After": String(retryAfter) },
      });
    }
  }
  // Site-wide daily cap on paid AI: past it, the backup planner (no models) takes over.
  const useModels = isAdmin || (await consumeDailyAiBudget());
  const agentsOn = useModels && routePlanner() === "agents";

  return ndjsonResponse(async (send) => {
    const giveBack = async () => { if (!isAdmin) await refundRouteQuota(user.id); };

    // 1. The trip agents, within a time budget (the request has 90 s; the backup needs a few).
    let agentsError: unknown = null;
    if (agentsOn) {
      try {
        const [{ runTripPipeline }, { toClientPlan, toDebug }] = await Promise.all([
          import("@/lib/trip-agents/pipeline"),
          import("@/lib/trip-agents/client"),
        ]);
        const result = await withTimeBudget(AGENTS_BUDGET_MS, (live) => runTripPipeline(query, {
          // A late run keeps going in the background: its progress must not reach the client any more.
          onStep: (step, phase, detail) => { if (live()) send({ type: "step", step, phase, ...(detail ? { detail } : {}) }); },
          refineIntent: (intent) => applyTweak(intent, tweak, near),
        }));
        if (result.plan.stops.length === 0) {
          // Nothing to show: don't charge one of the user's daily plans for it.
          await giveBack();
          send({ type: "error", code: "NO_PLACES", message: "לא מצאנו מקומות שמתאימים לבקשה. נסו לנסח אחרת או להרחיב את האזור." });
        } else {
          send({ type: "result", data: { plan: toClientPlan(result), ...(isAdmin ? { debug: toDebug(result) } : {}) } });
        }
        return;
      } catch (err) {
        agentsError = err;
        console.error(`[POST /api/ai/trip-agents] agents ${err instanceof AgentsTimeoutError ? "timed out" : "failed"}; trying the backup planner`, err);
      }
    }

    // 2. The backup planner, for the region named in the text (read without a model).
    try {
      const region = await resolveBackupRegion(query);
      if (!region) {
        await giveBack();
        send(agentsError
          ? { type: "error", code: "GENERATION_ERROR", message: "לא הצלחנו לבנות מסלול כרגע. נסו שוב בעוד רגע, או כתבו גם את האזור." }
          : { type: "error", code: "AI_DAILY_LIMIT", message: "מתכנן ה-AI עמוס היום. כתבו גם את האזור (למשל \"בגליל העליון\") ונבנה לכם מסלול מהיר." });
        return;
      }
      send({ type: "step", step: "fallback", phase: "start", detail: agentsError ? "הסוכנים לא הצליחו הפעם, עובר לתכנון מהיר" : "בונה מסלול מהיר מהמקומות המומלצים" });
      const day = resolveTripDay({ date: null, dayStart: "08:00", dayEnd: "17:00" });
      const route = await planBasicRoute(backupRequest(query, region, { date: day.date, start: day.dayStart, end: day.dayEnd }), region, user.id, send);
      send({ type: "result", data: { plan: backupToClientPlan({ ...route, trip_date: day.date, notice: day.notice }, day.date) } });
    } catch (err) {
      await giveBack();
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
