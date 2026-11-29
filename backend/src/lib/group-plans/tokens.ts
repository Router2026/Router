// Invite links and guest tokens for group plans (migration 0017).
//
// Invite link token: "<plan id base36>.<22-char HMAC of (plan id, invite_version)>". Nothing about
// it is stored, so an organizer can always show the link again; bumping invite_version
// replaces it. A database leak alone hands out no working links (the secret isn't in the DB).
//
// Guest token: 24 random bytes, given once to a guest who joined with just a name and kept on
// their device. Only its SHA-256 is stored (plan_members.guest_token_hash).

import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

function secret(): string {
  const s = process.env.PLAN_INVITE_SECRET || process.env.JWT_SECRET;
  if (!s) throw new Error("PLAN_INVITE_SECRET or JWT_SECRET must be set");
  return s;
}

const mac = (planId: number, version: number) =>
  createHmac("sha256", secret()).update(`plan-invite:${planId}:${version}`).digest("base64url").slice(0, 22);

export function inviteToken(planId: number, version: number): string {
  return `${planId.toString(36)}.${mac(planId, version)}`;
}

const INVITE_SHAPE = /^([0-9a-z]{1,10})\.([A-Za-z0-9_-]{22})$/;

/** The plan id the token claims, if it has the right shape. Still needs verifyInvite. */
export function invitePlanId(token: unknown): number | null {
  if (typeof token !== "string") return null;
  const m = INVITE_SHAPE.exec(token);
  if (!m) return null;
  const id = Number.parseInt(m[1], 36);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

/** Whether the token is the current link of that plan (constant-time compare). */
export function verifyInvite(token: string, planId: number, version: number): boolean {
  const expected = Buffer.from(inviteToken(planId, version));
  const given = Buffer.from(token);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export const newGuestToken = () => randomBytes(24).toString("base64url");
export const isGuestTokenShape = (t: unknown): t is string => typeof t === "string" && /^[A-Za-z0-9_-]{32}$/.test(t);
export const hashGuestToken = (t: string) => createHash("sha256").update(t).digest("hex");

/** The header a guest sends their token in. */
export const GUEST_HEADER = "X-Plan-Guest";
