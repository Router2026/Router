// Who may run an AI plan, and what it is paid with: a free plan of the month, then a credit.
// Building a route by hand, search, community routes and reports never come here.

import { randomUUID } from "node:crypto";
import { rawDb } from "@/lib/db/raw-client";
import { newMeter, withRun, type RunMeter } from "./meter";
import { getAiSettings, settingSql } from "./settings";
import { aiAvailable } from "./spend";
import { getBalance, moveCredits, spendCredit } from "./wallet";

/** What a paid plan came from. Only these mark a saved route as made by the AI planner. */
export const PLAN_KINDS = ["plan_form", "plan_text"] as const;
export type PlanKind = (typeof PLAN_KINDS)[number];
export type RunKind = PlanKind | "revise" | "smart_build" | "group_build" | "assistant" | "route_search" | "understand" | "chat";

const MONTH = `date_trunc('month', now() AT TIME ZONE 'Asia/Jerusalem')::date`;
const NEXT_MONTH = `((date_trunc('month', now() AT TIME ZONE 'Asia/Jerusalem') + interval '1 month') AT TIME ZONE 'Asia/Jerusalem')`;
/** The account the free quota belongs to: the oldest verified one with the same mailbox. NULL when $1 isn't verified. */
const QUOTA_ACCOUNT = `(
  SELECT MIN(o.id) FROM users me JOIN users o ON o.email_verified AND email_identity(o.email) = email_identity(me.email)
  WHERE me.id = $1 AND me.email_verified)`;

export interface PlanAllowance {
  verified: boolean;
  free_limit: number;
  free_used: number;
  free_left: number;
  credits: number;
  /** When the free plans renew (first of next month, Israel time). */
  resets_at: string;
}

export async function getAllowance(userId: number): Promise<PlanAllowance> {
  const [settings, credits, usage] = await Promise.all([
    getAiSettings(), getBalance(userId),
    rawDb.query<{ account: number | null; used: number | null; resets_at: Date }>(
      `SELECT a.id AS account, f.used, ${NEXT_MONTH} AS resets_at
       FROM (SELECT ${QUOTA_ACCOUNT} AS id) a
       LEFT JOIN ai_free_usage f ON f.account_id = a.id AND f.month = ${MONTH}`, [userId]),
  ]);
  const row = usage.rows[0];
  const verified = row?.account != null;
  const used = row?.used ?? 0;
  const limit = verified ? settings.free_monthly_plans : 0;
  return {
    verified, credits, free_limit: limit, free_used: Math.min(used, limit), free_left: Math.max(0, limit - used),
    resets_at: new Date(row?.resets_at ?? Date.now()).toISOString(),
  };
}

export type Refusal = { status: number; code: "UNVERIFIED" | "AI_PAUSED" | "AI_QUOTA"; message: string; allowance?: PlanAllowance };

export const AI_PAUSED_MESSAGE = "מתכנן ה-AI בהפסקת תחזוקה קצרה ויחזור מחר. בינתיים אפשר לבנות מסלול לבד, לחפש מקומות ולבחור מסלול מהקהילה.";

function quotaMessage(a: PlanAllowance): string {
  const day = new Intl.DateTimeFormat("he-IL", { timeZone: "Asia/Jerusalem", day: "numeric", month: "long" }).format(new Date(a.resets_at));
  const used = a.free_limit === 1 ? "השתמשת בתכנון ה-AI החינמי של החודש" : `השתמשת בכל ${a.free_limit} תכנוני ה-AI החינמיים של החודש`;
  return `${used}. נשארו 0, והמכסה מתחדשת ב-${day}. אפשר להרוויח קרדיטים לתכנונים נוספים: לפרסם מסלול, לדווח מהשטח או להעלות תמונה למקום שאין לו. בניית מסלול לבד תמיד פתוחה, בלי הגבלה.`;
}

/** What planning code needs from a run. */
export interface PlanRun {
  readonly id: string;
  track<T>(fn: () => Promise<T>): Promise<T>;
  finish(ok: boolean): Promise<void>;
}

/** What a plan is paid with. "later": taken only when the plan is ready (a plan in the background). */
type PaidWith = "free" | "credit" | "none";

export class AiRun implements PlanRun {
  private readonly meter: RunMeter = newMeter();
  private done = false;
  constructor(readonly id: string, private readonly userId: number, private paidWith: PaidWith | "later") {}

  /** Model calls made inside `fn` are counted on this run. */
  track<T>(fn: () => Promise<T>): Promise<T> { return withRun(this.meter, fn); }

