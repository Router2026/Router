// PATCH  /api/plans/:id/members/:memberId { role: "co" | "member" } — owner: (un)make co-organizer.
// DELETE /api/plans/:id/members/:memberId — organizers remove someone (rules in permissions.ts).

import { NextRequest } from "next/server";
import { authorizePlan, fail, parseId, readBody, run } from "@/lib/group-plans/http";
import { removeMember, setRole } from "@/lib/group-plans/plan-service";

type Ctx = { params: Promise<{ id: string; memberId: string }> };

export async function PATCH(req: NextRequest, { params }: Ctx) {
  return run("PATCH /api/plans/[id]/members/[memberId]", async () => {
    const p = await params;
    const { plan, actor } = await authorizePlan(req, p.id);
    const memberId = parseId(p.memberId);
    if (!memberId) throw fail.notFound("Member");
    return setRole(plan, actor, memberId, (await readBody(req)).role);
  });
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  return run("DELETE /api/plans/[id]/members/[memberId]", async () => {
    const p = await params;
    const { plan, actor } = await authorizePlan(req, p.id);
    const memberId = parseId(p.memberId);
    if (!memberId) throw fail.notFound("Member");
    return removeMember(plan, actor, memberId);
  });
}

export { OPTIONS } from "@/lib/api/cors";
