// GET /api/locations/suggest?q=...&region=...&limit=8
// Place names that complete what is being typed (Explore and the route builder). `region` (name or
// slug) puts that region's places first; it doesn't leave out the others.

import { NextRequest, NextResponse } from "next/server";
import { successResponse, errorResponse } from "@/lib/api/response";
import { SUGGEST_MAX, suggestLocations } from "@/lib/locations/suggest";

const DEFAULT_LIMIT = 8;

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const asked = Number(sp.get("limit") || DEFAULT_LIMIT);
  const limit = Number.isFinite(asked) ? Math.min(SUGGEST_MAX, Math.max(1, Math.trunc(asked))) : DEFAULT_LIMIT;
  const region = sp.get("region")?.trim().slice(0, 100) || undefined;
  try {
    const places = await suggestLocations((sp.get("q") ?? "").trim(), { region, limit });
    return NextResponse.json(successResponse(places), {
      headers: { "Cache-Control": "public, s-maxage=120, stale-while-revalidate=300" },
    });
  } catch (err) {
    console.error("[GET /api/locations/suggest]", err);
    return NextResponse.json(errorResponse("Failed to suggest places", "DB_ERROR"), { status: 500 });
  }
}

export { OPTIONS } from "@/lib/api/cors";
