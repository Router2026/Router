// GET    /api/plans/:id — members (signed in or guest): the whole plan.
// PATCH  /api/plans/:id — organizers: title, kind, description, stage, chosen_date, region_id, group_type.
// DELETE /api/plans/:id — owner.

import { NextRequest } from "next/server";
import { authorizePlan, readBody, run } from "@/lib/group-plans/http";
import { deletePlan, getPlanState, updatePlan } from "@/lib/group-plans/plan-service";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Ctx) {
  return run("GET /api/plans/[id]", async () => {
    const { plan, actor } = await authorizePlan(req, (await params).id);
    return getPlanState(plan, actor);
  });
}

export async function PATCH(req: NextRequest, { params }: Ctx) {
  return run("PATCH /api/plans/[id]", async () => {
    const { plan, actor } = await authorizePlan(req, (await params).id);
    return updatePlan(plan, actor, await readBody(req));
  });
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  return run("DELETE /api/plans/[id]", async () => {
    const { plan, actor } = await authorizePlan(req, (await params).id);
    return deletePlan(plan, actor);
  });
}

export { OPTIONS } from "@/lib/api/cors";
