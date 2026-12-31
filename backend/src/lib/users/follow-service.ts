// Following people (migration 0036). Followers hear about new public routes and reports.

import { rawDb } from "@/lib/db/raw-client";
import { notifyUser } from "@/lib/notifications/notification-service";
import { PUBLIC_NAME, PUBLIC_USERNAME } from "./public-name";
import { userImageSql } from "./user-image";

export interface FollowPerson { id: number; name: string; username: string | null; avatar_url: string | null; badge_type: string | null }

export async function isFollowing(followerId: number, followedId: number): Promise<boolean> {
  const { rows } = await rawDb.query(`SELECT 1 FROM user_follows WHERE follower_id = $1 AND followed_id = $2`, [followerId, followedId]);
  return rows.length > 0;
}

/** null when there is no such user. */
export async function setFollowing(followerId: number, followedId: number, follow: boolean): Promise<{ following: boolean; followers_count: number } | null> {
  const { rows: found } = await rawDb.query(`SELECT 1 FROM users WHERE id = $1`, [followedId]);
  if (!found.length) return null;
  if (follow) {
    const { rows } = await rawDb.query(
      `INSERT INTO user_follows (follower_id, followed_id) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING 1`, [followerId, followedId]);
    if (rows.length) {
      // Following again after stopping isn't news.
      const { rows: told } = await rawDb.query(
        `SELECT 1 FROM notifications WHERE user_id = $1 AND actor_id = $2 AND type = 'new_follower' LIMIT 1`, [followedId, followerId]);
      if (!told.length) await notifyUser(followedId, "new_follower", { actor: followerId });
    }
  } else {
    await rawDb.query(`DELETE FROM user_follows WHERE follower_id = $1 AND followed_id = $2`, [followerId, followedId]);
  }
  const { rows } = await rawDb.query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM user_follows WHERE followed_id = $1`, [followedId]);
  return { following: follow, followers_count: rows[0]?.n ?? 0 };
}

export async function listFollows(userId: number, which: "followers" | "following"): Promise<FollowPerson[]> {
  const [own, other] = which === "followers" ? ["followed_id", "follower_id"] : ["follower_id", "followed_id"];
  const { rows } = await rawDb.query<FollowPerson>(
    `SELECT u.id, ${PUBLIC_NAME} AS name, ${PUBLIC_USERNAME} AS username, ${userImageSql("avatar")} AS avatar_url, u.badge_type
     FROM user_follows f JOIN users u ON u.id = f.${other} WHERE f.${own} = $1 ORDER BY f.created_at DESC LIMIT 200`, [userId]);
  return rows;
}
