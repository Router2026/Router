// HTTP plumbing for /api/plans/*: typed errors, the try/catch wrapper, and resolving who is
// calling (a signed-in member or a guest with their token).

import { NextResponse } from "next/server";
import { getUserFromRequest } from "@/lib/auth/tokens";
import { successResponse, errorResponse } from "@/lib/api/response";
import { rawDb } from "@/lib/db/raw-client";
import type { Actor, Role, Stage } from "./permissions";
import { GUEST_HEADER, hashGuestToken, isGuestTokenShape } from "./tokens";

export class PlanError extends Error {
  constructor(readonly code: string, readonly status: number, message: string) { super(message); }
}

export const fail = {
  auth: () => new PlanError("AUTH_ERROR", 401, "Unauthorized"),
  notFound: (what = "Plan") => new PlanError("NOT_FOUND", 404, `${what} not found`),
  forbidden: () => new PlanError("FORBIDDEN", 403, "Forbidden"),
  invalid: (message: string) => new PlanError("VALIDATION_ERROR", 400, message),
  conflict: (code: string, message: string) => new PlanError(code, 409, message),
  limit: (message: string) => new PlanError("LIMIT_REACHED", 429, message),
};

export function assert(cond: unknown, err: () => PlanError): asserts cond {
  if (!cond) throw err();
}

/** Runs a handler: its result becomes { data }, a PlanError becomes its status and code. */
export async function run(label: string, fn: () => Promise<unknown>, status = 200): Promise<NextResponse> {
  try {
    return NextResponse.json(successResponse(await fn()), { status });
  } catch (err) {
    if (err instanceof PlanError) return NextResponse.json(errorResponse(err.message, err.code), { status: err.status });
    console.error(`[${label}]`, err);
    return NextResponse.json(errorResponse("Something went wrong", "DB_ERROR"), { status: 500 });
  }
}

export const parseId = (raw: string | undefined): number | null => {
  if (!raw) return null;
  const n = Number.parseInt(raw, 10);
  return Number.isSafeInteger(n) && n > 0 && String(n) === raw ? n : null;
};

export async function readBody(req: Request): Promise<Record<string, unknown>> {
  const body = await req.json().catch(() => null);
  return body && typeof body === "object" && !Array.isArray(body) ? body as Record<string, unknown> : {};
}

export interface PlanRow {
  id: number; owner_id: number; title: string; kind: string; description: string | null;
  stage: Stage; chosen_date: string | null; region_id: number | null; group_type: string | null;
  route_id: number | null; invite_version: number; invite_enabled: boolean;
}

export const PLAN_COLUMNS = `p.id, p.owner_id, p.title, p.kind, p.description, p.stage, p.chosen_date::text AS chosen_date,
  p.region_id, p.group_type, p.route_id, p.invite_version, p.invite_enabled`;

/**
 * The plan and the caller's membership. A signed-in user is matched by user id; otherwise
 * the guest token header. Non-members get 404, the same as a missing plan.
 */
export async function authorizePlan(req: Request, rawId: string): Promise<{ plan: PlanRow; actor: Actor }> {
  const planId = parseId(rawId);
  if (!planId) throw fail.notFound();
  const user = await getUserFromRequest(req);
  const guestToken = req.headers.get(GUEST_HEADER);
  const guestHash = !user && isGuestTokenShape(guestToken) ? hashGuestToken(guestToken) : null;
  if (!user && !guestHash) throw fail.auth();

  const { rows } = await rawDb.query<PlanRow & { member_id: number | null; role: Role | null }>(
    `SELECT ${PLAN_COLUMNS}, m.id AS member_id, m.role
       FROM plans p
       LEFT JOIN plan_members m ON m.plan_id = p.id
            AND (${user ? "m.user_id = $2" : "m.guest_token_hash = $2"})
      WHERE p.id = $1`,
    [planId, user ? user.id : guestHash],
  );
  const row = rows[0];
  if (!row || row.member_id == null || !row.role) throw fail.notFound();
  const { member_id, role, ...plan } = row;
  return { plan, actor: { memberId: member_id, role, userId: user?.id ?? null, isGuest: !user } };
}
