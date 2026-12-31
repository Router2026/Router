import { NextRequest, NextResponse } from "next/server";
import { getRoutes, createRoute } from "@/lib/routes/route-service";
import { isOwnAiPlan } from "@/lib/ai-credits/plans";
import { getUserFromRequest } from "@/lib/auth/tokens";
import { routeNameProblem } from "@/lib/routes/route-name";
import { successResponse, errorResponse } from "@/lib/api/response";

export async function GET(req: NextRequest) {
  try {
    const user = await getUserFromRequest(req);
    // Everyone sees their own routes and the ones they joined. The admin panel asks for all (?all=1);
    // signed out sees nothing (getRoutes() with no user id means *every* route).
    if (!user) return NextResponse.json(successResponse([]));
    const data = await getRoutes(user.is_admin && req.nextUrl.searchParams.get("all") === "1" ? undefined : user.id, user.id);
    return NextResponse.json(successResponse(data));
  } catch (err) {
    console.error("[GET /api/routes]", err);
    return NextResponse.json(errorResponse("Failed to fetch routes", "DB_ERROR"), { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    // Signed-in users only: a route without an owner can't be listed, edited or deleted by anyone.
    const user = await getUserFromRequest(req);
    if (!user) return NextResponse.json(errorResponse("יש להתחבר כדי לשמור מסלול", "AUTH_REQUIRED"), { status: 401 });
    const body = await req.json();
    const nameProblem = routeNameProblem(body?.name);
    if (nameProblem) return NextResponse.json(errorResponse(nameProblem, "VALIDATION_ERROR"), { status: 400 });
    body.name = body.name.trim();
    // The owner always comes from the token, never from the body.
    // "Planned by AI" only for a plan this user really got from the AI planner (its run id).
    const plannedBy = (await isOwnAiPlan(body.ai_run_id, user.id)) ? "ai" : "manual";
    const data = await createRoute({ ...body, user_id: user.id }, plannedBy);
    return NextResponse.json(successResponse(data), { status: 201 });
  } catch (err) {
    console.error("[POST /api/routes]", err);
    return NextResponse.json(errorResponse("Failed to create route", "DB_ERROR"), { status: 500 });
  }
}

export { OPTIONS } from "@/lib/api/cors";
