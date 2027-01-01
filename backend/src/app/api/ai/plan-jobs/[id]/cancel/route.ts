// POST /api/ai/plan-jobs/:id/cancel — stops a running plan. Nothing is charged; the agents stop at their next step.
// `canceled: false` when it had already ended.

import { NextRequest } from "next/server";
import { onJob, send, type JobContext } from "@/lib/plan-jobs/http";
import { cancelJob } from "@/lib/plan-jobs/store";

export const POST = (req: NextRequest, ctx: JobContext) => onJob(req, ctx, "POST /api/ai/plan-jobs/:id/cancel", async (user, id) =>
  send({ canceled: await cancelJob(user.id, id) }));

export { OPTIONS } from "@/lib/api/cors";
