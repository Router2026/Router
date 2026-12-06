// src/lib/reviews/review-service.ts
// Updated to include explicit user_id linkage (Feature 2).

import { rawDb } from "@/lib/db/raw-client";
import { cacheDeletePrefix } from "@/lib/cache/mem-cache";
import { CreateReviewInput, Review } from "./types";

export async function getReviews(locationId?: number): Promise<Review[]> {
  const { rows } = locationId
    ? await rawDb.query<Review>(
      `SELECT * FROM reviews WHERE location_id = $1 ORDER BY created_at DESC`,
      [locationId]
    )
    : await rawDb.query<Review>(`SELECT * FROM reviews ORDER BY created_at DESC`);
  return rows;
}


/**
 * One review per user per location (unique index, migration 0025): reviewing the same place
 * again replaces the earlier rating and text. XP and reviews_count are only awarded for the
 * first one. The rating also goes to location_ratings (see below).
 */
export async function createReview(data: CreateReviewInput): Promise<Review> {
  const { rows } = await rawDb.query<Review & { inserted: boolean }>(
    `INSERT INTO reviews
       (user_id, location_id, poi_name, reviewer_name, rating, content)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (user_id, location_id) WHERE location_id IS NOT NULL
     DO UPDATE SET rating        = EXCLUDED.rating,
                   content       = EXCLUDED.content,
                   reviewer_name = EXCLUDED.reviewer_name,
                   created_at    = NOW()
     RETURNING *, (xmax = 0) AS inserted`,
    [
      data.user_id ?? null,
      data.location_id ?? null,
      data.poi_name ?? null,
      data.reviewer_name ?? "אנונימי",
      data.rating,
      data.content,
    ]
  );

  const { inserted, ...review } = rows[0];

  // The review's stars are the user's rating of the place: location_ratings is the one source
  // for the place's user rating (one per user per place; migration 0025's trigger updates it).
  if (data.location_id && data.user_id) {
    await rawDb.query(
      `INSERT INTO location_ratings (location_id, user_id, rating)
       VALUES ($1, $2, $3)
       ON CONFLICT (location_id, user_id) DO UPDATE SET rating = EXCLUDED.rating`,
      [data.location_id, data.user_id, data.rating]
    );
    // The place page is cached; drop it so the new user rating shows right away
    cacheDeletePrefix(`locations:id:${data.location_id}`);
  }

  // Increment the user's review counter and award XP — first review of this place only
  if (data.user_id && inserted !== false) {
    await rawDb.query(
      `UPDATE users
       SET reviews_count = reviews_count + 1,
           xp_points     = xp_points + 20
       WHERE id = $1`,
      [data.user_id]
    );
  }

  return review;
}

/**
 * The author (or an admin) removes a review. Its stars are the author's rating of the place
 * (see createReview), so that rating goes too. False when there is none they may delete.
 */
export async function deleteReview(id: number, userId: number, isAdmin: boolean): Promise<boolean> {
  const { rows } = await rawDb.query<{ user_id: number | null; location_id: number | null }>(
    `DELETE FROM reviews WHERE id = $1 ${isAdmin ? "" : "AND user_id = $2"} RETURNING user_id, location_id`,
    isAdmin ? [id] : [id, userId]
  );
  if (!rows.length) return false;
  const { user_id: authorId, location_id: locationId } = rows[0];
  if (authorId && locationId) {
    await rawDb.query(`DELETE FROM location_ratings WHERE location_id = $1 AND user_id = $2`, [locationId, authorId]);
    cacheDeletePrefix(`locations:id:${locationId}`);
  }
  if (authorId) {
    await rawDb.query(`UPDATE users SET reviews_count = GREATEST(COALESCE(reviews_count, 0) - 1, 0) WHERE id = $1`, [authorId]);
  }
  return true;
}
