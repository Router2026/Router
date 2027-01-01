// The planning requests that run in the background (migration 0040): one row per request, written as the
// agents go. Every change to a running row checks that it still runs, so a canceled one can't come back.

import { rawDb } from "@/lib/db/raw-client";
import { notifyPlan } from "@/lib/notifications/notification-service";

export type PlanJobKind = "form" | "text";
export type PlanJobStatus = "running" | "ready" | "failed" | "canceled";

export interface PlanStep { step: string; phase: "start" | "done"; detail?: string; /** ms since 1970 */ at: number }

export interface PlanJobRow {
  id: string;
  kind: PlanJobKind;
  status: PlanJobStatus;
  title: string;
  asked: string;
  steps: PlanStep[];
  error_code: string | null;
  error_message: string | null;
  route_id: number | null;
  notify_email: boolean;
  created_at: Date;
  finished_at: Date | null;
}
export interface PlanJobDetail extends PlanJobRow {
  request: unknown; view: unknown; draft: unknown; result: unknown;
  /** The account's address is verified, so it may get an email. */
  verified: boolean;
}

/** A run can't outlive its function (maxDuration 120 s): still "running" after this, it was cut off. */
const LOST_AFTER_S = 150;
const KEPT_DAYS = 180;
const CLEANUP_EVERY_N = 50;
const LIST_MAX = 50;
/** Somebody saw the progress this recently: no email needed. */
const WATCHING_S = 15;

const ROW = `j.id, j.kind, j.status, j.title, j.asked, CASE WHEN j.status = 'running' THEN j.steps ELSE '[]'::jsonb END AS steps, j.error_code, j.error_message, j.route_id, j.notify_email, j.created_at, j.finished_at`;
const LOST_MESSAGE = "התכנון נקטע באמצע. לא חויבת, ואפשר לנסות שוב.";

/** Closes requests whose server went away, so their owners can try again. Nothing was charged for them. */
export async function closeLost(): Promise<void> {
  const { rows } = await rawDb.query<{ id: string; user_id: number; title: string; run_id: string | null }>(
    `UPDATE plan_jobs SET status = 'failed', error_code = 'INTERRUPTED', error_message = $1, finished_at = now(), draft = NULL
     WHERE status = 'running' AND created_at < now() - interval '${LOST_AFTER_S} seconds' RETURNING id, user_id, title, run_id`, [LOST_MESSAGE]);
  for (const r of rows) {
    if (r.run_id) await rawDb.query(`UPDATE ai_runs SET status = 'failed', finished_at = now() WHERE id = $1 AND status = 'running'`, [r.run_id]);
    await notifyPlan(r.user_id, r.id, "plan_failed", `"${r.title}": ${LOST_MESSAGE}`);
  }
}

export interface NewPlanJob {
  id: string; userId: number; kind: PlanJobKind; asked: string; request: unknown; view: unknown; runId: string | null;
  /** null: as in the last request. */
  notifyEmail: boolean | null;
}

/** False when another request of this user is running (the unique index decides, so two at once can't both start). */
export async function createJob(j: NewPlanJob): Promise<boolean> {
  const { rows } = await rawDb.query(
    `INSERT INTO plan_jobs (id, user_id, kind, title, asked, request, view, run_id, notify_email, watched_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8,
             COALESCE($9, (SELECT p.notify_email FROM plan_jobs p WHERE p.user_id = $2 ORDER BY p.created_at DESC LIMIT 1), false), now())
     ON CONFLICT (user_id) WHERE status = 'running' DO NOTHING RETURNING id`,
    [j.id, j.userId, j.kind, j.asked.slice(0, 80), j.asked.slice(0, 500), JSON.stringify(j.request), j.view == null ? null : JSON.stringify(j.view), j.runId, j.notifyEmail]);
  if (Math.random() < 1 / CLEANUP_EVERY_N) {
    void rawDb.query(`DELETE FROM plan_jobs WHERE created_at < now() - interval '${KEPT_DAYS} days'`).catch((err: unknown) => console.warn("[plan-jobs] cleanup", err));
  }
  return rows.length > 0;
}

/** Null also when it can't be read: then the unique index still stops a second one. */
export async function runningJobId(userId: number): Promise<string | null> {
  try {
    await closeLost();
    const { rows } = await rawDb.query<{ id: string }>(`SELECT id FROM plan_jobs WHERE user_id = $1 AND status = 'running'`, [userId]);
    return rows[0]?.id ?? null;
  } catch (err) {
    console.error("[plan-jobs] reading the running plan", err);
    return null;
  }
}

