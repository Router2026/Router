// AI planning in the background. The request is saved, the agents run after the answer is sent, and the
// user can leave and come back: the row has the progress, and then the day.
//
// POST /api/ai/plan-jobs — { kind: "form" | "text", request, view?, notify_email? } → 201 { id }
//   request  the body of generate-route (form) or trip-agents (text)
//   view     whatever the page needs to show the request again; sent back as is
//   409 PLAN_RUNNING (with job_id) when one is already running. An AI plan is charged only when it is ready.
// GET  /api/ai/plan-jobs — the user's requests, newest first. `now` is the server's clock, for the progress.

import { NextRequest, NextResponse } from "next/server";
import { errorResponse } from "@/lib/api/response";
import { checkRateLimit } from "@/lib/auth/rate-limit";
import { asUser, send, toClientJob } from "@/lib/plan-jobs/http";
import { listJobs } from "@/lib/plan-jobs/store";
import { submitPlan, SubmitSchema } from "@/lib/plan-jobs/submit";

// Agents 80 s, then the backup planner, then the notification. Jobs older than 150 s are closed as lost (store.ts).
export const maxDuration = 120;

const RATE_LIMIT_PER_MIN = 6;

export const POST = (req: NextRequest) => asUser(req, "POST /api/ai/plan-jobs", async (user) => {
  if (!(await checkRateLimit(`plan-jobs:${user.id}`, RATE_LIMIT_PER_MIN, 60_000))) {
    return NextResponse.json(errorResponse("יותר מדי בקשות, נסו שוב בעוד דקה", "RATE_LIMITED"), { status: 429, headers: { "Retry-After": "60" } });
  }
  const parsed = SubmitSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json(errorResponse("הבקשה לא תקינה", "VALIDATION_ERROR"), { status: 400 });
  const out = await submitPlan(req, user, parsed.data);
  return "id" in out ? send({ id: out.id }, 201) : NextResponse.json(out.body, { status: out.status });
});

export const GET = (req: NextRequest) => asUser(req, "GET /api/ai/plan-jobs", async (user) =>
  send({ now: Date.now(), items: (await listJobs(user.id)).map(toClientJob) }));

export { OPTIONS } from "@/lib/api/cors";
