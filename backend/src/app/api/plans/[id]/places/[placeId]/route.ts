// POST   /api/plans/:id/places/:placeId { action: like | choose | drop | reopen }
// DELETE /api/plans/:id/places/:placeId — whoever added it (while collecting) or organizers.

import { NextRequest } from "next/server";
import { authorizePlan, fail, parseId, readBody, run } from "@/lib/group-plans/http";
import { actOnPlace, deletePlace } from "@/lib/group-plans/plan-service";

type Ctx = { params: Promise<{ id: string; placeId: string }> };

export async function POST(req: NextRequest, { params }: Ctx) {
  return run("POST /api/plans/[id]/places/[placeId]", async () => {
    const p = await params;
    const { plan, actor } = await authorizePlan(req, p.id);
    const placeId = parseId(p.placeId);
    if (!placeId) throw fail.notFound("Place");
    return actOnPlace(plan, actor, placeId, (await readBody(req)).action);
  });
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  return run("DELETE /api/plans/[id]/places/[placeId]", async () => {
    const p = await params;
    const { plan, actor } = await authorizePlan(req, p.id);
    const placeId = parseId(p.placeId);
    if (!placeId) throw fail.notFound("Place");
    return deletePlace(plan, actor, placeId);
  });
}

export { OPTIONS } from "@/lib/api/cors";
