// POST /api/ai/generate-route
// Plans a one-day nature route for any signed-in user (the TripPlanner form). All stops come
// from the `locations` table.
//
// Planner: the trip agents (src/lib/trip-agents/, agents 2–6; the form replaces agent 1). The backup
// is the non-AI planner (src/lib/ai-route/generate.ts) with agent 3's weather rules: it runs when the
// agents fail, time out or find nothing (the plan is then given back), and always when
// ROUTE_PLANNER=basic (switchable on Vercel without a deploy; nothing is charged then).
// The site plans in the background (POST /api/ai/plan-jobs); this one answers the request itself, for
// pages opened before that.
// An AI plan costs a free plan of the month or a credit: lib/ai-credits/plans.ts.

import { NextRequest, NextResponse } from "next/server";
import { successResponse, errorResponse } from "@/lib/api/response";
import { getUserFromRequest } from "@/lib/auth/tokens";
import { ndjsonResponse, wantsNdjson } from "@/lib/api/ndjson";
import { startPlan, type AiRun } from "@/lib/ai-credits/plans";
import { rememberDevice } from "@/lib/ai-credits/devices";
import { checkRateLimit } from "@/lib/auth/rate-limit";
import { formFailure, makeFormPlan, prepareForm, runFormPlan } from "@/lib/plan-jobs/form-plan";
import { runningJobId, runningRefusal } from "@/lib/plan-jobs/store";
import { routePlanner } from "@/lib/trip-agents/wizard-planner";

// The agents take ~25-38 s (capped at 80 s); the backup ~1-3 s. Fluid compute is on (up to 300 s on Hobby).
export const maxDuration = 90;

/** On top of the monthly quota: each request also runs weather and place searches. */
const RATE_LIMIT_PER_MIN = 6;

export async function POST(req: NextRequest) {
  const user = await getUserFromRequest(req);
  if (!user) return NextResponse.json(errorResponse("יש להתחבר כדי ליצור מסלול", "AUTH_REQUIRED"), { status: 401 });

  try {
    const prepared = await prepareForm(await req.json().catch(() => null));
    if ("error" in prepared) return NextResponse.json({ data: null, error: prepared.error }, { status: prepared.status });

    if (!(await checkRateLimit(`generate-route:${user.id}`, RATE_LIMIT_PER_MIN, 60_000))) {
      return NextResponse.json(errorResponse("יותר מדי בקשות, נסו שוב בעוד דקה", "RATE_LIMITED"), { status: 429, headers: { "Retry-After": "60" } });
    }
    const running = await runningJobId(user.id);
    if (running) return NextResponse.json(runningRefusal(running), { status: 409 });

    // Charged only after the request is valid, so typos cost nothing.
    let run: AiRun | null = null;
    if (routePlanner() === "agents") {
      await rememberDevice(req, user.id);
      const started = await startPlan(user, "plan_form");
      if ("refused" in started) {
        const { status, code, message, allowance } = started.refused;
        return NextResponse.json({ data: null, error: { code, message, allowance } }, { status });
      }
      run = started.run;
    }

    // With `Accept: application/x-ndjson` the client gets the agents' progress live, then the
    // route; otherwise one JSON response.
    if (wantsNdjson(req)) return ndjsonResponse((send) => runFormPlan(prepared.plan, user.id, run, send));
    return NextResponse.json(successResponse(await makeFormPlan(prepared.plan, user.id, run)), { status: 200 });
  } catch (err) {
    const { status, error } = formFailure(err);
    return NextResponse.json({ data: null, error }, { status });
  }
}

export { OPTIONS } from "@/lib/api/cors";
