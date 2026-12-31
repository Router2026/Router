// GET   /admin/ai — AI costs, heavy users, accounts that look like one person, and the limits
// PATCH /admin/ai — change the limits: { free_monthly_plans?, daily_cap_usd?, warn_percent?, monthly_contribution_credits? }

import { NextRequest, NextResponse } from "next/server";
import { getAiUsage } from "@/lib/ai-credits/admin";
import { cleanSettings, saveAiSettings } from "@/lib/ai-credits/settings";
import { successResponse, errorResponse } from "@/lib/api/response";
import { getUserFromRequest } from "@/lib/auth/tokens";

const denied = () => NextResponse.json(errorResponse("Unauthorized", "UNAUTHORIZED"), { status: 401 });

export async function GET(req: NextRequest) {
  try {
    const user = await getUserFromRequest(req);
    if (!user?.is_admin) return denied();
    return NextResponse.json(successResponse(await getAiUsage()), { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[GET /api/admin/ai]", err);
    return NextResponse.json(errorResponse("Failed", "DB_ERROR"), { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const user = await getUserFromRequest(req);
    if (!user?.is_admin) return denied();
    const values = cleanSettings(await req.json().catch(() => null));
    if (!values) return NextResponse.json(errorResponse("Invalid settings", "VALIDATION_ERROR"), { status: 400 });
    return NextResponse.json(successResponse(await saveAiSettings(values, user.id)));
  } catch (err) {
    console.error("[PATCH /api/admin/ai]", err);
    return NextResponse.json(errorResponse("Failed", "DB_ERROR"), { status: 500 });
  }
}

export { OPTIONS } from "@/lib/api/cors";
