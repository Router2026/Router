// GET /users/me/following?list=followers|following — the user's own lists; nobody else's are public.

import { NextRequest, NextResponse } from "next/server";
import { successResponse, errorResponse } from "@/lib/api/response";
import { getUserFromRequest } from "@/lib/auth/tokens";
import { listFollows } from "@/lib/users/follow-service";

export async function GET(req: NextRequest) {
  try {
    const user = await getUserFromRequest(req);
    if (!user) return NextResponse.json(errorResponse("Unauthorized", "AUTH_ERROR"), { status: 401 });
    const which = req.nextUrl.searchParams.get("list") === "followers" ? "followers" : "following";
    return NextResponse.json(successResponse(await listFollows(user.id, which)));
  } catch (err) {
    console.error("[GET /api/users/me/following]", err);
    return NextResponse.json(errorResponse("Failed", "DB_ERROR"), { status: 500 });
  }
}

export { OPTIONS } from "@/lib/api/cors";
