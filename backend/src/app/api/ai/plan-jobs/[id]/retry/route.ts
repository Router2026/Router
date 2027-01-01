// POST /api/ai/plan-jobs/:id/retry — plans the same request again → 201 { id } of the new one.
// One that failed or was canceled (never charged) is replaced by it; a finished day stays beside it.

import { NextRequest, NextResponse } from "next/server";
import { errorResponse } from "@/lib/api/response";
import { checkRateLimit } from "@/lib/auth/rate-limit";
import { NOT_FOUND, onJob, send, type JobContext } from "@/lib/plan-jobs/http";
import { deleteJob, getJob } from "@/lib/plan-jobs/store";
import { submitPlan, type Submit } from "@/lib/plan-jobs/submit";

export const maxDuration = 120; // as in ../../route.ts: the agents run in this function

export const POST = (req: NextRequest, ctx: JobContext) => onJob(req, ctx, "POST /api/ai/plan-jobs/:id/retry", async (user, id) => {
  if (!(await checkRateLimit(`plan-jobs:${user.id}`, 6, 60_000))) {
    return NextResponse.json(errorResponse("יותר מדי בקשות, נסו שוב בעוד דקה", "RATE_LIMITED"), { status: 429, headers: { "Retry-After": "60" } });
  }
  const job = await getJob(user.id, id);
  if (!job) return NOT_FOUND();
  const out = await submitPlan(req, user, { kind: job.kind, request: job.request as Submit["request"], view: job.view as Submit["view"], notify_email: job.notify_email });
  if (!("id" in out)) return NextResponse.json(out.body, { status: out.status });
  if (job.status === "failed" || job.status === "canceled") await deleteJob(user.id, id);
  return send({ id: out.id }, 201);
});

export { OPTIONS } from "@/lib/api/cors";