export const runningRefusal = (jobId: string) => ({
  data: null, error: { code: "PLAN_RUNNING", message: "כבר יש תכנון אחד בעבודה. אפשר לחכות שיסתיים, או לבטל אותו ולהתחיל חדש.", job_id: jobId },
});

export async function listJobs(userId: number): Promise<PlanJobRow[]> {
  await closeLost();
  const { rows } = await rawDb.query<PlanJobRow>(`SELECT ${ROW} FROM plan_jobs j WHERE j.user_id = $1 ORDER BY j.created_at DESC LIMIT ${LIST_MAX}`, [userId]);
  return rows;
}

export async function getJob(userId: number, id: string): Promise<PlanJobDetail | null> {
  await closeLost();
  const { rows } = await rawDb.query<PlanJobDetail>(
    `SELECT ${ROW}, j.request, j.view, j.draft, j.result, COALESCE(u.email_verified, false) AS verified
     FROM plan_jobs j JOIN users u ON u.id = j.user_id WHERE j.id = $1 AND j.user_id = $2`, [id, userId]);
  return rows[0] ?? null;
}

/** The progress is on somebody's screen right now. */
export async function markWatched(userId: number, id: string): Promise<void> {
  await rawDb.query(
    `UPDATE plan_jobs SET watched_at = now() WHERE id = $1 AND user_id = $2 AND status = 'running' AND (watched_at IS NULL OR watched_at < now() - interval '5 seconds')`, [id, userId]);
}

/** False: it doesn't run any more (canceled or closed), so the work should stop. */
export async function saveProgress(id: string, steps: PlanStep[], draft: unknown): Promise<boolean> {
  const { rows } = await rawDb.query(
    `UPDATE plan_jobs SET steps = $2, draft = $3 WHERE id = $1 AND status = 'running' RETURNING id`, [id, JSON.stringify(steps), draft == null ? null : JSON.stringify(draft)]);
  return rows.length > 0;
}

export async function isRunning(id: string): Promise<boolean> {
  return (await rawDb.query(`SELECT 1 FROM plan_jobs WHERE id = $1 AND status = 'running'`, [id])).rows.length > 0;
}

export interface Outcome { status: "ready" | "failed"; title?: string; result?: unknown; code?: string; message?: string }

/** Ends a running request once. False: somebody ended it first. */
export async function settleJob(id: string, o: Outcome): Promise<{ title: string; email: string | null } | null> {
  const { rows } = await rawDb.query<{ title: string; email: string | null }>(
    `UPDATE plan_jobs j SET status = $2, title = COALESCE($3, j.title), result = $4, error_code = $5, error_message = $6, finished_at = now(), draft = NULL
     FROM users u WHERE j.id = $1 AND j.status = 'running' AND u.id = j.user_id
     RETURNING j.title, CASE WHEN j.notify_email AND u.email_verified AND (j.watched_at IS NULL OR j.watched_at < now() - interval '${WATCHING_S} seconds') THEN u.email END AS email`,
    [id, o.status, o.title?.slice(0, 200) || null, o.result == null ? null : JSON.stringify(o.result), o.code ?? null, o.message?.slice(0, 500) ?? null]);
  return rows[0] ?? null;
}

export async function cancelJob(userId: number, id: string): Promise<boolean> {
  const { rows } = await rawDb.query(
    `UPDATE plan_jobs SET status = 'canceled', finished_at = now(), draft = NULL WHERE id = $1 AND user_id = $2 AND status = 'running' RETURNING id`, [id, userId]);
  return rows.length > 0;
}

/** A running one has to be canceled first. */
export async function deleteJob(userId: number, id: string): Promise<boolean> {
  const { rows } = await rawDb.query(`DELETE FROM plan_jobs WHERE id = $1 AND user_id = $2 AND status <> 'running' RETURNING id`, [id, userId]);
  return rows.length > 0;
}

export interface JobPatch { notify_email?: boolean; route_id?: number; seen?: true }

export async function patchJob(userId: number, id: string, p: JobPatch): Promise<void> {
  if (p.notify_email !== undefined) await rawDb.query(`UPDATE plan_jobs SET notify_email = $3 WHERE id = $1 AND user_id = $2`, [id, userId, p.notify_email]);
  // Only a route of the same user can be what a plan became.
  if (p.route_id !== undefined) {
    await rawDb.query(`UPDATE plan_jobs SET route_id = r.id FROM routes r WHERE plan_jobs.id = $1 AND plan_jobs.user_id = $2 AND r.id = $3 AND r.user_id = $2`, [id, userId, p.route_id]);
  }
  if (p.seen) await rawDb.query(`UPDATE notifications SET read_at = now() WHERE user_id = $2 AND plan_job_id = $1 AND read_at IS NULL`, [id, userId]);
}
