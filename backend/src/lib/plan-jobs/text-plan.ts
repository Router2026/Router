// The free-text planner's work, whoever asked for it: a plan in the background (./submit.ts) or the
// stream of POST /api/ai/trip-agents. What it sends is listed at the top of that route.

import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { StreamSend } from "@/lib/api/ndjson";
import type { PlanRun } from "@/lib/ai-credits/plans";
import { builtLog, logPlanner } from "@/lib/trip-agents/events";
import { seenPlaces } from "@/lib/trip-agents/history";
import { MAX_QUERY_CHARS } from "@/lib/trip-agents/intent-agent";
import { planFromText } from "@/lib/trip-agents/plan-text";
import { NearSchema, TweakSchema } from "@/lib/trip-agents/tweaks";
import { understand, UnderstandingSchema } from "@/lib/trip-agents/understanding";
import { PlanCanceledError } from "./canceled";

export const TextPlanSchema = z.object({
  query: z.string().trim().min(3).max(MAX_QUERY_CHARS).optional(),
  understanding: UnderstandingSchema.optional(),
  /** "Tweak the plan" button: the same request with one change (see lib/trip-agents/tweaks.ts). */
  tweak: TweakSchema.optional(),
  /** The previous plan's middle, for the "less driving" tweak. */
  near: NearSchema.nullable().optional(),
}).refine((b) => !!b.query || !!b.understanding);

export type TextPlanRequest = z.infer<typeof TextPlanSchema>;

export const TEXT_PLAN_INVALID = `הבקשה צריכה להיות באורך 3-${MAX_QUERY_CHARS} תווים`;

/** Sends steps, drafts and one last line. `run` is null when the agents are switched off. */
export async function runTextPlan({ query, understanding, tweak, near }: TextPlanRequest, user: { id: number; is_admin?: boolean }, run: PlanRun | null, send: StreamSend): Promise<void> {
  const isAdmin = !!user.is_admin;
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
    if (err instanceof PlanCanceledError) throw err;
    await run?.finish(false);
    console.error("[text plan]", err);
    failed("GENERATION_ERROR", "לא הצלחתי לבנות מסלול כרגע. אפשר לנסות שוב בעוד רגע.");
  }
}
