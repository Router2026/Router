import { NextRequest, NextResponse } from "next/server";
import { likeVideo } from "@/lib/videos/video-service";
import { getUserFromRequest } from "@/lib/auth/tokens";
import { successResponse, errorResponse } from "@/lib/api/response";

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    if (!(await getUserFromRequest(req))) return NextResponse.json(errorResponse("יש להתחבר כדי לסמן לייק", "AUTH_REQUIRED"), { status: 401 });
    const { id } = await params;
    const data = await likeVideo(Number.parseInt(id));
    if (!data) {
      return NextResponse.json(errorResponse("Video not found", "NOT_FOUND"), { status: 404 });
    }
    return NextResponse.json(successResponse(data));
  } catch (err) {
    console.error("[PATCH /api/videos/[id]/like]", err);
    return NextResponse.json(errorResponse("Failed to like video", "DB_ERROR"), { status: 500 });
  }
}

export { OPTIONS } from "@/lib/api/cors";