  /**
   * Closes the run: writes what it cost, and when the user got no AI plan gives back what they paid.
   * Never throws. The second call does nothing.
   */
  async finish(ok: boolean): Promise<void> {
    if (this.done) return;
    this.done = true;
    this.meter.closed = true;
    const m = this.meter;
    if (this.paidWith === "later") {
      try { this.paidWith = (ok && await takePlan(this.userId, this.id)) || "none"; }
      catch (err) { this.paidWith = "none"; console.error("[ai-run] charging the finished plan failed; it stays free", err); }
    }
    try {
      await rawDb.query(
        `UPDATE ai_runs SET status = $2, model = $3, calls = $4, input_tokens = $5, output_tokens = $6, cost_usd = $7,
                paid_with = $8, finished_at = now() WHERE id = $1`,
        [this.id, ok ? "ok" : "failed", m.model, m.calls, m.inputTokens, m.outputTokens, m.costUsd, ok ? this.paidWith : "none"],
      );
    } catch (err) { console.error("[ai-run] saving the cost failed", err); }
    if (ok) return;
    try {
      if (this.paidWith === "credit") await moveCredits(this.userId, 1, "ai_plan_refund", { ref: `run:${this.id}` });
      if (this.paidWith === "free") {
        await rawDb.query(`UPDATE ai_free_usage SET used = GREATEST(used - 1, 0) WHERE account_id = ${QUOTA_ACCOUNT} AND month = ${MONTH}`, [this.userId]);
      }
    } catch (err) { console.error("[ai-run] giving the plan back failed", err); }
  }
}

async function openRun(id: string, userId: number, kind: RunKind, paidWith: PaidWith | "later"): Promise<AiRun> {
  await rawDb.query(`INSERT INTO ai_runs (id, user_id, kind, paid_with) VALUES ($1, $2, $3, $4)`, [id, userId, kind, paidWith === "later" ? "none" : paidWith]);
  return new AiRun(id, userId, paidWith);
}

/** Takes a free plan of the month. One atomic upsert: two requests at once can't both take the last one. */
async function takeFree(userId: number): Promise<boolean> {
  const { rows } = await rawDb.query<{ used: number }>(
    `INSERT INTO ai_free_usage (account_id, month, used)
     SELECT a.id, ${MONTH}, 1 FROM (SELECT ${QUOTA_ACCOUNT} AS id) a WHERE a.id IS NOT NULL AND ${settingSql("free_monthly_plans")} >= 1
     ON CONFLICT (account_id, month) DO UPDATE SET used = ai_free_usage.used + 1
     WHERE ai_free_usage.used < ${settingSql("free_monthly_plans")}
     RETURNING used`,
    [userId],
  );
  return rows.length > 0;
}

/** Pays for a finished plan: a free one of the month, then a credit. */
async function takePlan(userId: number, runId: string): Promise<"free" | "credit" | null> {
  if (await takeFree(userId)) return "free";
  return (await spendCredit(userId, runId)) ? "credit" : null;
}

/**
 * Starts an AI plan: checks the account and the site's budget, then takes a free plan or a credit.
 * Admins tune the planner, so they aren't charged; the money cap holds for them too.
 * `payLater`: only checks that there is something to pay with; finish(true) takes it.
 */
export async function startPlan(user: { id: number; is_admin?: boolean }, kind: PlanKind, payLater = false): Promise<{ run: AiRun } | { refused: Refusal }> {
  if (!(await aiAvailable())) return { refused: { status: 503, code: "AI_PAUSED", message: AI_PAUSED_MESSAGE } };
  const id = randomUUID();
  if (user.is_admin) return { run: await openRun(id, user.id, kind, "none") };

  if (!payLater && (await takeFree(user.id))) return { run: await openRun(id, user.id, kind, "free") };

  const allowance = await getAllowance(user.id);
  if (!allowance.verified) {
    return { refused: { status: 403, code: "UNVERIFIED", message: "תכנון עם AI פתוח לחשבונות מאומתים. אמתו את כתובת המייל ונסו שוב. בניית מסלול לבד פתוחה תמיד." } };
  }
  if (payLater && (allowance.free_left > 0 || allowance.credits > 0)) return { run: await openRun(id, user.id, kind, "later") };
  if (!payLater && (await spendCredit(user.id, id))) return { run: await openRun(id, user.id, kind, "credit") };
  return { refused: { status: 429, code: "AI_QUOTA", message: quotaMessage(allowance), allowance } };
}

/**
 * A smaller AI step the user isn't charged for (updating a plan, the bucket's write-up, AI route search).
 * `fn` gets false when the budget is used up, or can't be checked, and must then do without a model.
 */
export async function withFreeRun<T>(userId: number, kind: Exclude<RunKind, PlanKind>, fn: (useModel: boolean) => Promise<T>): Promise<T> {
  let run: AiRun | null = null;
  if (await aiAvailable()) {
    try { run = await openRun(randomUUID(), userId, kind, "none"); } catch (err) { console.error("[ai-run] can't record the run; no model", err); }
  }
  if (!run) return fn(false);
  let ok = false;
  try {
    const out = await run.track(() => fn(true));
    ok = true;
    return out;
  } finally {
    await run.finish(ok);
  }
}

/** True when `runId` is an AI plan this user really got: the only thing that marks a route as AI-made. */
export async function isOwnAiPlan(runId: unknown, userId: number | null | undefined): Promise<boolean> {
  if (!userId || typeof runId !== "string" || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(runId)) return false;
  const { rows } = await rawDb.query(
    `SELECT 1 FROM ai_runs WHERE id = $1 AND user_id = $2 AND status = 'ok' AND kind = ANY($3)`, [runId, userId, [...PLAN_KINDS]]);
  return rows.length > 0;
}
