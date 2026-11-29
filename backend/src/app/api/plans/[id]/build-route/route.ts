// POST /api/plans/:id/build-route — organizers (signed in): build a day route from the plan with
// the trip agents (weather for the plan's date → order and schedule → write-up). Uses the chosen
// places, or the most liked when fewer than two were chosen, plus the group's notes and ideas.
// Returns { route_id, stops, warnings, ideas, filled_from_likes }. See lib/group-plans/build-route.ts.

import { NextRequest } from "next/server";
import { checkRateLimit } from "@/lib/auth/rate-limit";
import { consumeDailyAiBudget } from "@/lib/ai-route/daily-budget";
import { authorizePlan, fail, run } from "@/lib/group-plans/http";
import { buildRouteFromPlan } from "@/lib/group-plans/build-route";
import { getPlanState } from "@/lib/group-plans/plan-service";
import { isOrganizer } from "@/lib/group-plans/permissions";

// Weather + one summary model call; the same budget as the Trip Bucket smart build.
export const maxDuration = 60;

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return run("POST /api/plans/[id]/build-route", async () => {
    const { plan, actor } = await authorizePlan(req, (await params).id);
    if (!isOrganizer(actor) || actor.userId == null) throw fail.forbidden();
    if (!(await checkRateLimit(`plan-build:${actor.userId}`, 3, 60_000))) throw fail.limit("Too many builds, try again in a minute");
    const state = await getPlanState(plan, actor);
    // Site-wide daily cap: once it runs out, the write-up is the plain one (no model).
    const useModel = await consumeDailyAiBudget();
    return buildRouteFromPlan(plan, actor, state, { useModel });
  }, 201);
}

export { OPTIONS } from "@/lib/api/cors";
