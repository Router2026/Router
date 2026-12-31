// src/lib/users/user-service.ts

import { rawDb } from "@/lib/db/raw-client";
import { CONTRIBUTION_COUNTS } from "./profile-service";
import { PUBLIC_NAME, PUBLIC_USERNAME } from "./public-name";

export interface RouterUser {
  id:            number;
  email:         string;
  full_name:     string;
  display_name:  string;
  username:      string;
  badge_type:    string | null;
  reports_count: number;
  reviews_count: number;
  trips_count:   number;
  created_at:    Date;
}

function rowToUser(row: Record<string, unknown>): RouterUser {
  return {
    id:            row.id            as number,
    email:         (row.email        as string) || "",
    full_name:     (row.full_name    as string) || "",
    display_name:  (row.full_name    as string) || (row.username as string) || "",
    username:      (row.username     as string) || "",
    badge_type:    (row.badge_type   as string) || null,
    reports_count: (row.reports_count as number) || 0,
    reviews_count: (row.reviews_count as number) || 0,
    trips_count:   (row.trips_count   as number) || 0,
    created_at:    row.created_at    as Date,
  };
}

export async function getCurrentUser(): Promise<RouterUser | null> {
  const { rows } = await rawDb.query(
    `SELECT id, email, full_name, username, badge_type, reports_count, reviews_count, trips_count, created_at
     FROM   users WHERE id = 1 LIMIT 1`
  );
  return rows.length ? rowToUser(rows[0]) : null;
}

export interface Contributor {
  id: number;
  name: string;
  username: string | null;
  badge_type: string | null;
  published_count: number;
  reports_count: number;
  verified_reports: number;
  likes_received: number;
}

/**
 * Who gave the community most: published routes, field reports, and what others thought of them.
 * Public, also without an account: no email addresses. Only people who did contribute.
 */
export async function getLeaderboard(): Promise<Contributor[]> {
  const { rows } = await rawDb.query<Contributor>(
    `SELECT * FROM (
       SELECT u.id, ${PUBLIC_NAME} AS name, ${PUBLIC_USERNAME} AS username, u.badge_type,
              (SELECT COUNT(*)::int FROM community_reports cr WHERE cr.user_id = u.id) AS reports_count,
              ${CONTRIBUTION_COUNTS}
       FROM users u
     ) c
     WHERE published_count + reports_count > 0
     ORDER BY published_count + verified_reports DESC, published_count + reports_count DESC, likes_received DESC, id
     LIMIT 50`
  );
  return rows;
}

export async function getStats(): Promise<{
  total_locations: number;
  total_regions:   number;
}> {
  // Real counts only. There used to be an average rating here with a made-up 4.8 fallback,
  // blending Google and Router ratings; it had no honest source, so it is gone.
  const { rows } = await rawDb.query(
    `SELECT
       (SELECT COUNT(*)::int FROM locations) AS total_locations,
       (SELECT COUNT(*)::int FROM regions)   AS total_regions`
  );
  return {
    total_locations: (rows[0].total_locations as number) || 0,
    total_regions:   (rows[0].total_regions   as number) || 0,
  };
}
