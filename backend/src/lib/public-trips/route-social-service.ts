// src/lib/public-trips/route-social-service.ts
// Handles likes, comments, ratings, and media uploads for public routes.

import { rawDb } from "@/lib/db/raw-client";
import { userImageSql } from "@/lib/users/user-image";
import { PUBLIC_NAME, PUBLIC_USERNAME } from "@/lib/users/public-name";

// ── Types ─────────────────────────────────────────────────────────────────

export interface RouteComment {
  id: number;
  route_id: number;
  user_id: number;
  username: string | null;
  /** The name to show. */
  author_name: string;
  avatar_url: string | null;
  /** 'router' for an official account. */
  author_badge: string | null;
  content: string;
  created_at: Date;
}

export interface RouteSocialStats {
  likes_count: number;
  comments_count: number;
  average_rating: number;
  ratings_count: number;
  user_liked: boolean;
  user_rating: number | null;
}

// ── Who may see a route ─────────────────────────────────────────────────────

/** Comments, photos and votes belong to public routes; a private one is there only for its owner and admins. */
export async function isRouteVisible(routeId: number, viewer: { id: number; is_admin?: boolean } | null): Promise<boolean> {
  const { rows } = await rawDb.query<{ user_id: number | null; is_public: boolean }>(`SELECT user_id, is_public FROM routes WHERE id = $1`, [routeId]);
  if (!rows.length) return false;
  return rows[0].is_public === true || (!!viewer && (viewer.is_admin === true || viewer.id === rows[0].user_id));
}

// ── Saves ───────────────────────────────────────────────────────────────────

/** Adds or removes the route from the user's saved routes. null when there is no such public route. */
export async function setRouteSaved(routeId: number, userId: number, saved: boolean): Promise<{ saved: boolean; saves_count: number } | null> {
  if (saved) {
    await rawDb.query(
      `INSERT INTO route_saves (user_id, route_id) SELECT $2, id FROM routes WHERE id = $1 AND is_public ON CONFLICT DO NOTHING`, [routeId, userId]);
  } else {
    await rawDb.query(`DELETE FROM route_saves WHERE route_id = $1 AND user_id = $2`, [routeId, userId]);
  }
  const { rows } = await rawDb.query<{ saves_count: number }>(
    `UPDATE routes SET saves_count = (SELECT COUNT(*) FROM route_saves WHERE route_id = $1) WHERE id = $1 AND (is_public OR NOT $2) RETURNING saves_count`,
    [routeId, saved]);
  return rows.length ? { saved, saves_count: rows[0].saves_count } : null;
}

export async function getSavedRouteIds(userId: number): Promise<number[]> {
  const { rows } = await rawDb.query<{ route_id: number }>(
    `SELECT s.route_id FROM route_saves s JOIN routes r ON r.id = s.route_id AND r.is_public WHERE s.user_id = $1 ORDER BY s.created_at DESC`, [userId]);
  return rows.map(r => r.route_id);
}

// ── Views ───────────────────────────────────────────────────────────────────

const VIEWS_KEPT_DAYS = 3;

/**
 * One view per person per day, and none for the owner. `viewer` is a hash that says nothing about who
 * it was; rows are only kept long enough to tell a repeat visit.
 */
export async function countRouteView(routeId: number, viewer: string, viewerId: number | null): Promise<void> {
  await rawDb.query(
    `WITH seen AS (
       INSERT INTO route_views (route_id, viewer, day)
       SELECT id, $2, (now() AT TIME ZONE 'Asia/Jerusalem')::date FROM routes WHERE id = $1 AND is_public AND user_id IS DISTINCT FROM $3::int
       ON CONFLICT DO NOTHING RETURNING route_id
     )
     UPDATE routes SET views_count = views_count + 1 WHERE id IN (SELECT route_id FROM seen)`,
    [routeId, viewer, viewerId]);
  if (Math.random() < 0.02) await rawDb.query(`DELETE FROM route_views WHERE day < CURRENT_DATE - ${VIEWS_KEPT_DAYS}`);
}

// ── Likes ─────────────────────────────────────────────────────────────────

