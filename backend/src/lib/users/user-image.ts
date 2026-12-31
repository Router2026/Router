// Profile pictures and covers are stored in `users` as the picked file itself (a data: URI, often
// 0.5 MB). Lists must not carry it: ten routes by one creator were a 5.6 MB answer that took 35 s,
// and the app gives up after 10 s. Reads send a link instead, and GET /users/:id/image serves the file.

import { rawDb } from "@/lib/db/raw-client";

export const USER_IMAGE_COLUMNS = { avatar: "avatar_url", cover: "cover_image" } as const;
export type UserImageKind = keyof typeof USER_IMAGE_COLUMNS;

/** The apps are on another origin than the API, so the link is absolute wherever the host is known. */
function apiOrigin(): string {
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  const origin = process.env.PUBLIC_API_URL || (host ? `https://${host}` : "");
  return /^https?:\/\/[\w.:-]+\/?$/.test(origin) ? origin.replace(/\/$/, "") : "";
}

/** SQL for a user's picture (users aliased `u`): a link as it is, a stored file as a link to it. */
export function userImageSql(kind: UserImageKind): string {
  const col = `u.${USER_IMAGE_COLUMNS[kind]}`;
  return `CASE WHEN ${col} LIKE 'data:%'
    THEN '${apiOrigin()}/api/users/' || u.id || '/image?kind=${kind}&v=' || LEFT(MD5(${col}), 10)
    ELSE ${col} END`;
}

/** True for a link made above. The edit form sends it back unchanged; saving it would lose the file. */
export function isUserImageLink(value: unknown): boolean {
  return typeof value === "string" && /\/api\/users\/\d+\/image\?kind=(avatar|cover)&/.test(value);
}

/** The stored file, or null. Only bitmap types: an SVG served from here could run script. */
export async function getUserImage(userId: number, kind: UserImageKind): Promise<{ type: string; body: Buffer } | null> {
  const { rows } = await rawDb.query<{ data: string | null }>(
    `SELECT ${USER_IMAGE_COLUMNS[kind]} AS data FROM users WHERE id = $1`, [userId]
  );
  const m = /^data:(image\/(?:png|jpeg|webp|gif|avif));base64,/.exec(rows[0]?.data ?? "");
  return m ? { type: m[1], body: Buffer.from(rows[0].data!.slice(m[0].length), "base64") } : null;
}
