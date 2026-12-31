// GET  /trips/public/:id/community-media — list the community images for a route
// POST /trips/public/:id/community-media — authenticated user adds an image

import { NextRequest, NextResponse } from "next/server";
import { userImageSql } from "@/lib/users/user-image";
import { getUserFromRequest } from "@/lib/auth/tokens";
import { successResponse, errorResponse } from "@/lib/api/response";
import { rawDb } from "@/lib/db/raw-client";
import { PUBLIC_NAME, PUBLIC_USERNAME } from "@/lib/users/public-name";
import { isRouteVisible } from "@/lib/public-trips/route-social-service";
import { isVideoSubmission, VIDEO_NOT_SUPPORTED } from "@/lib/location-images/video-url";

type Params = { params: Promise<{ id: string }> };

function rowToMedia(r: Record<string, unknown>) {
  return {
    id:           r.id          as number,
    route_id:     r.route_id   as number,
    user_id:      r.user_id    as number,
    username:     r.username   as string,
    author_name:  (r.author_name as string) || (r.username as string),
    avatar_url:   (r.avatar_url as string) || null,
    author_badge: (r.author_badge as string) || null,
    media_type:   r.media_type as "image",
    url:          r.url        as string,
    caption:      (r.caption   as string) || null,
    created_at:   r.created_at as Date,
  };
}

export async function GET(req: NextRequest, { params }: Params) {
  try {
    const { id } = await params;
    const routeId = Number.parseInt(id, 10);
    if (Number.isNaN(routeId)) return NextResponse.json(errorResponse("Invalid id", "VALIDATION_ERROR"), { status: 400 });
    if (!(await isRouteVisible(routeId, await getUserFromRequest(req).catch(() => null)))) return NextResponse.json(errorResponse("Route not found", "NOT_FOUND"), { status: 404 });

    const { rows } = await rawDb.query(
      `SELECT m.*, ${PUBLIC_USERNAME} AS username, ${PUBLIC_NAME} AS author_name, u.badge_type AS author_badge, ${userImageSql("avatar")} AS avatar_url
       FROM route_community_media m
       JOIN users u ON u.id = m.user_id
       WHERE m.route_id = $1 AND m.media_type = 'image'
       ORDER BY m.created_at DESC`,
      [routeId]
    );
    return NextResponse.json(successResponse(rows.map(rowToMedia)));
  } catch (err) {
    console.error("[GET /trips/public/:id/community-media]", err);
    return NextResponse.json(errorResponse("Failed", "DB_ERROR"), { status: 500 });
  }
}

export async function POST(req: NextRequest, { params }: Params) {
  try {
    const auth = await getUserFromRequest(req);
    if (!auth) return NextResponse.json(errorResponse("Unauthorized", "AUTH_ERROR"), { status: 401 });

    const { id } = await params;
    const routeId = Number.parseInt(id, 10);
    if (Number.isNaN(routeId)) return NextResponse.json(errorResponse("Invalid id", "VALIDATION_ERROR"), { status: 400 });

    // Verify route is public
    const { rows: routeRows } = await rawDb.query(
      `SELECT id FROM routes WHERE id = $1 AND is_public = TRUE`,
      [routeId]
    );
    if (!routeRows.length) return NextResponse.json(errorResponse("Route not found or not public", "NOT_FOUND"), { status: 404 });

    const body = await req.json();
    if (!body.url) return NextResponse.json(errorResponse("url is required", "VALIDATION_ERROR"), { status: 400 });
    if (isVideoSubmission(body.url, body.media_type)) return NextResponse.json(errorResponse(VIDEO_NOT_SUPPORTED, "VALIDATION_ERROR"), { status: 400 });

    const { rows } = await rawDb.query(
      `INSERT INTO route_community_media (route_id, user_id, media_type, url, caption)
       VALUES ($1, $2, 'image', $3, $4)
       RETURNING *`,
      [routeId, auth.id, body.url, body.caption || null]
    );
    const media = rows[0];

    // The author, for the response
    const { rows: userRows } = await rawDb.query(`SELECT ${PUBLIC_USERNAME} AS username, ${PUBLIC_NAME} AS author_name, u.badge_type AS author_badge, ${userImageSql("avatar")} AS avatar_url FROM users u WHERE u.id = $1`, [auth.id]);

    return NextResponse.json(successResponse(rowToMedia({ ...media, ...userRows[0] })), { status: 201 });
  } catch (err) {
    console.error("[POST /trips/public/:id/community-media]", err);
    return NextResponse.json(errorResponse("Failed", "DB_ERROR"), { status: 500 });
  }
}

export { OPTIONS } from "@/lib/api/cors";
