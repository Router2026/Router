// GET /users/:id/image?kind=avatar|cover — a profile picture that is stored in the database.
// The link carries a hash of the picture (v), so the answer can be cached forever.

import { NextRequest, NextResponse } from "next/server";
import { errorResponse } from "@/lib/api/response";
import { getUserImage } from "@/lib/users/user-image";

type Params = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Params) {
  try {
    const { id } = await params;
    const kind = req.nextUrl.searchParams.get("kind") ?? "avatar";
    if (!/^\d{1,9}$/.test(id) || (kind !== "avatar" && kind !== "cover")) {
      return NextResponse.json(errorResponse("Invalid request", "VALIDATION_ERROR"), { status: 400 });
    }
    const image = await getUserImage(Number(id), kind);
    if (!image) return NextResponse.json(errorResponse("Image not found", "NOT_FOUND"), { status: 404 });
    return new NextResponse(new Uint8Array(image.body), {
      headers: {
        "Content-Type": image.type,
        "Cache-Control": "public, max-age=31536000, s-maxage=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
        "Cross-Origin-Resource-Policy": "cross-origin",
      },
    });
  } catch (err) {
    console.error("[GET /api/users/:id/image]", err);
    return NextResponse.json(errorResponse("Failed", "DB_ERROR"), { status: 500 });
  }
}

export { OPTIONS } from "@/lib/api/cors";
