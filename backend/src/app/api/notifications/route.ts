// GET  /notifications         — the newest, with the number of unread ones
// GET  /notifications?count=1 — only that number, for the dot in the menu
// POST /notifications         — mark all as read

import { NextRequest, NextResponse } from "next/server";
import { successResponse, errorResponse } from "@/lib/api/response";
import { getUserFromRequest } from "@/lib/auth/tokens";
import { countUnread, listNotifications, markAllRead } from "@/lib/notifications/notification-service";

export async function GET(req: NextRequest) {
  try {
    const user = await getUserFromRequest(req);
    if (!user) return NextResponse.json(errorResponse("Unauthorized", "AUTH_ERROR"), { status: 401 });
    const data = req.nextUrl.searchParams.get("count") ? { unread: await countUnread(user.id) } : await listNotifications(user.id);
    return NextResponse.json(successResponse(data), { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[GET /api/notifications]", err);
    return NextResponse.json(errorResponse("Failed", "DB_ERROR"), { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await getUserFromRequest(req);
    if (!user) return NextResponse.json(errorResponse("Unauthorized", "AUTH_ERROR"), { status: 401 });
    await markAllRead(user.id);
    return NextResponse.json(successResponse({ unread: 0 }));
  } catch (err) {
    console.error("[POST /api/notifications]", err);
    return NextResponse.json(errorResponse("Failed", "DB_ERROR"), { status: 500 });
  }
}

export { OPTIONS } from "@/lib/api/cors";
