// POST /api/plans/:id/places { location_id } | { custom_name }, note? — add to the shared list.

import { NextRequest } from "next/server";
import { authorizePlan, readBody, run } from "@/lib/group-plans/http";
import { addPlace } from "@/lib/group-plans/plan-service";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return run("POST /api/plans/[id]/places", async () => {
    const { plan, actor } = await authorizePlan(req, (await params).id);
    return addPlace(plan, actor, await readBody(req));
  }, 201);
}

export { OPTIONS } from "@/lib/api/cors";
