// src/lib/users/profile-service.ts

import { rawDb } from "@/lib/db/raw-client";
import { isUserImageLink, userImageSql } from "./user-image";
import { computeLevel, levelLabel } from "@/lib/xp/xp-service";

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
  xp:               number;
  xp_points:        number;
  level:            string;
  level_number:     number;
  is_admin:         boolean;
  reports_count:    number;
  reviews_count:    number;
  trips_count:      number;
  /** Places the user added to the community map, any status: the same rows /my-places lists. */
  places_count:     number;
  created_at:       Date;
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

// BUG FIX: COALESCE(xp, xp_points, 0) throws if the `xp` column doesn't yet
// exist (pre-migration). We alias xp_points as the canonical XP source and also
// select xp when available so post-migration both columns are populated.
const XP_EXPR = `COALESCE(u.xp_points, 0)`;

// The stored *_count columns drift (not every write path bumps them), so the
// profile counts the rows themselves.
const LIVE_COUNTS = `(SELECT COUNT(*)::int FROM routes r WHERE r.user_id = u.id) AS trips_count,
            (SELECT COUNT(*)::int FROM reviews rv WHERE rv.user_id = u.id) AS reviews_count,
            (SELECT COUNT(*)::int FROM community_reports cr WHERE cr.user_id = u.id) AS reports_count,
            (SELECT COUNT(*)::int FROM community_pois cp WHERE cp.user_id = u.id) AS places_count`;

function rowToProfile(row: Record<string, unknown>): PublicProfile {
  const xp = Number.parseInt(row.xp as string, 10) || (row.xp_points as number) || 0;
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
    xp,
    xp_points:        xp,
    level:            (row.level            as string) || levelLabel(xp),
    level_number:     computeLevel(xp),
    is_admin:         (row.is_admin         as boolean) || false,
    reports_count:    (row.reports_count    as number)  || 0,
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
            ${XP_EXPR} AS xp, u.xp_points,
            u.level, u.is_admin, ${LIVE_COUNTS}, u.created_at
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
