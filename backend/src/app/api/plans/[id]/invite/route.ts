// POST   /api/plans/:id/invite — organizers: a new invite link (the previous one stops working).
// DELETE /api/plans/:id/invite — organizers: turn the link off. Members who joined stay.
// The current link comes with GET /api/plans/:id (invite_token, organizers only).

import { NextRequest } from "next/server";
import { authorizePlan, run } from "@/lib/group-plans/http";
import { setInvite } from "@/lib/group-plans/plan-service";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, { params }: Ctx) {
  return run("POST /api/plans/[id]/invite", async () => {
    const { plan, actor } = await authorizePlan(req, (await params).id);
    return setInvite(plan, actor, "new");
  }, 201);
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  return run("DELETE /api/plans/[id]/invite", async () => {
    const { plan, actor } = await authorizePlan(req, (await params).id);
    return setInvite(plan, actor, "off");
  });
}

export { OPTIONS } from "@/lib/api/cors";
