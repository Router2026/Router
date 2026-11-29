// GET  /api/plans/join/:token — what the invite is for. No sign-in needed (the WhatsApp landing page).
// POST /api/plans/join/:token — join. Signed in: as yourself. Otherwise { guest_name } joins as a
//                               guest and returns guest_token once; send it as X-Plan-Guest.

import { NextRequest } from "next/server";
import { getUserFromRequest } from "@/lib/auth/tokens";
import { fail, readBody, run } from "@/lib/group-plans/http";
import { joinAsGuest, joinAsUser, previewInvite } from "@/lib/group-plans/plan-service";

type Ctx = { params: Promise<{ token: string }> };

export async function GET(_req: NextRequest, { params }: Ctx) {
  return run("GET /api/plans/join/[token]", async () => {
    const preview = await previewInvite((await params).token);
    if (!preview) throw fail.notFound("Invite");
    return preview;
  });
}

export async function POST(req: NextRequest, { params }: Ctx) {
  return run("POST /api/plans/join/[token]", async () => {
    const { token } = await params;
    const user = await getUserFromRequest(req);
    if (user) return joinAsUser(token, user.id);
    return joinAsGuest(token, (await readBody(req)).guest_name);
  });
}

export { OPTIONS } from "@/lib/api/cors";
