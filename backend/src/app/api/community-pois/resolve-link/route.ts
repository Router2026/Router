// POST /api/community-pois/resolve-link  { text: "<Google Maps link, share text, or a place name>" }
// → { name, latitude, longitude, exact, address, googlePlaceId, existing[] }
//
// For the add-a-place form: fills the name and pin from a pasted Google Maps link and lists
// places that may already exist. Signed-in users only, with an hourly limit, because a lookup
// may call Google Places (billed) and expands short links from the server.

import { NextRequest, NextResponse } from "next/server";
import { getUserFromRequest } from "@/lib/auth/tokens";
import { successResponse, errorResponse } from "@/lib/api/response";
import { consumeActionQuota } from "@/lib/api/user-action-limit";
import { resolvePlaceLink, ResolveError, type ResolveFailure } from "@/lib/place-link/resolve";

const HOURLY_LIMIT = 60;
const ADMIN_HOURLY_LIMIT = 300;
const MAX_TEXT = 2000;

/** Shown to the user as is. */
const MESSAGES: Record<ResolveFailure, string> = {
  not_a_link: "לא מצאנו קישור בטקסט שהודבק",
  search_unavailable: "החיפוש בגוגל לא זמין כרגע. נסו להדביק קישור מגוגל מפות",
  not_found: "גם בגוגל לא מצאנו מקום בשם הזה. נסו להדביק קישור מגוגל מפות",
  not_google_maps: "זה לא קישור של גוגל מפות",
  link_unreachable: "לא הצלחנו לפתוח את הקישור. נסו להעתיק אותו שוב מגוגל מפות",
  no_location: "לא מצאנו מיקום בקישור. פתחו את המקום בגוגל מפות ושתפו אותו משם",
};

export async function POST(req: NextRequest) {
  const user = await getUserFromRequest(req);
  if (!user) {
    return NextResponse.json(errorResponse("יש להתחבר", "AUTH_ERROR"), { status: 401 });
  }

  let text: unknown;
  try {
    ({ text } = await req.json());
  } catch {
    text = null;
  }
  if (typeof text !== "string" || !text.trim() || text.length > MAX_TEXT) {
    return NextResponse.json(errorResponse("נא להדביק קישור", "VALIDATION_ERROR"), { status: 400 });
  }

  try {
    const quota = await consumeActionQuota(user.id, "resolve_place_link", user.is_admin ? ADMIN_HOURLY_LIMIT : HOURLY_LIMIT);
    if (!quota.allowed) {
      return NextResponse.json(
        errorResponse("הגעתם למגבלת הייבוא לשעה. נסו שוב מאוחר יותר", "RATE_LIMITED"),
        { status: 429, headers: { "Retry-After": String(Math.max(1, Math.ceil((quota.resetAt.getTime() - Date.now()) / 1000))) } },
      );
    }

    const place = await resolvePlaceLink(text);
    return NextResponse.json(successResponse(place));
  } catch (err) {
    if (err instanceof ResolveError) {
      return NextResponse.json(errorResponse(MESSAGES[err.code], err.code.toUpperCase()), { status: 422 });
    }
    console.error("[POST /api/community-pois/resolve-link]", err);
    return NextResponse.json(errorResponse("שגיאה בקריאת הקישור", "SERVER_ERROR"), { status: 500 });
  }
}

export { OPTIONS } from "@/lib/api/cors";
