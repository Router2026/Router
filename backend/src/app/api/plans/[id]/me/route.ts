// PATCH  /api/plans/:id/me { rsvp?, plus_count?, guest_name? } — my RSVP and who I bring.
// DELETE /api/plans/:id/me — leave the plan (not the owner).

import { NextRequest } from "next/server";
import { authorizePlan, readBody, run } from "@/lib/group-plans/http";
import { removeMember, updateMe } from "@/lib/group-plans/plan-service";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: NextRequest, { params }: Ctx) {
  return run("PATCH /api/plans/[id]/me", async () => {
    const { plan, actor } = await authorizePlan(req, (await params).id);
    return updateMe(plan, actor, await readBody(req));
  });
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  return run("DELETE /api/plans/[id]/me", async () => {
    const { plan, actor } = await authorizePlan(req, (await params).id);
    return removeMember(plan, actor, actor.memberId);
  });
}

export { OPTIONS } from "@/lib/api/cors";
