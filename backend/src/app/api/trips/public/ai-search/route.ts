// POST /trips/public/ai-search { query } — describe a day, get the community routes that suit it.
// Signed-in users. Free of charge (it isn't an AI plan): one small model call, limited per hour and
// counted in the site's daily AI budget. Without budget, the plain search answers.

import { NextRequest, NextResponse } from "next/server";
import { getUserFromRequest } from "@/lib/auth/tokens";
import { withFreeRun } from "@/lib/ai-credits/plans";
import { consumeActionQuota } from "@/lib/api/user-action-limit";
import { successResponse, errorResponse } from "@/lib/api/response";
import { AI_SEARCH_MAX_CHARS, aiSearchRoutes } from "@/lib/public-trips/route-ai-search";
import { allPublicRoutes } from "@/lib/public-trips/route-feed";

export const maxDuration = 45;
const HOURLY_LIMIT = 15;

export async function POST(req: NextRequest) {
  try {
    const user = await getUserFromRequest(req);
    if (!user) return NextResponse.json(errorResponse("יש להתחבר כדי לחפש עם AI", "AUTH_REQUIRED"), { status: 401 });
    const body = await req.json().catch(() => null);
    const query = typeof body?.query === "string" ? body.query.trim() : "";
    if (query.length < 3 || query.length > AI_SEARCH_MAX_CHARS) {
      return NextResponse.json(errorResponse(`כתבו מה מחפשים, בין 3 ל-${AI_SEARCH_MAX_CHARS} תווים`, "VALIDATION_ERROR"), { status: 400 });
    }
    const quota = await consumeActionQuota(user.id, "route_ai_search", HOURLY_LIMIT);
    if (!quota.allowed) {
      const wait = Math.max(1, Math.ceil((quota.resetAt.getTime() - Date.now()) / 1000));
      return NextResponse.json(errorResponse("הגעת למספר חיפושי ה-AI לשעה. החיפוש הרגיל פתוח תמיד", "HOURLY_QUOTA"), { status: 429, headers: { "Retry-After": String(wait) } });
    }
    const all = await allPublicRoutes();
    return NextResponse.json(successResponse(await withFreeRun(user.id, "route_search", (useModel) => aiSearchRoutes(all, query, useModel))));
  } catch (err) {
    console.error("[POST /api/trips/public/ai-search]", err);
    return NextResponse.json(errorResponse("Search failed", "DB_ERROR"), { status: 500 });
  }
}

export { OPTIONS } from "@/lib/api/cors";
