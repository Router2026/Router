// GET /users/by-name/:username — the public page behind /u/<username>.

import { NextRequest, NextResponse } from "next/server";
import { successResponse, errorResponse } from "@/lib/api/response";
import { findUserIdByUsername, getPublicUserPage } from "@/lib/users/public-profile";

type Params = { params: Promise<{ username: string }> };

export async function GET(_req: NextRequest, { params }: Params) {
  try {
    const id = await findUserIdByUsername((await params).username);
    const page = id === null ? null : await getPublicUserPage(id);
    if (!page) return NextResponse.json(errorResponse("User not found", "NOT_FOUND"), { status: 404 });
    return NextResponse.json(successResponse(page));
  } catch (err) {
    console.error("[GET /api/users/by-name/:username]", err);
    return NextResponse.json(errorResponse("Failed", "DB_ERROR"), { status: 500 });
  }
}

export { OPTIONS } from "@/lib/api/cors";
