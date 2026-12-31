// An admin's look at published routes. A route is public as soon as it is published; approving it is what
// earns its creator credits, and rejecting it takes it off the community page (and takes the credits back).

import { rawDb } from "@/lib/db/raw-client";
import { syncRouteCredits } from "@/lib/ai-credits/contributions";
import { notifyUser } from "@/lib/notifications/notification-service";
import { PUBLIC_NAME } from "@/lib/users/public-name";
import { invalidatePublicTripsCache } from "./feed-cache";

export interface RouteToReview { id: number; name: string; user_id: number; creator_name: string; description: string | null; stops: string[]; review_status: string | null; created_at: Date }

/** Waiting for review, oldest first; `reviewed` lists the last ones decided. */
export async function listRoutesToReview(which: "pending" | "reviewed"): Promise<RouteToReview[]> {
  const { rows } = await rawDb.query<RouteToReview>(
    `SELECT r.id, r.name, r.user_id, ${PUBLIC_NAME} AS creator_name, LEFT(COALESCE(r.user_description, r.description), 400) AS description,
            r.review_status, r.created_at,
            ARRAY(SELECT COALESCE(l.name, rs.poi_name, '') FROM route_stops rs LEFT JOIN locations l ON l.id = rs.location_id WHERE rs.route_id = r.id ORDER BY rs.order_index) AS stops
     FROM routes r JOIN users u ON u.id = r.user_id
     WHERE ${which === "pending" ? "r.review_status = 'pending' AND r.is_public" : "r.review_status IN ('approved', 'rejected')"}
     ORDER BY ${which === "pending" ? "r.created_at" : "r.reviewed_at DESC"} LIMIT 100`);
  return rows;
}

export async function reviewRoute(routeId: number, adminId: number, approve: boolean, note: string): Promise<boolean> {
  const { rows } = await rawDb.query<{ user_id: number; name: string }>(
    `UPDATE routes SET review_status = $2::text, reviewed_by = $3, reviewed_at = now(), is_public = is_public AND $2::text = 'approved'
     WHERE id = $1 AND user_id IS NOT NULL AND (is_public OR review_status IS NOT NULL) RETURNING user_id, name`,
    [routeId, approve ? "approved" : "rejected", adminId]);
  if (!rows.length) return false;
  invalidatePublicTripsCache();
  await syncRouteCredits(routeId, rows[0].user_id);
  if (!approve) {
    // Without route_id: the notification about a route is unique, and this one must arrive each time.
    await notifyUser(rows[0].user_id, "route_review", { body: `המסלול "${rows[0].name.slice(0, 80)}" הוסר מעמוד הקהילה${note ? `: ${note}` : ""}. הוא עדיין שמור אצלך, ואפשר לתקן ולפרסם שוב.` });
  }
  return true;
}
