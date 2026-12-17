// The key in a shared trip link: /TripDetail?id=5&s=<key> (migration 0032).
//
// Route ids are sequential, so "shared = anyone may read it by id" let anyone read every
// shared trip by counting. The key is an HMAC of (route id, share_version): nothing about it
// is stored, so the owner and members can always show the link again, and "stop sharing"
// bumps share_version, which kills every link sent so far. Same scheme as group plan invites
// (lib/group-plans/tokens.ts).

import { createHmac, timingSafeEqual } from "node:crypto";

function secret(): string {
  const s = process.env.ROUTE_SHARE_SECRET || process.env.JWT_SECRET;
  if (!s) throw new Error("ROUTE_SHARE_SECRET or JWT_SECRET must be set");
  return s;
}

export function shareKey(routeId: number, version: number): string {
  return createHmac("sha256", secret()).update(`route-share:${routeId}:${version}`).digest("base64url").slice(0, 22);
}

const KEY_SHAPE = /^[A-Za-z0-9_-]{22}$/;

/** Whether `key` opens this route at its current share_version (constant-time compare). */
export function verifyShareKey(key: unknown, routeId: number, version: number): boolean {
  if (typeof key !== "string" || !KEY_SHAPE.test(key)) return false;
  const expected = Buffer.from(shareKey(routeId, version));
  const given = Buffer.from(key);
  return expected.length === given.length && timingSafeEqual(expected, given);
}
