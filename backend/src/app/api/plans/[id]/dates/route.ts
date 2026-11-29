// POST /api/plans/:id/dates { day: "YYYY-MM-DD" } — organizers: offer a day.

import { NextRequest } from "next/server";
import { authorizePlan, readBody, run } from "@/lib/group-plans/http";
import { addDate } from "@/lib/group-plans/plan-service";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return run("POST /api/plans/[id]/dates", async () => {
    const { plan, actor } = await authorizePlan(req, (await params).id);
    return addDate(plan, actor, (await readBody(req)).day);
  }, 201);
}

export { OPTIONS } from "@/lib/api/cors";
