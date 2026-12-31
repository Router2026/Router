// GET /trips/public/suggest?q=… — completions while typing in the community search. DB data only, no AI.

import { NextRequest, NextResponse } from "next/server";
import { successResponse, errorResponse } from "@/lib/api/response";
import { allPublicRoutes } from "@/lib/public-trips/route-feed";
import { suggestRoutes } from "@/lib/public-trips/route-search";

export async function GET(req: NextRequest) {
  try {
    return NextResponse.json(successResponse(suggestRoutes(await allPublicRoutes(), req.nextUrl.searchParams.get("q") ?? "")));
  } catch (err) {
    console.error("[GET /api/trips/public/suggest]", err);
    return NextResponse.json(errorResponse("Failed", "DB_ERROR"), { status: 500 });
  }
}

export { OPTIONS } from "@/lib/api/cors";
