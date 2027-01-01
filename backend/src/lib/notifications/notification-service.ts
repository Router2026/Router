// In-site notifications (migration 0036): the bell and /notifications.

import { rawDb } from "@/lib/db/raw-client";
import { userImageSql } from "@/lib/users/user-image";
import { PUBLIC_NAME, PUBLIC_USERNAME } from "@/lib/users/public-name";

export type NotificationType = "new_route" | "new_report" | "new_follower" | "report_confirmed" | "credits" | "ai_budget" | "route_review" | "plan_ready" | "plan_failed";

export interface Notification {
  id: number;
  type: NotificationType;
  body: string | null;
  route_id: number | null;
  route_name: string | null;
  report_id: number | null;
  report_place: string | null;
  report_location_id: number | null;
  actor_id: number | null;
  actor_name: string | null;
  actor_username: string | null;
  actor_avatar: string | null;
  actor_badge: string | null;
  /** The AI plan this is about (migration 0040). */
  plan_job_id: string | null;
  created_at: Date;
  read: boolean;
}

const PAGE = 50;

export async function listNotifications(userId: number): Promise<{ items: Notification[]; unread: number }> {
  const [items, unread] = await Promise.all([
    rawDb.query<Notification>(
      `SELECT n.id::int AS id, n.type, n.body, n.route_id, r.name AS route_name,
              n.report_id, COALESCE(l.name, cr.poi_name) AS report_place, cr.location_id AS report_location_id,
              n.actor_id, CASE WHEN u.id IS NOT NULL THEN ${PUBLIC_NAME} END AS actor_name,
              ${PUBLIC_USERNAME} AS actor_username, ${userImageSql("avatar")} AS actor_avatar, u.badge_type AS actor_badge,
              to_jsonb(n)->>'plan_job_id' AS plan_job_id, n.created_at, n.read_at IS NOT NULL AS read
       FROM   notifications n
       LEFT   JOIN users u ON u.id = n.actor_id
       LEFT   JOIN routes r ON r.id = n.route_id
       LEFT   JOIN community_reports cr ON cr.id = n.report_id
       LEFT   JOIN locations l ON l.id = cr.location_id
       WHERE  n.user_id = $1 AND (n.type <> 'new_route' OR r.is_public)
       ORDER  BY n.id DESC LIMIT ${PAGE}`,
      [userId],
    ),
    countUnread(userId),
  ]);
  return { items: items.rows, unread };
}

export async function countUnread(userId: number): Promise<number> {
  const { rows } = await rawDb.query<{ n: number }>(
    `SELECT COUNT(*)::int AS n FROM notifications n LEFT JOIN routes r ON r.id = n.route_id
     WHERE n.user_id = $1 AND n.read_at IS NULL AND (n.type <> 'new_route' OR r.is_public)`, [userId]);
  return rows[0]?.n ?? 0;
}

export async function markAllRead(userId: number): Promise<void> {
  await rawDb.query(`UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL`, [userId]);
}

/** A notification must never fail the action it is about. */
async function quietly(what: string, work: Promise<unknown>): Promise<void> {
  try { await work; } catch (err) { console.error(`[notifications] ${what}`, err); }
}

/** Tells everyone who follows `actorId` about their new public route or report. */
export function notifyFollowers(actorId: number, about: { route: number } | { report: number }): Promise<void> {
  const isRoute = "route" in about;
  return quietly("followers", rawDb.query(
    `INSERT INTO notifications (user_id, type, actor_id, ${isRoute ? "route_id" : "report_id"})
     SELECT follower_id, $2, $1, $3 FROM user_follows WHERE followed_id = $1
     ON CONFLICT DO NOTHING`,
    [actorId, isRoute ? "new_route" : "new_report", isRoute ? about.route : about.report],
  ));
}

export function notifyUser(userId: number, type: NotificationType, about: { actor?: number; route?: number; report?: number; body?: string }): Promise<void> {
  return quietly(type, rawDb.query(
    `INSERT INTO notifications (user_id, type, actor_id, route_id, report_id, body) VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT DO NOTHING`,
    [userId, type, about.actor ?? null, about.route ?? null, about.report ?? null, about.body?.slice(0, 300) ?? null],
  ));
}

/** The AI plan is ready, or didn't work out. The text is ours and the title; the row opens the plan. */
export function notifyPlan(userId: number, jobId: string, type: "plan_ready" | "plan_failed", body: string): Promise<void> {
  return quietly(type, rawDb.query(
    `INSERT INTO notifications (user_id, type, body, plan_job_id) VALUES ($1, $2, $3, $4)`, [userId, type, body.slice(0, 300), jobId]));
}

export function notifyAdmins(type: NotificationType, body: string): Promise<void> {
  return quietly(type, rawDb.query(
    `INSERT INTO notifications (user_id, type, body) SELECT id, $1, $2 FROM users WHERE is_admin = TRUE`, [type, body.slice(0, 300)]));
}
