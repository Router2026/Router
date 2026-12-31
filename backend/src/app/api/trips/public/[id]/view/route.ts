// POST /trips/public/:id/view — someone opened the route's page.

import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { successResponse, errorResponse } from "@/lib/api/response";
import { clientIp } from "@/lib/auth/rate-limit";
import { getUserFromRequest } from "@/lib/auth/tokens";
import { countRouteView } from "@/lib/public-trips/route-social-service";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    if (!/^\d{1,9}$/.test(id)) return NextResponse.json(errorResponse("Invalid id", "VALIDATION_ERROR"), { status: 400 });
    const user = await getUserFromRequest(req).catch(() => null);
    const who = user ? `user:${user.id}` : `guest:${clientIp(req)}:${req.headers.get("user-agent") ?? ""}`;
    // Keyed with a server secret, so an address can't be looked up from the hash.
    const viewer = createHash("sha256").update(`${process.env.JWT_SECRET ?? ""}:${who}`).digest("hex").slice(0, 32);
    await countRouteView(Number(id), viewer, user?.id ?? null);
    return NextResponse.json(successResponse({ ok: true }));
  } catch (err) {
    console.error("[POST /api/trips/public/:id/view]", err);
    return NextResponse.json(errorResponse("Failed", "DB_ERROR"), { status: 500 });
  }
}

export { OPTIONS } from "@/lib/api/cors";
