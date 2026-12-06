// src/app/api/reports/[id]/route.ts
// DELETE /reports/:id — the reporter (or an admin) removes a report.

import { NextRequest, NextResponse } from "next/server";
import { getUserFromRequest } from "@/lib/auth/tokens";
import { successResponse, errorResponse } from "@/lib/api/response";
import { deleteReport } from "@/lib/reports/report-service";

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await getUserFromRequest(req);
    if (!auth) return NextResponse.json(errorResponse("Unauthorized", "AUTH_ERROR"), { status: 401 });

    const { id } = await params;
    const reportId = Number.parseInt(id, 10);
    if (Number.isNaN(reportId)) return NextResponse.json(errorResponse("Invalid id", "VALIDATION_ERROR"), { status: 400 });

    const deleted = await deleteReport(reportId, auth.id, auth.is_admin);
    if (!deleted) return NextResponse.json(errorResponse("Report not found", "NOT_FOUND"), { status: 404 });
    return NextResponse.json(successResponse({ deleted: true }));
  } catch (err) {
    console.error("[DELETE /api/reports/:id]", err);
    return NextResponse.json(errorResponse("Failed to delete report", "DB_ERROR"), { status: 500 });
  }
}

export { OPTIONS } from "@/lib/api/cors";
