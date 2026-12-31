// GET   /admin/photo-reviews — photos of places that nobody has looked at yet, those that filled a gap first
// PATCH /admin/photo-reviews { media_id, action: "approve" | "reject" } — reject deletes the photo

import { NextRequest, NextResponse } from "next/server";
import { successResponse, errorResponse } from "@/lib/api/response";
import { getUserFromRequest } from "@/lib/auth/tokens";
import { rawDb } from "@/lib/db/raw-client";
import { approveMedia, deleteMedia } from "@/lib/location-images/location-media-service";
import { PUBLIC_NAME } from "@/lib/users/public-name";

const denied = () => NextResponse.json(errorResponse("Unauthorized", "UNAUTHORIZED"), { status: 401 });

export async function GET(req: NextRequest) {
  try {
    if (!(await getUserFromRequest(req))?.is_admin) return denied();
    const { rows } = await rawDb.query(
      `SELECT m.id, m.media_url, m.caption, m.filled_gap, m.created_at, m.location_id, l.name AS location_name, ${PUBLIC_NAME} AS uploader_name
       FROM location_media m JOIN locations l ON l.id = m.location_id JOIN users u ON u.id = m.user_id
       WHERE m.media_type = 'image' AND m.reviewed_at IS NULL ORDER BY m.filled_gap DESC, m.created_at DESC LIMIT 60`);
    return NextResponse.json(successResponse(rows));
  } catch (err) {
    console.error("[GET /api/admin/photo-reviews]", err);
    return NextResponse.json(errorResponse("Failed", "DB_ERROR"), { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const admin = await getUserFromRequest(req);
    if (!admin?.is_admin) return denied();
    const body = await req.json().catch(() => null);
    if (!Number.isInteger(body?.media_id) || !["approve", "reject"].includes(body?.action)) {
      return NextResponse.json(errorResponse("media_id and action are required", "VALIDATION_ERROR"), { status: 400 });
    }
    if (body.action === "approve") await approveMedia(body.media_id, admin.id);
    else await deleteMedia(body.media_id, admin.id, true);
    return NextResponse.json(successResponse({ ok: true }));
  } catch (err) {
    if ((err as { code?: string })?.code === "NOT_FOUND") return NextResponse.json(errorResponse("Photo not found", "NOT_FOUND"), { status: 404 });
    console.error("[PATCH /api/admin/photo-reviews]", err);
    return NextResponse.json(errorResponse("Failed", "DB_ERROR"), { status: 500 });
  }
}

export { OPTIONS } from "@/lib/api/cors";
