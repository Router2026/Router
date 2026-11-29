// PATCH  /api/plans/:id/items/:itemId { change: claim | unclaim | done | undone }
// DELETE /api/plans/:id/items/:itemId — whoever added it, or organizers.

import { NextRequest } from "next/server";
import { authorizePlan, fail, parseId, readBody, run } from "@/lib/group-plans/http";
import { changeItem, deleteItem } from "@/lib/group-plans/plan-service";

type Ctx = { params: Promise<{ id: string; itemId: string }> };

export async function PATCH(req: NextRequest, { params }: Ctx) {
  return run("PATCH /api/plans/[id]/items/[itemId]", async () => {
    const p = await params;
    const { plan, actor } = await authorizePlan(req, p.id);
    const itemId = parseId(p.itemId);
    if (!itemId) throw fail.notFound("Item");
    return changeItem(plan, actor, itemId, (await readBody(req)).change);
  });
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  return run("DELETE /api/plans/[id]/items/[itemId]", async () => {
    const p = await params;
    const { plan, actor } = await authorizePlan(req, p.id);
    const itemId = parseId(p.itemId);
    if (!itemId) throw fail.notFound("Item");
    return deleteItem(plan, actor, itemId);
  });
}

export { OPTIONS } from "@/lib/api/cors";
