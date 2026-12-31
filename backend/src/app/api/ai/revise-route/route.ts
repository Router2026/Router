// POST /api/ai/revise-route
// Improves a day the user already has: { request: <the generate-route body>, day: <ReviseSchema> }.
// Only the update goes to the model (the current day, the edits, what is locked), and the answer says
// what changed and why. See lib/trip-agents/revise.ts.

import { NextRequest, NextResponse } from "next/server";
import { successResponse, errorResponse } from "@/lib/api/response";
import { consumeActionQuota } from "@/lib/api/user-action-limit";
import { getUserFromRequest } from "@/lib/auth/tokens";
import { rawDb } from "@/lib/db/raw-client";
import { withFreeRun } from "@/lib/ai-credits/plans";
import { MAX_STOPS, MIN_STOPS } from "@/lib/ai-route/plan-input";
import { normalizeTime, parseRouteRequest } from "@/lib/ai-route/http";
import { findPinConflicts, PinConflictError } from "@/lib/trip-agents/day-constraints";
import { EditConflictError } from "@/lib/trip-agents/day-scheduler";
import { resolveConstraints } from "@/lib/trip-agents/day-request";
import { ReviseSchema, reviseRoute } from "@/lib/trip-agents/revise";
import { regionPlaces, routePlanner } from "@/lib/trip-agents/wizard-planner";

/** One model call, cut at 30 s and retried once at most. */
export const maxDuration = 90;
/** A revision costs one small model call, a plan about six: its own limit, not the monthly plans. */
const HOURLY_LIMIT = 20;
const ADMIN_HOURLY_LIMIT = 200;

const fail = (status: number, code: string, message: string) => NextResponse.json(errorResponse(message, code), { status });

export async function POST(req: NextRequest) {
  const user = await getUserFromRequest(req);
  if (!user) return fail(401, "AUTH_REQUIRED", "יש להתחבר כדי לעדכן מסלול");

  const body = (await req.json().catch(() => null)) as { request?: unknown; day?: unknown } | null;
  // The pins of the original form may have been edited since: the day's own stops say what is pinned.
  const parsed = parseRouteRequest({ ...(body?.request as object | undefined), pinned: undefined, tweak: undefined });
  if (!parsed.ok) return fail(400, "VALIDATION_ERROR", parsed.message);
  const day = ReviseSchema.safeParse(body?.day);
  if (!day.success) return fail(400, "VALIDATION_ERROR", `ערך לא תקין בשדה: ${day.error.issues[0]?.path.join(".") || "day"}`);
  if (new Set(day.data.stops.map((s) => s.key)).size !== day.data.stops.length) return fail(400, "VALIDATION_ERROR", "ערך לא תקין בשדה: stops");

  try {
    const input = { ...parsed.value, dayStart: day.data.startTime ? normalizeTime(day.data.startTime) : parsed.value.dayStart };
    const { rows } = await rawDb.query<{ id: number; name: string; slug: string }>(
      `SELECT id, name, slug FROM regions WHERE name = $1 OR slug = $1 LIMIT 1`, [input.region],
    );
    const region = rows[0];
    if (!region) return fail(400, "UNKNOWN_REGION", "האזור שנבחר לא נמצא");

    const rules = input.rules ?? { min: MIN_STOPS, max: MAX_STOPS, pinned: [], destination: null, originLabel: null };
    const all = await resolveConstraints({
      ...rules, pinned: day.data.stops.map((s) => ({ ...s, locationId: s.locationId ?? null, start: normalizeTime(s.start) })),
    });
    const ids = all.pinned.map((p) => p.place.id);
    if (new Set(ids).size !== ids.length) return fail(400, "DUPLICATE_STOP", "אותו מקום מופיע פעמיים במסלול. צריך להסיר אחת מהעצירות");
    input.constraints = { ...all, pinned: [] };

    // Fixed times that can't work together: the user decides, before any quota is used.
    const fixed = all.pinned.filter((_, i) => day.data.stops[i].pinned || day.data.stops[i].edits.includes("time"));
    const conflicts = findPinConflicts({ ...all, pinned: fixed, maxStops: Math.max(all.maxStops, fixed.length) }, { dayStart: input.dayStart, dayEnd: input.dayEnd, origin: input.start });
    if (conflicts.length) throw new PinConflictError(conflicts);

    const quota = await consumeActionQuota(user.id, "revise_route", user.is_admin ? ADMIN_HOURLY_LIMIT : HOURLY_LIMIT);
    if (!quota.allowed) {
      const wait = Math.max(1, Math.ceil((quota.resetAt.getTime() - Date.now()) / 1000));
      return NextResponse.json(errorResponse("הגעת למכסת העדכונים לשעה. אפשר להמשיך לערוך ידנית ולנסות שוב מאוחר יותר", "HOURLY_QUOTA"), { status: 429, headers: { "Retry-After": String(wait) } });
    }

    const nearFirstStop = { ...input, constraints: { ...all, pinned: all.pinned.slice(0, 1) } };
    const revise = (useModel: boolean) => reviseRoute(input, day.data, all.pinned, region, {
      useModel, places: () => regionPlaces(nearFirstStop, region), anyPlaces: () => regionPlaces(nearFirstStop, region, true),
    });
    const route = routePlanner() === "agents" ? await withFreeRun(user.id, "revise", revise) : await revise(false);
    return NextResponse.json(successResponse(route));
  } catch (err) {
    if (err instanceof PinConflictError) {
      return NextResponse.json({ data: null, error: { code: "PIN_CONFLICT", message: err.conflicts.map((c) => c.message).join(" "), conflicts: err.conflicts } }, { status: 422 });
    }
    if (err instanceof EditConflictError) return fail(422, "EDIT_CONFLICT", err.message);
    console.error("[POST /api/ai/revise-route]", err);
    return fail(500, "REVISE_ERROR", "עדכון המסלול נכשל. המסלול שלך לא השתנה, ואפשר לנסות שוב");
  }
}

export { OPTIONS } from "@/lib/api/cors";
