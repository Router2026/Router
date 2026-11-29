// GET  /api/plans — my group plans (signed in).
// POST /api/plans { title, kind?, description?, chosen_date?, region_id?, group_type? } — create one.

import { NextRequest } from "next/server";
import { getUserFromRequest } from "@/lib/auth/tokens";
import { fail, readBody, run } from "@/lib/group-plans/http";
import { createPlan, listMyPlans } from "@/lib/group-plans/plan-service";

export async function GET(req: NextRequest) {
  return run("GET /api/plans", async () => {
    const user = await getUserFromRequest(req);
    if (!user) throw fail.auth();
    return listMyPlans(user.id);
  });
}

export async function POST(req: NextRequest) {
  return run("POST /api/plans", async () => {
    const user = await getUserFromRequest(req);
    if (!user) throw fail.auth();
    return createPlan(user.id, await readBody(req));
  }, 201);
}

export { OPTIONS } from "@/lib/api/cors";
