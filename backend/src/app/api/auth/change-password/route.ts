// POST /api/auth/change-password — signed-in users change their password ({ current_password, new_password }).
import { NextRequest, NextResponse } from "next/server";
import { getUserFromRequest } from "@/lib/auth/tokens";
import { checkRateLimit } from "@/lib/auth/rate-limit";
import { changePassword } from "@/lib/auth/account-change";
import { successResponse, errorResponse } from "@/lib/api/response";
import { accountErrorResponse } from "@/lib/auth/account-change-http";

export async function POST(req: NextRequest) {
  try {
    const user = await getUserFromRequest(req);
    if (!user) return NextResponse.json(errorResponse("Unauthorized", "AUTH_ERROR"), { status: 401 });
    // Guessing the current password from a stolen session: 5 tries per 15 minutes.
    if (!await checkRateLimit(`change-password:${user.id}`, 5, 15 * 60 * 1000)) {
      return NextResponse.json(errorResponse("Too many attempts. Try again later.", "RATE_LIMITED"), { status: 429 });
    }
    const { current_password, new_password } = await req.json();
    const result = await changePassword(user, current_password, new_password);
    if (!result.ok) return accountErrorResponse(result.error);
    // The change ends every session; the new one keeps this device signed in.
    return NextResponse.json(successResponse({ changed: true, token: result.token ?? null, refresh_token: result.refresh_token ?? null }));
  } catch (err) {
    console.error("[POST /api/auth/change-password]", err);
    return NextResponse.json(errorResponse("Failed to change password", "SERVER_ERROR"), { status: 500 });
  }
}

export { OPTIONS } from "@/lib/api/cors";
