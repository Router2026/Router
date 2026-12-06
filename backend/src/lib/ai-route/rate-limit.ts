// Postgres-backed fixed-window rate limiter for AI route generation: a few plans per user per
// Israeli calendar day (the agents cost money). Works across stateless Vercel instances (see
// migration 0008; the table keeps one row per user per window, here one per day).

import { rawDb } from "@/lib/db/raw-client";

export const DEFAULT_DAILY_LIMIT = 3;
/** Roughly one in N calls also prunes windows older than two days. */
const CLEANUP_EVERY_N = 50;

/** Start of today in Israel, as a timestamptz. Shared by consume and refund so they hit the same row. */
const DAY_START_SQL = `(date_trunc('day', now() AT TIME ZONE 'Asia/Jerusalem') AT TIME ZONE 'Asia/Jerusalem')`;
/** Start of tomorrow in Israel (DST-safe: the day is added in local time). */
const NEXT_DAY_START_SQL = `((date_trunc('day', now() AT TIME ZONE 'Asia/Jerusalem') + interval '1 day') AT TIME ZONE 'Asia/Jerusalem')`;

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  /** When the current window ends (midnight in Israel). */
  resetAt: Date;
}

export function dailyLimitFromEnv(value = process.env.AI_ROUTE_DAILY_LIMIT): number {
  const n = Number.parseInt(value ?? "", 10);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_DAILY_LIMIT;
}

/**
 * Atomically counts this request against the user's daily window and reports
 * whether it is allowed. Rejected requests are counted too, so hammering the
 * endpoint does not reset anything.
 */
export async function consumeRouteQuota(
  userId: number,
  limit = dailyLimitFromEnv(),
  random: () => number = Math.random,
): Promise<RateLimitResult> {
  const { rows } = await rawDb.query<{ request_count: number; reset_at: Date | string }>(
    `INSERT INTO ai_route_rate_limits (user_id, window_start, request_count)
     VALUES ($1, ${DAY_START_SQL}, 1)
     ON CONFLICT (user_id, window_start)
     DO UPDATE SET request_count = ai_route_rate_limits.request_count + 1
     RETURNING request_count, ${NEXT_DAY_START_SQL} AS reset_at`,
    [userId],
  );

  if (random() < 1 / CLEANUP_EVERY_N) {
    // Fire-and-forget: cleanup failures must never fail the user request.
    rawDb
      .query(`DELETE FROM ai_route_rate_limits WHERE window_start < now() - interval '2 days'`)
      .catch((err) => console.warn("[ai-route] rate-limit cleanup failed", err));
  }

  const count = Number(rows[0]?.request_count ?? 1);
  const resetAt = new Date(rows[0]?.reset_at ?? Date.now() + 86_400_000);
  return {
    allowed: count <= limit,
    limit,
    remaining: Math.max(0, limit - count),
    resetAt,
  };
}

/**
 * Gives back one plan when the request produced nothing usable (no places, server error), so a
 * failed run doesn't use up one of the user's few daily plans. Never throws.
 */
export async function refundRouteQuota(userId: number): Promise<void> {
  try {
    await rawDb.query(
      `UPDATE ai_route_rate_limits SET request_count = GREATEST(request_count - 1, 0)
       WHERE user_id = $1 AND window_start = ${DAY_START_SQL}`,
      [userId],
    );
  } catch (err) {
    console.warn("[ai-route] quota refund failed", err);
  }
}
