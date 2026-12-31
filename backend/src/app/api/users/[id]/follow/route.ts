// PUT / DELETE /users/:id/follow — follow someone's new routes and reports, or stop.

import { NextRequest, NextResponse } from "next/server";
import { successResponse, errorResponse } from "@/lib/api/response";
import { getUserFromRequest } from "@/lib/auth/tokens";
import { setFollowing } from "@/lib/users/follow-service";

type Ctx = { params: Promise<{ id: string }> };

async function change(req: NextRequest, { params }: Ctx, follow: boolean) {
  try {
    const user = await getUserFromRequest(req);
    if (!user) return NextResponse.json(errorResponse("Unauthorized", "AUTH_ERROR"), { status: 401 });
    const { id } = await params;
    if (!/^\d{1,9}$/.test(id)) return NextResponse.json(errorResponse("Invalid user id", "VALIDATION_ERROR"), { status: 400 });
    if (Number(id) === user.id) return NextResponse.json(errorResponse("You cannot follow yourself", "SELF_FOLLOW"), { status: 400 });
    const result = await setFollowing(user.id, Number(id), follow);
    if (!result) return NextResponse.json(errorResponse("User not found", "NOT_FOUND"), { status: 404 });
    return NextResponse.json(successResponse(result));
  } catch (err) {
    console.error("[/api/users/:id/follow]", err);
    return NextResponse.json(errorResponse("Failed", "DB_ERROR"), { status: 500 });
  }
}

export const PUT = (req: NextRequest, ctx: Ctx) => change(req, ctx, true);
export const DELETE = (req: NextRequest, ctx: Ctx) => change(req, ctx, false);
export { OPTIONS } from "@/lib/api/cors";
