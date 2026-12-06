// Per-user hourly limit for actions that cost money (migration 0029). Postgres-backed, so it
// holds across stateless instances; one atomic upsert counts and reads.

import { rawDb } from "@/lib/db/raw-client";

const CLEANUP_EVERY_N = 50;

export interface ActionQuota {
  allowed: boolean;
  remaining: number;
  resetAt: Date;
}

export async function consumeActionQuota(
  userId: number,
  action: string,
  limit: number,
  random: () => number = Math.random,
): Promise<ActionQuota> {
  const { rows } = await rawDb.query<{ request_count: number; reset_at: Date | string }>(
    `INSERT INTO user_action_rate_limits (user_id, action, window_start, request_count)
     VALUES ($1, $2, date_trunc('hour', now()), 1)
     ON CONFLICT (user_id, action, window_start)
     DO UPDATE SET request_count = user_action_rate_limits.request_count + 1
     RETURNING request_count, window_start + interval '1 hour' AS reset_at`,
    [userId, action],
  );

  if (random() < 1 / CLEANUP_EVERY_N) {
    rawDb
      .query(`DELETE FROM user_action_rate_limits WHERE window_start < now() - interval '1 day'`)
      .catch(err => console.warn("[user-action-limit] cleanup failed", err));
  }

  const count = Number(rows[0]?.request_count ?? 1);
  return {
    allowed: count <= limit,
    remaining: Math.max(0, limit - count),
    resetAt: new Date(rows[0]?.reset_at ?? Date.now() + 3_600_000),
  };
}
