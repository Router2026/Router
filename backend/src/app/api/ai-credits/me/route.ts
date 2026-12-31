// GET /ai-credits/me — free plans left this month, the credit balance, and every credit movement.
// ?summary=1 leaves the movements out (the planner needs only what is left).

import { NextRequest, NextResponse } from "next/server";
import { successResponse, errorResponse } from "@/lib/api/response";
import { getUserFromRequest } from "@/lib/auth/tokens";
import { getAllowance } from "@/lib/ai-credits/plans";
import { getAiSettings } from "@/lib/ai-credits/settings";
import { aiAvailable } from "@/lib/ai-credits/spend";
import { listEntries } from "@/lib/ai-credits/wallet";

export async function GET(req: NextRequest) {
  try {
    const user = await getUserFromRequest(req);
    if (!user) return NextResponse.json(errorResponse("Unauthorized", "AUTH_ERROR"), { status: 401 });
    const summary = !!req.nextUrl.searchParams.get("summary");
    const [allowance, open, entries, settings] = await Promise.all([
      getAllowance(user.id), aiAvailable(), summary ? null : listEntries(user.id), getAiSettings(),
    ]);
    return NextResponse.json(successResponse({
      ...allowance, unlimited: user.is_admin === true, paused: !open, monthly_contribution_credits: settings.monthly_contribution_credits,
      ...(entries ? { entries } : {}),
    }), { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[GET /api/ai-credits/me]", err);
    return NextResponse.json(errorResponse("Failed", "DB_ERROR"), { status: 500 });
  }
}

export { OPTIONS } from "@/lib/api/cors";
