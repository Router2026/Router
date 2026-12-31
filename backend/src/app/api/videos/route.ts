import { NextRequest, NextResponse } from "next/server";
import { getVideos, createVideo } from "@/lib/videos/video-service";
import { getUserFromRequest } from "@/lib/auth/tokens";
import { successResponse, errorResponse } from "@/lib/api/response";

export async function GET() {
  try {
    const data = await getVideos();
    return NextResponse.json(successResponse(data));
  } catch (err) {
    console.error("[GET /api/videos]", err);
    return NextResponse.json(errorResponse("Failed to fetch videos", "DB_ERROR"), { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    if (!(await getUserFromRequest(req))) return NextResponse.json(errorResponse("יש להתחבר כדי להעלות סרטון", "AUTH_REQUIRED"), { status: 401 });
    const body = await req.json();
    if (typeof body?.title !== "string" || !body.title.trim()) return NextResponse.json(errorResponse("חסרה כותרת לסרטון", "INVALID_INPUT"), { status: 400 });
    const data = await createVideo(body);
    return NextResponse.json(successResponse(data), { status: 201 });
  } catch (err) {
    console.error("[POST /api/videos]", err);
    return NextResponse.json(errorResponse("Failed to create video", "DB_ERROR"), { status: 500 });
  }
}

export { OPTIONS } from "@/lib/api/cors";
