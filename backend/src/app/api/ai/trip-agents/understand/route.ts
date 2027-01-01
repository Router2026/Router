// POST /api/ai/trip-agents/understand
// One turn of the conversation before the plan: { current?, message? | answer? } → what Router
// understood, one question at most, and what the user has to decide. Nothing is planned and no plan or
// credit is used. A message costs one small model call; a button costs none.

import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withFreeRun } from "@/lib/ai-credits/plans";
import { errorResponse, successResponse } from "@/lib/api/response";
import { consumeActionQuota } from "@/lib/api/user-action-limit";
import { getUserFromRequest } from "@/lib/auth/tokens";
import { logPlanner, understoodLog } from "@/lib/trip-agents/events";
import { lastStart } from "@/lib/trip-agents/history";
import { MAX_QUERY_CHARS } from "@/lib/trip-agents/intent-agent";
import { AnswerSchema, understand, UnderstandingSchema } from "@/lib/trip-agents/understanding";

export const maxDuration = 60;
const HOURLY_LIMIT = 60;
const ADMIN_HOURLY_LIMIT = 600;

const BodySchema = z.object({
  current: UnderstandingSchema.nullable().default(null),
  message: z.string().trim().min(2).max(MAX_QUERY_CHARS).optional(),
  answer: AnswerSchema.optional(),
}).refine((b) => !!b.message !== !!b.answer && (!!b.message || !!b.current));

const fail = (status: number, code: string, message: string, headers?: Record<string, string>) => NextResponse.json(errorResponse(message, code), { status, headers });

export async function POST(req: NextRequest) {
  const user = await getUserFromRequest(req);
  if (!user) return fail(401, "AUTH_REQUIRED", "יש להתחבר כדי לתכנן מסלול");
  const parsed = BodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail(400, "VALIDATION_ERROR", `ההודעה צריכה להיות באורך 2-${MAX_QUERY_CHARS} תווים`);
  const { current, message, answer } = parsed.data;

  const quota = await consumeActionQuota(user.id, "understand_trip", user.is_admin ? ADMIN_HOURLY_LIMIT : HOURLY_LIMIT);
  if (!quota.allowed) {
    const wait = Math.max(1, Math.ceil((quota.resetAt.getTime() - Date.now()) / 1000));
    return fail(429, "HOURLY_QUOTA", "שלחת הרבה הודעות בשעה האחרונה. אפשר להמשיך עוד מעט", { "Retry-After": String(wait) });
  }

  try {
    const turn = (useModel: boolean) => understand(current, { message, answer }, current?.id ?? randomUUID(), { useModel, lastStart: () => lastStart(user.id) });
    const reply = message ? await withFreeRun(user.id, "understand", turn) : await turn(false);
    logPlanner(user.id, reply.understanding.id, "understood", { ...understoodLog(reply), correction: !!current && !!message, button: answer?.value ?? null });
    return NextResponse.json(successResponse(reply));
  } catch (err) {
    console.error("[POST /api/ai/trip-agents/understand]", err);
    return fail(500, "UNDERSTAND_ERROR", "לא הצלחתי לקרוא את הבקשה כרגע. אפשר לנסות שוב");
  }
}

export { OPTIONS } from "@/lib/api/cors";
