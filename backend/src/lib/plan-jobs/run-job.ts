// Runs one planning request to its end, with nobody waiting on the line: progress goes to the row, the
// plan is charged only if it was really delivered, and the user is told.

import type { StreamSend } from "@/lib/api/ndjson";
import type { PlanRun } from "@/lib/ai-credits/plans";
import { canSendEmail, sendPlanReadyEmail } from "@/lib/email/mailer";
import { notifyPlan } from "@/lib/notifications/notification-service";
import { PlanCanceledError } from "./canceled";
import { isRunning, saveProgress, settleJob, type Outcome, type PlanStep } from "./store";

/** How soon a cancel reaches agents that are in the middle of a long step. */
const CANCEL_CHECK_MS = 2_500;

type Line =
  | { type: "step"; step: string; phase: "start" | "done"; detail?: string }
  | { type: "draft"; data: unknown }
  | { type: "result"; data: unknown }
  | { type: "needs_input"; data: { reply?: { recap?: string; question?: { text?: string } | null }; issue?: { message: string } } }
  | { type: "error"; code: string; message: string };

const FAILED: Outcome = { status: "failed", code: "GENERATION_ERROR", message: "לא הצלחתי לבנות מסלול כרגע. אפשר לנסות שוב בעוד רגע." };

/** The day's name: the form's route has `name`, the free-text plan has `plan.title`. */
function titleOf(data: unknown): string | undefined {
  const d = data as { name?: string; plan?: { title?: string } } | null;
  return d?.plan?.title || d?.name || undefined;
}

function outcomeOf(last: Line | null): Outcome {
  if (last?.type === "result") return { status: "ready", title: titleOf(last.data), result: last.data };
  if (last?.type === "needs_input") {
    const { issue, reply } = last.data;
    return { status: "failed", code: "NEEDS_INPUT", message: issue?.message ?? reply?.question?.text ?? "חסר פרט אחד כדי לתכנן.", result: last.data };
  }
  return last?.type === "error" ? { status: "failed", code: last.code, message: last.message } : FAILED;
}

export async function runJob(
  job: { id: string; userId: number }, run: PlanRun | null, work: (run: PlanRun | null, send: StreamSend) => Promise<void>,
): Promise<void> {
  const steps: PlanStep[] = [];
  let draft: unknown = null;
  let last: Line | null = null;
  let stopped = false;
  let dirty = false;
  let writing: Promise<void> | null = null;

  // One write at a time; what comes meanwhile goes with the next one. A write that fails is only progress lost.
  const flush = (): Promise<void> => (writing ??= (async () => {
    while (dirty && !stopped) {
      dirty = false;
      try { if (!(await saveProgress(job.id, steps, draft))) stopped = true; } catch (err) { console.warn("[plan-jobs] progress not saved", err); }
    }
  })().finally(() => { writing = null; }));

  const send: StreamSend = (obj) => {
    if (stopped) throw new PlanCanceledError();
    const line = obj as Line;
    if (line.type === "step") steps.push({ step: line.step, phase: line.phase, ...(line.detail ? { detail: line.detail } : {}), at: Date.now() });
    else if (line.type === "draft") draft = line.data;
    else { last = line; return; }
    dirty = true;
    void flush();
  };
  const watch = setInterval(() => { void isRunning(job.id).then((yes) => { if (!yes) stopped = true; }, () => undefined); }, CANCEL_CHECK_MS);

  // The work says whether the agents made the day; it is charged only after the day is saved as ready.
  let byAgents = false;
  const held: PlanRun | null = run && { id: run.id, track: (fn) => run.track(fn), finish: async (ok) => { byAgents = ok; } };
  try {
    await work(held, send);
  } catch (err) {
    if (!(err instanceof PlanCanceledError)) console.error("[plan-jobs] the plan failed", err);
    last = null;
  } finally {
    clearInterval(watch);
    await writing;
  }

  const outcome = outcomeOf(last);
  let settled: Awaited<ReturnType<typeof settleJob>> = null;
  if (!stopped) {
    try { settled = await settleJob(job.id, outcome); }
    catch (err) {
      console.error("[plan-jobs] saving the result failed; once more", err);
      settled = await settleJob(job.id, outcome).catch((e: unknown) => { console.error("[plan-jobs] the result is lost", e); return null; });
    }
  }
  const ready = !!settled && outcome.status === "ready";
  await run?.finish(ready && byAgents);
  if (!settled) return;

  if (!ready) {
    await notifyPlan(job.userId, job.id, "plan_failed", outcome.code === "NEEDS_INPUT" ? `צריך החלטה שלך כדי לתכנן: ${outcome.message}` : `התכנון "${settled.title}" לא הצליח, ולא חויבת. ${outcome.message}`);
    return;
  }
  await notifyPlan(job.userId, job.id, "plan_ready", `המסלול "${settled.title}" מוכן`);
  if (settled.email && canSendEmail()) {
    try { await sendPlanReadyEmail(settled.email, job.id, settled.title); } catch (err) { console.error("[plan-jobs] the email wasn't sent", err); }
  }
}
