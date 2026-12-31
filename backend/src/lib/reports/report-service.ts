// src/lib/reports/report-service.ts
// Updated to include explicit user_id linkage (Feature 2).
// Performance: getReports now accepts server-side type filter + pagination (limit/offset).

import { rawDb } from "@/lib/db/raw-client";
import { syncReportCredits } from "@/lib/ai-credits/contributions";
import { notifyFollowers, notifyUser } from "@/lib/notifications/notification-service";

export interface CommunityReport {
  id: number;
  user_id?: number | null;
  location_id?: number | null;
  poi_name?: string | null;
  report_type: string;
  severity: string;
  content: string;
  reporter_name: string;
  upvotes: number;
  /** The reporter's official badge ("router"), if any. */
  reporter_badge?: string | null;
  reporter_username?: string | null;
  /** Another traveller confirmed it. */
  verified?: boolean;
  created_at: Date;
}

export interface GetReportsOptions {
  locationId?: number;
  reportType?: string;   // server-side filter — avoids loading all rows for one type
  limit?: number;        // default 50, max 100
  offset?: number;       // default 0
}

export async function getReports(opts: GetReportsOptions = {}): Promise<CommunityReport[]> {
  const { locationId, reportType, limit = 50, offset = 0 } = opts;
  const safeLimit = Math.min(limit, 100);
  const safeOffset = Math.max(offset, 0);

  const conditions: string[] = [];
  const params: unknown[] = [];

  if (locationId !== undefined) {
    params.push(locationId);
    conditions.push(`location_id = $${params.length}`);
  }
  if (reportType) {
    params.push(reportType);
    conditions.push(`report_type = $${params.length}`);
  }

  const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

  params.push(safeLimit, safeOffset);
  const limitIdx = params.length - 1;
  const offsetIdx = params.length;

  // Explicit column list — avoids pulling large unused columns in list views
  const { rows } = await rawDb.query<CommunityReport>(
    `SELECT id, user_id, location_id, poi_name, report_type, severity,
            content, reporter_name, upvotes, created_at,
            CASE WHEN reporter_name <> 'אנונימי' THEN (SELECT u.badge_type FROM users u WHERE u.id = cr.user_id) END AS reporter_badge,
            CASE WHEN reporter_name <> 'אנונימי' THEN (SELECT u.username FROM users u WHERE u.id = cr.user_id AND u.username NOT LIKE '%@%') END AS reporter_username,
            EXISTS (SELECT 1 FROM report_confirmations c WHERE c.report_id = cr.id AND c.user_id IS DISTINCT FROM cr.user_id) AS verified
     FROM community_reports cr
     ${where}
     ORDER BY created_at DESC
     LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
    params
  );
  return rows;
}

export interface CreateReportInput {
  /** ID of the authenticated user submitting the report */
  user_id?: number | null;
  /** Resolved FK to the locations table */
  location_id?: number | null;
  /** Fallback name when the location is not yet in the DB */
  poi_name?: string | null;
  report_type: string;
  severity?: string;
  content: string;
  reporter_name?: string;
}

export async function createReport(data: CreateReportInput): Promise<CommunityReport> {
  const { rows } = await rawDb.query<CommunityReport>(
    `INSERT INTO community_reports
       (user_id, location_id, poi_name, report_type, severity, content, reporter_name)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING *`,
    [
      data.user_id ?? null,
      data.location_id ?? null,
      data.poi_name ?? null,
      data.report_type,
      data.severity ?? "בינונית",
      data.content,
      data.reporter_name ?? "אנונימי",
    ]
  );

  // Increment the user's report counter
  if (data.user_id) {
    await rawDb.query(
      `UPDATE users
       SET reports_count = reports_count + 1
       WHERE id = $1`,
      [data.user_id]
    );
    // Someone who chose not to sign it isn't announced to the people who follow them.
    if (rows[0].reporter_name !== "אנונימי") await notifyFollowers(data.user_id, { report: rows[0].id });
  }

  return rows[0];
}

/** The newest reports on a route's stops. */
export async function getRouteReports(routeId: number): Promise<CommunityReport[]> {
  const { rows } = await rawDb.query<CommunityReport>(
    `SELECT cr.id, cr.user_id, cr.location_id, COALESCE(l.name, cr.poi_name) AS poi_name, cr.report_type, cr.severity,
            cr.content, cr.reporter_name, cr.upvotes, cr.created_at,
            CASE WHEN cr.reporter_name <> 'אנונימי' THEN u.badge_type END AS reporter_badge,
            EXISTS (SELECT 1 FROM report_confirmations c WHERE c.report_id = cr.id AND c.user_id IS DISTINCT FROM cr.user_id) AS verified
     FROM community_reports cr LEFT JOIN locations l ON l.id = cr.location_id LEFT JOIN users u ON u.id = cr.user_id
     WHERE cr.location_id IN (SELECT location_id FROM route_stops WHERE route_id = $1) AND cr.created_at > now() - interval '60 days'
     ORDER BY cr.created_at DESC LIMIT 10`, [routeId]);
  return rows;
}

/** The ids, among the newest reports, that this user confirmed. */
export async function getConfirmedReportIds(userId: number): Promise<number[]> {
  const { rows } = await rawDb.query<{ report_id: number }>(
    `SELECT report_id FROM report_confirmations WHERE user_id = $1 ORDER BY created_at DESC LIMIT 500`, [userId]);
  return rows.map(r => r.report_id);
}

/**
 * "I saw it too": once per person, not on your own report. (It used to be a counter anyone could
 * raise, without an account and any number of times.) `upvotes` moves by one with each row, and
 * keeps the confirmations from before they were recorded.
 */
export async function confirmReport(id: number, userId: number, confirm: boolean): Promise<{ upvotes: number; confirmed: boolean } | null> {
  const { rows: found } = await rawDb.query<{ user_id: number | null }>(`SELECT user_id FROM community_reports WHERE id = $1`, [id]);
  if (!found.length) return null;
  const reporterId = found[0].user_id;
  if (reporterId === userId) throw Object.assign(new Error("You cannot confirm your own report"), { code: "SELF_CONFIRM" });

  const { rows } = await rawDb.query<{ upvotes: number; changed: number }>(
    `WITH changed AS (
       ${confirm
         ? "INSERT INTO report_confirmations (report_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING 1"
         : "DELETE FROM report_confirmations WHERE report_id = $1 AND user_id = $2 RETURNING 1"}
     )
     UPDATE community_reports SET upvotes = GREATEST(0, upvotes ${confirm ? "+" : "-"} (SELECT COUNT(*)::int FROM changed))
     WHERE id = $1 RETURNING upvotes, (SELECT COUNT(*)::int FROM changed) AS changed`,
    [id, userId]
  );
  if (rows[0]?.changed) {
    await syncReportCredits(id, reporterId);
    if (confirm && reporterId) await notifyUser(reporterId, "report_confirmed", { actor: userId, report: id });
  }
  return { upvotes: rows[0]?.upvotes ?? 0, confirmed: confirm };
}

/** The reporter (or an admin) removes a report. False when there is none they may delete. */
export async function deleteReport(id: number, userId: number, isAdmin: boolean): Promise<boolean> {
  const { rows } = await rawDb.query<{ user_id: number | null }>(
    `DELETE FROM community_reports WHERE id = $1 ${isAdmin ? "" : "AND user_id = $2"} RETURNING user_id`,
    isAdmin ? [id] : [id, userId]
  );
  if (!rows.length) return false;
  if (rows[0].user_id) {
    await rawDb.query(`UPDATE users SET reports_count = GREATEST(COALESCE(reports_count, 0) - 1, 0) WHERE id = $1`, [rows[0].user_id]);
    await syncReportCredits(id, rows[0].user_id); // a credit given for it goes back
  }
  return true;
}