/** Liking your own route does not count (SELF_LIKE). */
export async function toggleRouteLike(routeId: number, userId: number): Promise<{ liked: boolean; likes_count: number }> {
  const { rows: owner } = await rawDb.query(`SELECT user_id FROM routes WHERE id = $1`, [routeId]);
  if (!owner.length) throw Object.assign(new Error("Route not found"), { code: "NOT_FOUND" });
  if (Number(owner[0].user_id) === userId) {
    throw Object.assign(new Error("You cannot like your own route"), { code: "SELF_LIKE" });
  }

  // Unlike when a like exists, else like.
  const { rows: removed } = await rawDb.query(
    `DELETE FROM route_likes WHERE route_id = $1 AND user_id = $2 RETURNING id`,
    [routeId, userId]
  );
  const liked = removed.length === 0;
  if (liked) {
    await rawDb.query(`INSERT INTO route_likes (route_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [routeId, userId]);
  }

  const { rows } = await rawDb.query(
    `UPDATE routes SET likes_count = (SELECT COUNT(*) FROM route_likes WHERE route_id = $1) WHERE id = $1 RETURNING likes_count`,
    [routeId]
  );
  return { liked, likes_count: Number(rows[0]?.likes_count) || 0 };
}

export async function getRouteLikeStatus(routeId: number, userId: number | null): Promise<{ liked: boolean; likes_count: number }> {
  const { rows } = await rawDb.query(`SELECT likes_count FROM routes WHERE id = $1`, [routeId]);
  const likes_count = (rows[0]?.likes_count as number) ?? 0;
  if (!userId) return { liked: false, likes_count };

  const { rows: likeRows } = await rawDb.query(
    `SELECT id FROM route_likes WHERE route_id = $1 AND user_id = $2`,
    [routeId, userId]
  );
  return { liked: likeRows.length > 0, likes_count };
}

// ── Comments ──────────────────────────────────────────────────────────────

/** One round trip: insert, bump the count and return the comment with its author (was three, ~8 s on the cloud DB). */
export async function addRouteComment(routeId: number, userId: number, content: string): Promise<RouteComment> {
  const { rows } = await rawDb.query(
    `WITH ins AS (
       INSERT INTO route_comments (route_id, user_id, content)
       VALUES ($1, $2, $3)
       RETURNING id, route_id, user_id, content, created_at
     ), bump AS (
       UPDATE routes SET comments_count = COALESCE(comments_count, 0) + 1 WHERE id = $1
     )
     SELECT ins.id, ins.route_id, ins.user_id, ${PUBLIC_USERNAME} AS username, ${PUBLIC_NAME} AS author_name, u.badge_type AS author_badge, ${userImageSql("avatar")} AS avatar_url, ins.content, ins.created_at
     FROM ins JOIN users u ON u.id = ins.user_id`,
    [routeId, userId, content.trim()]
  );

  // Cast through unknown to satisfy TypeScript strictness
  return rows[0] as unknown as RouteComment;
}

export async function getRouteComments(routeId: number): Promise<RouteComment[]> {
  const { rows } = await rawDb.query(
    `SELECT rc.id, rc.route_id, rc.user_id, ${PUBLIC_USERNAME} AS username, ${PUBLIC_NAME} AS author_name, u.badge_type AS author_badge, ${userImageSql("avatar")} AS avatar_url, rc.content, rc.created_at
     FROM route_comments rc
     JOIN users u ON u.id = rc.user_id
     WHERE rc.route_id = $1
     ORDER BY rc.created_at DESC
     LIMIT 100`,
    [routeId]
  );

  // Cast through unknown to satisfy TypeScript strictness
  return rows  as unknown as RouteComment[];
}

export async function deleteRouteComment(commentId: number, userId: number, isAdmin: boolean): Promise<void> {
  const { rows } = await rawDb.query(
    `DELETE FROM route_comments WHERE id = $1 ${isAdmin ? "" : "AND user_id = $2"} RETURNING route_id`,
    isAdmin ? [commentId] : [commentId, userId]
  );
  if (!rows.length) throw Object.assign(new Error("Comment not found or not authorized"), { code: "NOT_FOUND" });

  await rawDb.query(
    `UPDATE routes SET comments_count = (SELECT COUNT(*) FROM route_comments WHERE route_id = $1) WHERE id = $1`,
    [rows[0].route_id]
  );
}

// ── Ratings ───────────────────────────────────────────────────────────────

export async function setRouteRating(routeId: number, userId: number, rating: number): Promise<{ average_rating: number; ratings_count: number; user_rating: number }> {
  if (rating < 1 || rating > 5) throw new Error("Rating must be between 1 and 5");

  // Your own route is not yours to rate: one 5.0 from its creator looked like a real rating.
  const { rows } = await rawDb.query(
    `INSERT INTO route_ratings (route_id, user_id, rating)
     SELECT r.id, $2::int, $3::int FROM routes r WHERE r.id = $1 AND r.user_id IS DISTINCT FROM $2::int
     ON CONFLICT (route_id, user_id) DO UPDATE SET rating = EXCLUDED.rating
     RETURNING route_id`,
    [routeId, userId, rating]
  );
  if (!rows.length) throw Object.assign(new Error("You cannot rate your own route"), { code: "SELF_RATE" });

  return { ...(await refreshRouteRatingStats(routeId)), user_rating: rating };
}

/** Remove the user's rating; the route's average and count follow. */
export async function deleteRouteRating(routeId: number, userId: number): Promise<{ average_rating: number; ratings_count: number; user_rating: null }> {
  await rawDb.query(`DELETE FROM route_ratings WHERE route_id = $1 AND user_id = $2`, [routeId, userId]);
  return { ...(await refreshRouteRatingStats(routeId)), user_rating: null };
}

async function refreshRouteRatingStats(routeId: number): Promise<{ average_rating: number; ratings_count: number }> {
  const { rows } = await rawDb.query(
    `UPDATE routes SET
       ratings_count  = (SELECT COUNT(*) FROM route_ratings rr WHERE rr.route_id = $1 AND rr.user_id IS DISTINCT FROM routes.user_id),
       average_rating = (SELECT COALESCE(AVG(rr.rating), 0) FROM route_ratings rr WHERE rr.route_id = $1 AND rr.user_id IS DISTINCT FROM routes.user_id)
     WHERE id = $1
     RETURNING average_rating, ratings_count`,
    [routeId]
  );
  return {
    average_rating: Number.parseFloat(rows[0]?.average_rating as string) || 0,
    ratings_count: Number(rows[0]?.ratings_count) || 0,
  };
}

export async function getRouteRatingStatus(routeId: number, userId: number | null): Promise<{ average_rating: number; ratings_count: number; user_rating: number | null }> {
  const { rows } = await rawDb.query(`SELECT average_rating, ratings_count FROM routes WHERE id = $1`, [routeId]);
  const average_rating = Number.parseFloat(rows[0]?.average_rating as string) || 0;
  const ratings_count = (rows[0]?.ratings_count as number) ?? 0;

  if (!userId) return { average_rating, ratings_count, user_rating: null };

  const { rows: ratingRows } = await rawDb.query(
    `SELECT rating FROM route_ratings WHERE route_id = $1 AND user_id = $2`,
    [routeId, userId]
  );

  // Cast rating to number to satisfy TypeScript
  return {
    average_rating,
    ratings_count,
    user_rating: (ratingRows[0]?.rating as number) ?? null
  };
}

// ── Route media (image / video) ───────────────────────────────────────────

export async function updateRouteMedia(
  routeId: number,
  userId: number,
  data: {
    user_description?: string;
    image_url?: string;
    video_url?: string;
    points_of_interest?: string;
    recommended_stops?: string;
  }
): Promise<void> {
  const sets: string[] = [];
  const params: unknown[] = [];

  if (data.user_description !== undefined) {
    params.push(data.user_description);
    sets.push(`user_description = $${params.length}`);
  }
  if (data.image_url !== undefined) {
    params.push(data.image_url);
    sets.push(`image_url = $${params.length}`);
  }
  if (data.video_url !== undefined) {
    params.push(data.video_url);
    sets.push(`video_url = $${params.length}`);
  }
  if (data.points_of_interest !== undefined) {
    params.push(data.points_of_interest);
    sets.push(`points_of_interest = $${params.length}`);
  }
  if (data.recommended_stops !== undefined) {
    params.push(data.recommended_stops);
    sets.push(`recommended_stops = $${params.length}`);
  }

  if (!sets.length) return;
  params.push(routeId, userId);

  const { rows } = await rawDb.query(
    `UPDATE routes SET ${sets.join(", ")} WHERE id = $${params.length - 1} AND user_id = $${params.length} RETURNING id`,
    params
  );
  if (!rows.length) throw Object.assign(new Error("Route not found or not authorized"), { code: "NOT_FOUND" });
}

// ── Route Images ──────────────────────────────────────────────────────────

export async function addRouteImage(
  routeId: number,
  userId: number,
  image_url: string,
  caption?: string
): Promise<{ id: number; route_id: number; image_url: string; caption?: string; created_at: Date }> {
  // Verify ownership
  const { rows: ownerRows } = await rawDb.query(
    `SELECT id FROM routes WHERE id = $1 AND user_id = $2`,
    [routeId, userId]
  );
  if (!ownerRows.length) throw Object.assign(new Error("Not authorized"), { code: "NOT_FOUND" });

  const { rows } = await rawDb.query(
    `INSERT INTO route_images (route_id, user_id, image_url, caption)
     VALUES ($1, $2, $3, $4)
     RETURNING id, route_id, image_url, caption, created_at`,
    [routeId, userId, image_url, caption || null]
  );
  const r = rows[0];
  return {
    id: r.id as number,
    route_id: r.route_id as number,
    image_url: r.image_url as string,
    caption: (r.caption as string) || undefined,
    created_at: r.created_at as Date,
  };
}

export async function getRouteImages(
  routeId: number
): Promise<{ id: number; route_id: number; image_url: string; caption?: string; created_at: Date }[]> {
  const { rows } = await rawDb.query(
    `SELECT id, route_id, image_url, caption, created_at
     FROM route_images WHERE route_id = $1 ORDER BY created_at ASC`,
    [routeId]
  );
  return rows.map(r => ({
    id: r.id as number,
    route_id: r.route_id as number,
    image_url: r.image_url as string,
    caption: (r.caption as string) || undefined,
    created_at: r.created_at as Date,
  }));
}

export async function deleteRouteImage(
  routeId: number,
  imageId: number,
  userId: number
): Promise<void> {
  const { rows } = await rawDb.query(
    `DELETE FROM route_images WHERE id = $1 AND route_id = $2 AND user_id = $3 RETURNING id`,
    [imageId, routeId, userId]
  );
  if (!rows.length) throw Object.assign(new Error("Image not found or not authorized"), { code: "NOT_FOUND" });
}

// ── Social stats for a list of route IDs ─────────────────────────────────

export async function getSocialStatsForRoutes(
  routeIds: number[],
  userId: number | null
): Promise<Map<number, RouteSocialStats>> {
  if (!routeIds.length) return new Map();

  const placeholders = routeIds.map((_, i) => `$${i + 1}`).join(", ");
  const { rows } = await rawDb.query(
    `SELECT id, likes_count, comments_count, average_rating, ratings_count FROM routes WHERE id IN (${placeholders})`,
    routeIds
  );

  let likedSet = new Set<number>();
  const userRatingMap = new Map<number, number>();

  if (userId) {
    const { rows: likeRows } = await rawDb.query(
      `SELECT route_id FROM route_likes WHERE user_id = $1 AND route_id IN (${placeholders})`,
      [userId, ...routeIds]
    );
    likedSet = new Set(likeRows.map(r => r.route_id as number));

    const { rows: ratingRows } = await rawDb.query(
      `SELECT route_id, rating FROM route_ratings WHERE user_id = $1 AND route_id IN (${placeholders})`,
      [userId, ...routeIds]
    );
    ratingRows.forEach(r => userRatingMap.set(r.route_id as number, r.rating as number));
  }

  const statsMap = new Map<number, RouteSocialStats>();
  for (const row of rows) {
    const id = row.id as number;
    statsMap.set(id, {
      likes_count: (row.likes_count as number) ?? 0,
      comments_count: (row.comments_count as number) ?? 0,
      average_rating: Number.parseFloat(row.average_rating as string) ?? 0,
      ratings_count: (row.ratings_count as number) ?? 0,
      user_liked: likedSet.has(id),
      user_rating: userRatingMap.get(id) ?? null,
    });
  }
  return statsMap;
}
