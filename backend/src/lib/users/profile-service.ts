// src/lib/users/profile-service.ts

import { rawDb } from "@/lib/db/raw-client";
import { isUserImageLink, userImageSql } from "./user-image";

export interface PublicProfile {
  id:               number;
  username:         string;
  full_name:        string | null;
  bio:              string | null;
  avatar_url:       string | null;
  cover_image:      string | null;
  favorite_regions: string[] | null;
  instagram:        string | null;
  website:          string | null;
  is_admin:         boolean;
  /** 'router' for an official account; an admin gives it. */
  badge_type:       string | null;
  reports_count:    number;
  reviews_count:    number;
  trips_count:      number;
  /** Places the user added to the community map, any status: the same rows /my-places lists. */
  places_count:     number;
  // What the person gave others, counted from the rows themselves:
  published_count:  number;
  likes_received:   number;
  /** Their reports that another traveller confirmed. */
  verified_reports: number;
  followers_count:  number;
  following_count:  number;
  badges:           ContributionBadge[];
  created_at:       Date;
}

export type ContributionBadge = "route_maker" | "field_eye" | "trusted_reports" | "community_loved";

/** Badges for real contributions. No levels and no progress: a badge says one true thing. */
export function contributionBadges(c: { published_count: number; reports_count: number; verified_reports: number; likes_received: number }): ContributionBadge[] {
  const out: ContributionBadge[] = [];
  if (c.published_count >= 1) out.push("route_maker");
  if (c.reports_count >= 1) out.push("field_eye");
  if (c.verified_reports >= 1) out.push("trusted_reports");
  if (c.likes_received >= 10) out.push("community_loved");
  return out;
}

export interface UpdateProfileInput {
  username?:         string;
  full_name?:        string;
  bio?:              string;
  avatar_url?:       string;
  cover_image?:      string;
  favorite_regions?: string[];
  instagram?:        string;
  website?:          string;
}

// The stored *_count columns drift (not every write path bumps them), so the
// profile counts the rows themselves.
export const CONTRIBUTION_COUNTS = `
            (SELECT COUNT(*)::int FROM routes r WHERE r.user_id = u.id AND r.is_public) AS published_count,
            (SELECT COALESCE(SUM(r.likes_count), 0)::int FROM routes r WHERE r.user_id = u.id AND r.is_public) AS likes_received,
            (SELECT COUNT(*)::int FROM community_reports cr WHERE cr.user_id = u.id
               AND EXISTS (SELECT 1 FROM report_confirmations c WHERE c.report_id = cr.id AND c.user_id <> u.id)) AS verified_reports`;
const LIVE_COUNTS = `(SELECT COUNT(*)::int FROM routes r WHERE r.user_id = u.id) AS trips_count,
            (SELECT COUNT(*)::int FROM reviews rv WHERE rv.user_id = u.id) AS reviews_count,
            (SELECT COUNT(*)::int FROM community_reports cr WHERE cr.user_id = u.id) AS reports_count,
            (SELECT COUNT(*)::int FROM community_pois cp WHERE cp.user_id = u.id) AS places_count,
            ${CONTRIBUTION_COUNTS},
            (SELECT COUNT(*)::int FROM user_follows f WHERE f.followed_id = u.id) AS followers_count,
            (SELECT COUNT(*)::int FROM user_follows f WHERE f.follower_id = u.id) AS following_count`;

function rowToProfile(row: Record<string, unknown>): PublicProfile {
  const counts = {
    published_count:  (row.published_count  as number)  || 0,
    likes_received:   (row.likes_received   as number)  || 0,
    verified_reports: (row.verified_reports as number)  || 0,
    reports_count:    (row.reports_count    as number)  || 0,
  };
  return {
    id:               row.id               as number,
    username:         row.username         as string,
    full_name:        (row.full_name        as string) || null,
    bio:              (row.bio              as string) || null,
    avatar_url:       (row.avatar_url       as string) || null,
    cover_image:      (row.cover_image      as string) || null,
    favorite_regions: (row.favorite_regions as string[]) || null,
    instagram:        (row.instagram        as string) || null,
    website:          (row.website          as string) || null,
    is_admin:         (row.is_admin         as boolean) || false,
    badge_type:       (row.badge_type       as string)  || null,
    ...counts,
    badges:           contributionBadges(counts),
    followers_count:  (row.followers_count  as number)  || 0,
    following_count:  (row.following_count  as number)  || 0,
    reviews_count:    (row.reviews_count    as number)  || 0,
    trips_count:      (row.trips_count      as number)  || 0,
    places_count:     (row.places_count     as number)  || 0,
    created_at:       row.created_at        as Date,
  };
}

export async function getProfile(userId: number): Promise<PublicProfile | null> {
  const { rows } = await rawDb.query(
    `SELECT u.id, u.username, u.full_name, u.bio, ${userImageSql("avatar")} AS avatar_url,
            ${userImageSql("cover")} AS cover_image,
            u.favorite_regions, u.instagram, u.website,
            u.badge_type, u.is_admin, ${LIVE_COUNTS}, u.created_at
     FROM   users u
     WHERE  u.id = $1`,
    [userId]
  );
  return rows.length ? rowToProfile(rows[0]) : null;
}

const USERNAME_RE = /^\w{3,20}$/; // as at sign-up

export async function updateProfile(
  userId: number,
  input: UpdateProfileInput,
): Promise<PublicProfile> {
  // The username is part of the public address (/u/<username>). An old one that breaks the rule may
  // stay as it is, but nobody can switch to one (an email, say).
  if (input.username !== undefined && !USERNAME_RE.test(input.username)) {
    const { rows } = await rawDb.query(`SELECT username FROM users WHERE id = $1`, [userId]);
    if (rows[0]?.username !== input.username) {
      throw Object.assign(new Error("Invalid username"), { code: "USERNAME_INVALID" });
    }
    input = { ...input, username: undefined };
  }

  const fields: string[] = [];
  const params: unknown[] = [];

  const allowed: (keyof UpdateProfileInput)[] = [
    "username", "full_name", "bio", "avatar_url",
    "cover_image", "favorite_regions", "instagram", "website",
  ];

  for (const key of allowed) {
    if (input[key] !== undefined && !isUserImageLink(input[key])) {
      params.push(input[key]);
      fields.push(`${key} = $${params.length}`);
    }
  }

  if (!fields.length) throw new Error("No fields to update");

  // Username uniqueness — check before update
  if (input.username) {
    const { rows: clash } = await rawDb.query(
      `SELECT id FROM users WHERE LOWER(username) = LOWER($1) AND id <> $2`,
      [input.username, userId]
    );
    if (clash.length) {
      throw Object.assign(new Error("Username already taken"), { code: "USERNAME_TAKEN" });
    }
  }

  params.push(userId);
  const { rows } = await rawDb.query(
    `UPDATE users
     SET    ${fields.join(", ")}
     WHERE  id = $${params.length}
     RETURNING id`,
    params
  );

  if (!rows.length) throw new Error("User not found");
  const profile = await getProfile(userId);
  if (!profile) throw new Error("User not found");
  return profile;
}
