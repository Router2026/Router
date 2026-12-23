// POST /api/auth/confirm-email-change — applies an email change from the emailed link ({ token }).
import { NextRequest, NextResponse } from "next/server";
import { checkRateLimit, clientIp } from "@/lib/auth/rate-limit";
import { confirmEmailChange } from "@/lib/auth/account-change";
import { successResponse, errorResponse } from "@/lib/api/response";
import { accountErrorResponse } from "@/lib/auth/account-change-http";

export async function POST(req: NextRequest) {
  try {
    if (!await checkRateLimit(`confirm-email:${clientIp(req)}`, 20, 60 * 60 * 1000)) {
      return NextResponse.json(errorResponse("Too many attempts. Try again later.", "RATE_LIMITED"), { status: 429 });
    }
    const { token } = await req.json();
    const result = await confirmEmailChange(token);
    if (!result.ok) return accountErrorResponse(result.error);
    return NextResponse.json(successResponse({ email: result.email }));
  } catch (err) {
    console.error("[POST /api/auth/confirm-email-change]", err);
    return NextResponse.json(errorResponse("Failed to change email", "SERVER_ERROR"), { status: 500 });
  }
}

export { OPTIONS } from "@/lib/api/cors";
