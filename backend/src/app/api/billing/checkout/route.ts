// POST /api/billing/checkout — starts a payment for a plan ({ plan: 'pro' }) and returns the
// provider's payment page URL. Answers 503 PAYMENTS_DISABLED until payments are on and a
// provider is set up (lib/billing/provider.ts).
import { NextRequest, NextResponse } from "next/server";
import { getUserFromRequest } from "@/lib/auth/tokens";
import { checkRateLimit } from "@/lib/auth/rate-limit";
import { paymentsEnabled } from "@/lib/billing/entitlements";
import { getPaymentProvider } from "@/lib/billing/provider";
import { isPlan } from "@/lib/billing/plans";
import { successResponse, errorResponse } from "@/lib/api/response";

export async function POST(req: NextRequest) {
  try {
    const user = await getUserFromRequest(req);
    if (!user) return NextResponse.json(errorResponse("Unauthorized", "AUTH_ERROR"), { status: 401 });
    const provider = getPaymentProvider();
    if (!paymentsEnabled() || !provider) {
      return NextResponse.json(errorResponse("Payments are not available", "PAYMENTS_DISABLED"), { status: 503 });
    }
    if (!await checkRateLimit(`billing-checkout:${user.id}`, 10, 60 * 60 * 1000)) {
      return NextResponse.json(errorResponse("Too many attempts. Try again later.", "RATE_LIMITED"), { status: 429 });
    }
    const { plan } = await req.json().catch(() => ({}));
    if (!isPlan(plan) || plan === "free") {
      return NextResponse.json(errorResponse("Unknown plan", "VALIDATION_ERROR"), { status: 400 });
    }
    const base = process.env.FRONTEND_URL || process.env.APP_URL || "";
    const session = await provider.createCheckout({
      userId: Number(user.id), email: user.email ?? null, plan, returnUrl: `${base}/pricing`,
    });
    return NextResponse.json(successResponse(session));
  } catch (err) {
    console.error("[POST /api/billing/checkout]", err);
    return NextResponse.json(errorResponse("Failed to start checkout", "SERVER_ERROR"), { status: 500 });
  }
}

export { OPTIONS } from "@/lib/api/cors";
