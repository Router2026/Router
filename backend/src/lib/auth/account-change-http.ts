import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/api/response";
import type { AccountChangeError } from "@/lib/auth/account-change";

const STATUS: Record<AccountChangeError, number> = {
  VALIDATION_ERROR: 400, WRONG_PASSWORD: 403, SAME_EMAIL: 400, EMAIL_TAKEN: 409,
  EMAIL_UNAVAILABLE: 503, INVALID_TOKEN: 400, ALREADY_USED: 409, AUTH_ERROR: 502,
};

/** The HTTP answer for an account-change failure (the client shows a Hebrew message per code). */
export function accountErrorResponse(code: AccountChangeError) {
  return NextResponse.json(errorResponse(code.toLowerCase().replace(/_/g, " "), code), { status: STATUS[code] });
}
