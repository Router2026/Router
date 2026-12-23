// POST /api/auth/change-email — sends a confirmation link to the new address ({ password, new_email }).
import { NextRequest, NextResponse } from "next/server";
import { getUserFromRequest } from "@/lib/auth/tokens";
import { checkRateLimit } from "@/lib/auth/rate-limit";
import { requestEmailChange } from "@/lib/auth/account-change";
import { successResponse, errorResponse } from "@/lib/api/response";
import { accountErrorResponse } from "@/lib/auth/account-change-http";

export async function POST(req: NextRequest) {
  try {
    const user = await getUserFromRequest(req);
    if (!user) return NextResponse.json(errorResponse("Unauthorized", "AUTH_ERROR"), { status: 401 });
    // Password guessing and mail flooding: 5 requests per hour.
    if (!await checkRateLimit(`change-email:${user.id}`, 5, 60 * 60 * 1000)) {
      return NextResponse.json(errorResponse("Too many attempts. Try again later.", "RATE_LIMITED"), { status: 429 });
    }
    const { password, new_email } = await req.json();
    const result = await requestEmailChange(user, password, new_email);
    if (!result.ok) return accountErrorResponse(result.error);
    return NextResponse.json(successResponse({ sent: true }));
  } catch (err) {
    console.error("[POST /api/auth/change-email]", err);
    return NextResponse.json(errorResponse("Failed to start email change", "SERVER_ERROR"), { status: 500 });
  }
}

export { OPTIONS } from "@/lib/api/cors";
