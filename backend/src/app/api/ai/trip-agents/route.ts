// POST /api/ai/trip-agents — a trip in the user's words → a full day plan by the trip agents.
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

import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { errorResponse } from "@/lib/api/response";
import { ndjsonResponse } from "@/lib/api/ndjson";
import { checkRateLimit } from "@/lib/auth/rate-limit";
import { startPlan, type AiRun } from "@/lib/ai-credits/plans";
import { rememberDevice } from "@/lib/ai-credits/devices";
import { builtLog, logPlanner } from "@/lib/trip-agents/events";
import { seenPlaces } from "@/lib/trip-agents/history";
import { MAX_QUERY_CHARS } from "@/lib/trip-agents/intent-agent";
import { planFromText } from "@/lib/trip-agents/plan-text";
import { NearSchema, TweakSchema } from "@/lib/trip-agents/tweaks";
import { understand, UnderstandingSchema } from "@/lib/trip-agents/understanding";
import { routePlanner } from "@/lib/trip-agents/wizard-planner";

export const maxDuration = 90; // agents get 80 s, then the backup planner

/** One request = ~5 model calls + weather + DB searches. */
const RATE_LIMIT_PER_MIN = 6;

const BodySchema = z.object({
  query: z.string().trim().min(3).max(MAX_QUERY_CHARS).optional(),
  understanding: UnderstandingSchema.optional(),
  /** "Tweak the plan" button: the same request with one change (see lib/trip-agents/tweaks.ts). */
  tweak: TweakSchema.optional(),
  /** The previous plan's middle, for the "less driving" tweak. */
  near: NearSchema.nullable().optional(),
}).refine((b) => !!b.query || !!b.understanding);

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
  const { query, understanding, tweak, near } = parsed.data;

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
    const startedAt = Date.now();
    const id = understanding?.id ?? randomUUID();
    const failed = (code: string, message: string) => {
      logPlanner(user.id, id, "failed", { code });
      send({ type: "error", code, message });
    };
    try {
      let approved = understanding;
      if (!approved) {
        send({ type: "step", step: "intent", phase: "start" });
        const read = () => understand(null, { message: query! }, id, { useModel: !!run });
        const reply = run ? await run.track(read) : await read();
        send({ type: "step", step: "intent", phase: "done", detail: reply.recap });
        if (!reply.ready) {
          await run?.finish(false);
          send({ type: "needs_input", data: { reply } });
          return;
        }
        approved = reply.understanding;
      }

      const out = await planFromText({
        understanding: approved, seen: await seenPlaces(user.id), tweak, near, run,
        onStep: (step, phase, detail) => send({ type: "step", step, phase, ...(detail ? { detail } : {}) }),
        onDraft: (plan) => send({ type: "draft", data: { plan } }),
        onBackup: (agentsFailed) => send({ type: "step", step: "fallback", phase: "start", detail: agentsFailed ? "משהו נתקע, אז אני מסיים בדרך מהירה יותר" : "בונה מסלול מהיר מהמקומות המומלצים" }),
      });
      if (out.kind === "conflict") {
        await run?.finish(false);
        logPlanner(user.id, id, "failed", { code: "CONFLICT", message: out.issue.message });
        send({ type: "needs_input", data: { issue: out.issue } });
        return;
      }
      if (out.kind === "nothing") {
        await run?.finish(false); // nothing to show, nothing to pay
        failed("NO_PLACES", "לא מצאתי מקומות שמתאימים לבקשה. אפשר לנסח אחרת או להרחיב את האזור.");
        return;
      }
      // Only a day the agents finished is an AI plan; the quick one isn't charged or marked.
      const byAgents = !!run && out.plan.source !== "backup";
      await run?.finish(byAgents);
      logPlanner(user.id, id, "planned", { ...builtLog(out.plan, Date.now() - startedAt), tweak: tweak ?? null });
      send({ type: "result", data: { plan: { ...out.plan, ...(byAgents ? { ai_run_id: run!.id } : {}) }, ...(isAdmin && out.debug ? { debug: out.debug } : {}) } });
    } catch (err) {
      await run?.finish(false);
      console.error("[POST /api/ai/trip-agents]", err);
      failed("GENERATION_ERROR", "לא הצלחתי לבנות מסלול כרגע. אפשר לנסות שוב בעוד רגע.");
    }
  });
}

export { OPTIONS } from "@/lib/api/cors";
