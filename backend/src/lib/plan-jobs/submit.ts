// Takes a planning request, checks it, and starts it in the background. Used by a new request and by
// "try again" / "plan it again" in the history.

import { randomUUID } from "node:crypto";
import { after } from "next/server";
import { z } from "zod";
import { startPlan, type AiRun, type PlanAllowance, type PlanRun } from "@/lib/ai-credits/plans";
import { rememberDevice } from "@/lib/ai-credits/devices";
import { wizardRequestText } from "@/lib/trip-agents/wizard";
import { routePlanner } from "@/lib/trip-agents/wizard-planner";
import type { StreamSend } from "@/lib/api/ndjson";
import { prepareForm, runFormPlan, type PlanFailure } from "./form-plan";
import { runJob } from "./run-job";
import { createJob, runningJobId, runningRefusal } from "./store";
import { runTextPlan, TEXT_PLAN_INVALID, TextPlanSchema } from "./text-plan";

/** The request and what the page keeps beside it; a real one is a few KB. */
const MAX_JSON_CHARS = 200_000;

export const SubmitSchema = z.object({
  kind: z.enum(["form", "text"]),
  request: z.record(z.string(), z.unknown()),
  view: z.record(z.string(), z.unknown()).nullish(),
  notify_email: z.boolean().optional(),
}).refine((b) => JSON.stringify(b).length <= MAX_JSON_CHARS);
export type Submit = z.infer<typeof SubmitSchema>;

type Work = (run: PlanRun | null, send: StreamSend) => Promise<void>;
type Refused = { status: number; body: { data: null; error: PlanFailure & { allowance?: PlanAllowance; job_id?: string } } };

async function check(user: { id: number; is_admin?: boolean }, s: Submit): Promise<{ work: Work; asked: string; request: unknown } | Refused> {
  if (s.kind === "form") {
    const prepared = await prepareForm(s.request);
    if ("error" in prepared) return { status: prepared.status, body: { data: null, error: prepared.error } };
    const { plan } = prepared;
    return { work: (run, send) => runFormPlan(plan, user.id, run, send), asked: wizardRequestText(plan.input, plan.region.name), request: s.request };
  }
  const parsed = TextPlanSchema.safeParse(s.request);
  if (!parsed.success) return { status: 400, body: { data: null, error: { code: "VALIDATION_ERROR", message: TEXT_PLAN_INVALID } } };
  const asked = parsed.data.understanding?.said.join(". ") || parsed.data.query || "טיול במילים שלי";
  return { work: (run, send) => runTextPlan(parsed.data, user, run, send), asked, request: parsed.data };
}

export async function submitPlan(req: Request, user: { id: number; is_admin?: boolean }, s: Submit): Promise<{ id: string } | Refused> {
  const ok = await check(user, s);
  if ("body" in ok) return ok;
  const running = await runningJobId(user.id);
  if (running) return { status: 409, body: runningRefusal(running) };

  let run: AiRun | null = null;
  if (routePlanner() === "agents") {
    await rememberDevice(req as Parameters<typeof rememberDevice>[0], user.id);
    const started = await startPlan(user, s.kind === "form" ? "plan_form" : "plan_text", true);
    if ("refused" in started) {
      const { status, code, message, allowance } = started.refused;
      return { status, body: { data: null, error: { code, message, allowance } } };
    }
    run = started.run;
  }
  const id = randomUUID();
  let created = false;
  try {
    created = await createJob({ id, userId: user.id, kind: s.kind, asked: ok.asked, request: ok.request, view: s.view ?? null, runId: run?.id ?? null, notifyEmail: s.notify_email ?? null });
  } finally {
    if (!created) await run?.finish(false);
  }
  if (!created) return { status: 409, body: runningRefusal((await runningJobId(user.id)) ?? "") };
  // Keeps the function alive after the answer is sent, whether or not the user is still there.
  after(() => runJob({ id, userId: user.id }, run, ok.work));
  return { id };
}
