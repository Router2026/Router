// GET /trips/public/popular — { popular, topics }: what to offer before anything is typed.

import { NextResponse } from "next/server";
import { successResponse, errorResponse } from "@/lib/api/response";
import { popularSearches } from "@/lib/public-trips/route-feed";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json(successResponse(await popularSearches()));
  } catch (err) {
    console.error("[GET /api/trips/public/popular]", err);
    return NextResponse.json(errorResponse("Failed", "DB_ERROR"), { status: 500 });
  }
}

export { OPTIONS } from "@/lib/api/cors";
