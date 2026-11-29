// POST /api/plans/:id/items { title } — add to "who brings what".

import { NextRequest } from "next/server";
import { authorizePlan, readBody, run } from "@/lib/group-plans/http";
import { addItem } from "@/lib/group-plans/plan-service";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return run("POST /api/plans/[id]/items", async () => {
    const { plan, actor } = await authorizePlan(req, (await params).id);
    return addItem(plan, actor, (await readBody(req)).title);
  }, 201);
}

export { OPTIONS } from "@/lib/api/cors";
