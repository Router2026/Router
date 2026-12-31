// GET /users/:id — a user's public page, by id. By name: /users/by-name/:username.

import { NextRequest, NextResponse } from "next/server";
import { getUserFromRequest } from "@/lib/auth/tokens";
import { successResponse, errorResponse } from "@/lib/api/response";
import { getPublicUserPage } from "@/lib/users/public-profile";

type Params = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Params) {
  try {
    const { id } = await params;
    if (!/^\d{1,9}$/.test(id)) {
      return NextResponse.json(errorResponse("Invalid user id", "VALIDATION_ERROR"), { status: 400 });
    }
    const page = await getPublicUserPage(Number(id), (await getUserFromRequest(req).catch(() => null))?.id ?? null);
    if (!page) return NextResponse.json(errorResponse("User not found", "NOT_FOUND"), { status: 404 });
    return NextResponse.json(successResponse(page));
  } catch (err) {
    console.error("[GET /api/users/:id]", err);
    return NextResponse.json(errorResponse("Failed", "DB_ERROR"), { status: 500 });
  }
}

export { OPTIONS } from "@/lib/api/cors";
