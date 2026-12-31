// GET /trips/public/:id/reports — the newest field reports on the route's stops (last 60 days).

import { NextRequest, NextResponse } from "next/server";
import { successResponse, errorResponse } from "@/lib/api/response";
import { getUserFromRequest } from "@/lib/auth/tokens";
import { isRouteVisible } from "@/lib/public-trips/route-social-service";
import { getRouteReports } from "@/lib/reports/report-service";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const viewer = await getUserFromRequest(req).catch(() => null);
    if (!/^\d{1,9}$/.test(id) || !(await isRouteVisible(Number(id), viewer))) {
      return NextResponse.json(errorResponse("Route not found", "NOT_FOUND"), { status: 404 });
    }
    return NextResponse.json(successResponse(await getRouteReports(Number(id))));
  } catch (err) {
    console.error("[GET /api/trips/public/:id/reports]", err);
    return NextResponse.json(errorResponse("Failed", "DB_ERROR"), { status: 500 });
  }
}

export { OPTIONS } from "@/lib/api/cors";
