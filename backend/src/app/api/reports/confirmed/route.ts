// GET /reports/confirmed — ids of the reports the signed-in user confirmed.

import { NextRequest, NextResponse } from "next/server";
import { successResponse, errorResponse } from "@/lib/api/response";
import { getUserFromRequest } from "@/lib/auth/tokens";
import { getConfirmedReportIds } from "@/lib/reports/report-service";

export async function GET(req: NextRequest) {
  try {
    const user = await getUserFromRequest(req);
    if (!user) return NextResponse.json(errorResponse("Unauthorized", "AUTH_ERROR"), { status: 401 });
    return NextResponse.json(successResponse(await getConfirmedReportIds(user.id)));
  } catch (err) {
    console.error("[GET /api/reports/confirmed]", err);
    return NextResponse.json(errorResponse("Failed", "DB_ERROR"), { status: 500 });
  }
}

export { OPTIONS } from "@/lib/api/cors";
