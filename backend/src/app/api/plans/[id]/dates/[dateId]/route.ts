// POST   /api/plans/:id/dates/:dateId { answer: "yes" | "maybe" | null } — my answer for that day.
// DELETE /api/plans/:id/dates/:dateId — organizers: remove the option.

import { NextRequest } from "next/server";
import { authorizePlan, fail, parseId, readBody, run } from "@/lib/group-plans/http";
import { deleteDate, voteDate } from "@/lib/group-plans/plan-service";

type Ctx = { params: Promise<{ id: string; dateId: string }> };

export async function POST(req: NextRequest, { params }: Ctx) {
  return run("POST /api/plans/[id]/dates/[dateId]", async () => {
    const p = await params;
    const { plan, actor } = await authorizePlan(req, p.id);
    const dateId = parseId(p.dateId);
    if (!dateId) throw fail.notFound("Date");
    return voteDate(plan, actor, dateId, (await readBody(req)).answer ?? null);
  });
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  return run("DELETE /api/plans/[id]/dates/[dateId]", async () => {
    const p = await params;
    const { plan, actor } = await authorizePlan(req, p.id);
    const dateId = parseId(p.dateId);
    if (!dateId) throw fail.notFound("Date");
    return deleteDate(plan, actor, dateId);
  });
}

export { OPTIONS } from "@/lib/api/cors";
