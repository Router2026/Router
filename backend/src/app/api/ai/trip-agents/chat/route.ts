// POST /api/ai/trip-agents/chat
// A sentence about the plan on screen → the same day with only that changed, and one sentence about
// what was done. { understanding, day: <ReviseSchema>, date }. See lib/trip-agents/chat.ts.

import { NextRequest, NextResponse } from "next/server";
import { withFreeRun } from "@/lib/ai-credits/plans";
import { errorResponse, successResponse } from "@/lib/api/response";
import { consumeActionQuota } from "@/lib/api/user-action-limit";
import { getUserFromRequest } from "@/lib/auth/tokens";
import { chatAboutPlan, ChatSchema, DuplicateStopError } from "@/lib/trip-agents/chat";
import { PinConflictError } from "@/lib/trip-agents/day-constraints";
import { EditConflictError } from "@/lib/trip-agents/day-scheduler";
import { logPlanner } from "@/lib/trip-agents/events";
import { routePlanner } from "@/lib/trip-agents/wizard-planner";

export const maxDuration = 90;
const HOURLY_LIMIT = 30;
const ADMIN_HOURLY_LIMIT = 300;

const fail = (status: number, code: string, message: string, headers?: Record<string, string>) => NextResponse.json(errorResponse(message, code), { status, headers });

export async function POST(req: NextRequest) {
  const user = await getUserFromRequest(req);
  if (!user) return fail(401, "AUTH_REQUIRED", "יש להתחבר כדי לעדכן מסלול");
  const parsed = ChatSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail(400, "VALIDATION_ERROR", `ערך לא תקין בשדה: ${parsed.error.issues[0]?.path.join(".") || "day"}`);

  const quota = await consumeActionQuota(user.id, "chat_plan", user.is_admin ? ADMIN_HOURLY_LIMIT : HOURLY_LIMIT);
  if (!quota.allowed) {
    const wait = Math.max(1, Math.ceil((quota.resetAt.getTime() - Date.now()) / 1000));
    return fail(429, "HOURLY_QUOTA", "הגעת למכסת העדכונים לשעה. אפשר להמשיך לערוך ידנית ולנסות שוב מאוחר יותר", { "Retry-After": String(wait) });
  }

  const { day, understanding } = parsed.data;
  const log = (data: Record<string, unknown>) => logPlanner(user.id, understanding.id, "corrected", {
    text: day.instruction, edits: day.stops.flatMap((s) => s.edits.map((e) => `${e}:${s.name}`)), removed: day.removed.map((r) => r.name), ...data,
  });
  try {
    const answer = (useModel: boolean) => chatAboutPlan(parsed.data, { useModel });
    const reply = routePlanner() === "agents" ? await withFreeRun(user.id, "chat", answer) : await answer(false);
    log({ changes: reply.revision.changes.map((c) => `${c.type}:${c.name}`), note: reply.revision.note });
    return NextResponse.json(successResponse(reply));
  } catch (err) {
    if (err instanceof PinConflictError) {
      log({ failed: "pins" });
      return fail(422, "PIN_CONFLICT", err.conflicts.map((c) => c.message).join(" "));
    }
    if (err instanceof EditConflictError) { log({ failed: "edits" }); return fail(422, "EDIT_CONFLICT", err.message); }
    if (err instanceof DuplicateStopError) return fail(400, "DUPLICATE_STOP", "אותו מקום מופיע פעמיים במסלול. צריך להסיר אחת מהעצירות");
    console.error("[POST /api/ai/trip-agents/chat]", err);
    log({ failed: "error" });
    return fail(500, "REVISE_ERROR", "העדכון לא הצליח. המסלול שלך לא השתנה, ואפשר לנסות שוב");
  }
}

export { OPTIONS } from "@/lib/api/cors";
