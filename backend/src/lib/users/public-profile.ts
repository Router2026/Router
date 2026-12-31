// What anyone may see about a user: the public page at /u/<username>.

import { rawDb } from "@/lib/db/raw-client";
import { getProfile, type PublicProfile } from "./profile-service";
import { PUBLIC_NAME } from "./public-name";
import { isFollowing } from "./follow-service";
import { getPublicTrips, type PublicTrip } from "@/lib/public-trips/public-trips-service";
import type { CommunityPoiRow } from "@/lib/community-poi/types";

export interface PublicReport {
  id: number;
  location_id: number | null;
  poi_name: string | null;
  report_type: string;
  severity: string;
  content: string;
  upvotes: number;
  /** Another traveller confirmed it. */
  verified: boolean;
  created_at: Date;
}

export interface PublicUserPage {
  /** `username` is null when it is an email address: the page is then reached by id. */
  profile: Omit<PublicProfile, "username" | "is_admin"> & { username: string | null; name: string };
  trips: PublicTrip[];
  community_pois: Pick<CommunityPoiRow, "id" | "name" | "category" | "region" | "photos" | "status" | "created_at">[];
  /** Newest first, up to REPORTS_SHOWN. */
  reports: PublicReport[];
  /** The signed-in viewer follows this person. */
  is_following: boolean;
}

export const REPORTS_SHOWN = 20;
// Someone who reported without a name didn't sign it: it isn't listed under theirs.
const SIGNED = "cr.user_id = $1 AND cr.reporter_name <> 'אנונימי'";

const notEmail = (s: string | null): string | null => (s && !s.includes("@") ? s : null);

/** The id behind /u/<username>, whatever the letter case. An email never finds anyone. */
export async function findUserIdByUsername(username: string): Promise<number | null> {
  const name = username.trim();
  if (!name || name.length > 100 || name.includes("@")) return null;
  const { rows } = await rawDb.query<{ id: number }>(
    `SELECT id FROM users WHERE LOWER(username) = LOWER($1) ORDER BY (username = $1) DESC, id LIMIT 1`,
    [name],
  );
  return rows[0]?.id ?? null;
}

export async function getPublicUserPage(userId: number, viewerId: number | null = null): Promise<PublicUserPage | null> {
  const [profile, name, trips, pois, reports, reportCount, following] = await Promise.all([
    getProfile(userId),
    rawDb.query<{ name: string }>(`SELECT ${PUBLIC_NAME} AS name FROM users u WHERE u.id = $1`, [userId]),
    getPublicTrips({ user_id: userId, limit: 50 }),
    rawDb.query<PublicUserPage["community_pois"][number]>(
      `SELECT id, name, category, region, photos, status, created_at
       FROM   community_pois WHERE user_id = $1 AND status = 'approved' ORDER BY created_at DESC`,
      [userId],
    ),
    rawDb.query<PublicReport>(
      `SELECT cr.id, cr.location_id, COALESCE(l.name, cr.poi_name) AS poi_name, cr.report_type, cr.severity,
              cr.content, cr.upvotes, cr.created_at,
              EXISTS (SELECT 1 FROM report_confirmations c WHERE c.report_id = cr.id AND c.user_id <> cr.user_id) AS verified
       FROM   community_reports cr LEFT JOIN locations l ON l.id = cr.location_id
       WHERE  ${SIGNED} ORDER BY cr.created_at DESC LIMIT ${REPORTS_SHOWN}`,
      [userId],
    ),
    rawDb.query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM community_reports cr WHERE ${SIGNED}`, [userId]),
    viewerId ? isFollowing(viewerId, userId) : false,
  ]);
  if (!profile) return null;

  const { is_admin: _admin, ...shown } = profile;
  return {
    profile: {
      ...shown,
      username: notEmail(profile.username),
      full_name: notEmail(profile.full_name),
      name: notEmail(name.rows[0]?.name ?? null) ?? "מטייל",
      reports_count: reportCount.rows[0]?.n ?? 0,
      // Only what the page lists: private routes and places waiting for approval are nobody else's business.
      trips_count: trips.length,
      places_count: pois.rows.length,
    },
    trips,
    community_pois: pois.rows,
    reports: reports.rows,
    is_following: following,
  };
}
