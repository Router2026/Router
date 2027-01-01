// What the plan-jobs routes share: who asks, which job, and the shape a job is sent in.

import { NextRequest, NextResponse } from "next/server";
import { errorResponse } from "@/lib/api/response";
import { getUserFromRequest } from "@/lib/auth/tokens";
import { canSendEmail } from "@/lib/email/mailer";
import type { PlanJobDetail, PlanJobRow } from "./store";

type User = NonNullable<Awaited<ReturnType<typeof getUserFromRequest>>>;
export type JobContext = { params: Promise<{ id: string }> };
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export const NOT_FOUND = () => NextResponse.json(errorResponse("התכנון לא נמצא", "NOT_FOUND"), { status: 404 });
const NO_STORE = { "Cache-Control": "no-store" };
export const send = (data: unknown, status = 200) => NextResponse.json({ data, error: null }, { status, headers: NO_STORE });

/** Signed-in only; a failure is logged and answered with a general message. */
export async function asUser(req: NextRequest, what: string, fn: (user: User) => Promise<NextResponse>): Promise<NextResponse> {
  try {
    const user = await getUserFromRequest(req);
    if (!user) return NextResponse.json(errorResponse("יש להתחבר כדי לתכנן מסלול", "AUTH_REQUIRED"), { status: 401 });
    return await fn(user);
  } catch (err) {
    console.error(`[${what}]`, err);
    return NextResponse.json(errorResponse("משהו השתבש. אפשר לנסות שוב בעוד רגע.", "SERVER_ERROR"), { status: 500 });
  }
}

/** The same, for one job. Somebody else's id looks like one that doesn't exist. */
export async function onJob(req: NextRequest, ctx: JobContext, what: string, fn: (user: User, id: string) => Promise<NextResponse>): Promise<NextResponse> {
  const { id } = await ctx.params;
  return UUID.test(id) ? asUser(req, what, (user) => fn(user, id)) : NOT_FOUND();
}

export function toClientJob(j: PlanJobRow) {
  const { error_code, error_message, ...rest } = j;
  return { ...rest, error: error_code ? { code: error_code, message: error_message ?? "" } : null };
}

export function toClientDetail(j: PlanJobDetail) {
  const { request, view, draft, result, verified, ...row } = j;
  const running = j.status === "running";
  return {
    ...toClientJob(row), can_email: verified && canSendEmail(),
    // Asked for every couple of seconds while it runs: only what changes.
    ...(running ? { draft } : { request, view, result }),
  };
}
