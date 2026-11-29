import { describe, it, expect, beforeAll } from "vitest";
import { hashGuestToken, invitePlanId, inviteToken, isGuestTokenShape, newGuestToken, verifyInvite } from "./tokens";

beforeAll(() => { process.env.PLAN_INVITE_SECRET = "test-secret"; });

describe("invite tokens", () => {
  it("round-trips: the token names its plan and verifies for the current version", () => {
    const t = inviteToken(1234, 3);
    expect(invitePlanId(t)).toBe(1234);
    expect(verifyInvite(t, 1234, 3)).toBe(true);
  });

  it("a new version replaces the old link", () => {
    expect(verifyInvite(inviteToken(5, 1), 5, 2)).toBe(false);
  });

  it("can't be moved to another plan by editing the id part", () => {
    const [, mac] = inviteToken(5, 1).split(".");
    const forged = `${(6).toString(36)}.${mac}`;
    expect(invitePlanId(forged)).toBe(6);
    expect(verifyInvite(forged, 6, 1)).toBe(false);
  });

  it("depends on the server secret", () => {
    const t = inviteToken(5, 1);
    process.env.PLAN_INVITE_SECRET = "other";
    expect(verifyInvite(t, 5, 1)).toBe(false);
    process.env.PLAN_INVITE_SECRET = "test-secret";
  });

  it("rejects malformed tokens before any lookup", () => {
    for (const bad of [undefined, 42, "", "abc", "5.short", "5." + "a".repeat(23), "-1." + "a".repeat(22), "0." + "a".repeat(22)]) {
      expect(invitePlanId(bad)).toBeNull();
    }
  });
});

describe("guest tokens", () => {
  it("are 32 url-safe chars, unique, and hashed to 64 hex", () => {
    const a = newGuestToken();
    expect(isGuestTokenShape(a)).toBe(true);
    expect(newGuestToken()).not.toBe(a);
    expect(hashGuestToken(a)).toMatch(/^[0-9a-f]{64}$/);
    expect(isGuestTokenShape("x".repeat(31))).toBe(false);
    expect(isGuestTokenShape("x".repeat(31) + "!")).toBe(false);
  });
});
