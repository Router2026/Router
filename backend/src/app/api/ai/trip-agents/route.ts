// POST /api/ai/trip-agents — a trip in the user's words → a full day plan by the trip agents.
// The site plans in the background (POST /api/ai/plan-jobs); this is the same plan as one stream, for
// pages opened before that.
// Any verified user. A plan costs a free plan of the month or a credit, shared with the planner form
// (lib/ai-credits/plans.ts), on top of a per-minute limit; the tuning data (`debug`) goes to admins only.
// Body: { understanding } — what the user approved (see ./understand) — or { query }, which is read first
// and planned only if nothing needs the user's decision. `tweak` (+ `near`) runs it again with one change.
// When the agents fail, take too long or are switched off (ROUTE_PLANNER=basic), the same steps run
// without a model, and the plan is given back.
//
// Response: NDJSON stream (one JSON object per line), so the UI can show progress:
//   {"type":"step","step":"search","phase":"done","detail":"מצאתי 8 מקומות מתאימים..."}
//   {"type":"draft","data":{"plan":ClientPlan}}   the first day that holds together; the final one follows
//   {"type":"result","data":{"plan":ClientPlan,"debug"?:{...}}}
//   or {"type":"needs_input","data":{"reply"?:UnderstandReply,"issue"?:Issue}}   the user has to decide; not charged
//   or {"type":"error","code":"...","message":"..."}

import { NextRequest, NextResponse } from "next/server";
import { errorResponse } from "@/lib/api/response";
import { ndjsonResponse } from "@/lib/api/ndjson";
import { checkRateLimit } from "@/lib/auth/rate-limit";
import { startPlan, type AiRun } from "@/lib/ai-credits/plans";
import { rememberDevice } from "@/lib/ai-credits/devices";
import { runningJobId, runningRefusal } from "@/lib/plan-jobs/store";
import { runTextPlan, TEXT_PLAN_INVALID, TextPlanSchema } from "@/lib/plan-jobs/text-plan";
import { routePlanner } from "@/lib/trip-agents/wizard-planner";

export const maxDuration = 90; // agents get 80 s, then the backup planner

/** One request = ~5 model calls + weather + DB searches. */
const RATE_LIMIT_PER_MIN = 6;

export async function POST(req: NextRequest) {
  const { getUserFromRequest } = await import("@/lib/auth/tokens");
  const user = await getUserFromRequest(req);
  if (!user) {
    return NextResponse.json(errorResponse("יש להתחבר כדי לתכנן מסלול", "AUTH_REQUIRED"), { status: 401 });
  }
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
  const parsed = TextPlanSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(errorResponse(TEXT_PLAN_INVALID, "VALIDATION_ERROR"), { status: 400 });
  }

  const running = await runningJobId(user.id);
  if (running) return NextResponse.json(runningRefusal(running), { status: 409 });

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

  return ndjsonResponse((send) => runTextPlan(parsed.data, user, run, send));
}

export { OPTIONS } from "@/lib/api/cors";
