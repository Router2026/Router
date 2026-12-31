// PATCH /reports/:id/upvote { action?: "remove" } — "I saw it too", once per signed-in person.

import { NextRequest, NextResponse } from "next/server";
import { rememberDevice } from "@/lib/ai-credits/devices";
import { successResponse, errorResponse } from "@/lib/api/response";
import { getUserFromRequest } from "@/lib/auth/tokens";
import { confirmReport } from "@/lib/reports/report-service";

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await getUserFromRequest(req);
    if (!user) return NextResponse.json(errorResponse("יש להתחבר כדי לאמת דיווח", "AUTH_REQUIRED"), { status: 401 });
    const { id } = await params;
    if (!/^\d{1,9}$/.test(id)) return NextResponse.json(errorResponse("Invalid id", "VALIDATION_ERROR"), { status: 400 });
    const body = await req.json().catch(() => ({}));
    await rememberDevice(req, user.id);
    const data = await confirmReport(Number(id), user.id, body?.action !== "remove");
    if (!data) return NextResponse.json(errorResponse("Report not found", "NOT_FOUND"), { status: 404 });
    return NextResponse.json(successResponse(data));
  } catch (err) {
    if ((err as { code?: string })?.code === "SELF_CONFIRM") {
      return NextResponse.json(errorResponse("אי אפשר לאמת דיווח שלך", "SELF_CONFIRM"), { status: 403 });
    }
    console.error("[PATCH /api/reports/[id]/upvote]", err);
    return NextResponse.json(errorResponse("Failed to confirm report", "DB_ERROR"), { status: 500 });
  }
}

export { OPTIONS } from "@/lib/api/cors";
