// GET    /api/ai/plan-jobs/:id          — progress while it runs, then the day and the request behind it
//        ?watch=1                         the progress is on screen (so no email when it is ready)
// PATCH  /api/ai/plan-jobs/:id          — { notify_email?, route_id? (what it was saved as), seen?: true }
// DELETE /api/ai/plan-jobs/:id          — out of the history; a running one has to be canceled first

import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { errorResponse } from "@/lib/api/response";
import { NOT_FOUND, onJob, send, toClientDetail, type JobContext } from "@/lib/plan-jobs/http";
import { deleteJob, getJob, markWatched, patchJob } from "@/lib/plan-jobs/store";

const PatchSchema = z.object({ notify_email: z.boolean().optional(), route_id: z.number().int().positive().optional(), seen: z.literal(true).optional() });

export const GET = (req: NextRequest, ctx: JobContext) => onJob(req, ctx, "GET /api/ai/plan-jobs/:id", async (user, id) => {
  if (req.nextUrl.searchParams.get("watch")) await markWatched(user.id, id);
  const job = await getJob(user.id, id);
  return job ? send({ now: Date.now(), ...toClientDetail(job) }) : NOT_FOUND();
});

export const PATCH = (req: NextRequest, ctx: JobContext) => onJob(req, ctx, "PATCH /api/ai/plan-jobs/:id", async (user, id) => {
  const parsed = PatchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json(errorResponse("הבקשה לא תקינה", "VALIDATION_ERROR"), { status: 400 });
  await patchJob(user.id, id, parsed.data);
  return send({ ok: true });
});

export const DELETE = (req: NextRequest, ctx: JobContext) => onJob(req, ctx, "DELETE /api/ai/plan-jobs/:id", async (user, id) =>
  (await deleteJob(user.id, id)) ? send({ ok: true }) : NOT_FOUND());

export { OPTIONS } from "@/lib/api/cors";
