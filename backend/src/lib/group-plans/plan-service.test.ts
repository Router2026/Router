import { describe, it, expect, vi, beforeEach, beforeAll } from "vitest";

vi.mock("@/lib/db/raw-client", () => ({ rawDb: { query: vi.fn(), getClient: vi.fn() } }));
vi.mock("@/lib/auth/tokens", () => ({ getUserFromRequest: vi.fn() }));

import { rawDb } from "@/lib/db/raw-client";
import { getUserFromRequest } from "@/lib/auth/tokens";
import { authorizePlan, PlanError, type PlanRow } from "./http";
import type { Actor } from "./permissions";
import {
  addPlace, changeItem, cleanText, getPlanState, joinAsGuest, parseDay, updatePlan,
} from "./plan-service";
import { hashGuestToken, inviteToken } from "./tokens";

const q = rawDb.query as unknown as ReturnType<typeof vi.fn>;
const mockUser = getUserFromRequest as unknown as ReturnType<typeof vi.fn>;

const plan: PlanRow = {
  id: 7, owner_id: 10, title: "צפון", kind: "trip", description: null, stage: "collecting",
  chosen_date: null, region_id: null, group_type: null, route_id: null, invite_version: 2, invite_enabled: true,
};
const owner: Actor = { memberId: 1, role: "owner", userId: 10, isGuest: false };
const guest: Actor = { memberId: 4, role: "member", userId: null, isGuest: true };

const rows = (r: unknown[] = []) => ({ rows: r });
/** Asserts the promise rejects with a PlanError of that code. */
async function rejectsWith(p: Promise<unknown>, code: string) {
  const err = await p.catch(e => e);
  expect(err).toBeInstanceOf(PlanError);
  expect((err as PlanError).code).toBe(code);
}

beforeAll(() => { process.env.PLAN_INVITE_SECRET = "test-secret"; });
beforeEach(() => { vi.resetAllMocks(); });

describe("input cleaning", () => {
  it("cleanText strips control chars, collapses spaces and caps length", () => {
    expect(cleanText("  a\u0000\n  b ", 10)).toBe("a b");
    expect(cleanText("x".repeat(50), 5)).toBe("xxxxx");
    expect(cleanText("   ", 5)).toBeNull();
    expect(cleanText(5, 5)).toBeNull();
  });

  it("parseDay accepts real calendar days only", () => {
    expect(parseDay("2026-12-05")).toBe("2026-12-05");
    expect(parseDay("2026-02-30")).toBeNull();
    expect(parseDay("5/12/2026")).toBeNull();
  });
});

describe("authorizePlan", () => {
  const req = (headers: Record<string, string> = {}) => new Request("http://x/api/plans/7", { headers });

  it("401 with neither a sign-in nor a guest token", async () => {
    mockUser.mockResolvedValue(null);
    await rejectsWith(authorizePlan(req(), "7"), "AUTH_ERROR");
    expect(q).not.toHaveBeenCalled();
  });

  it("404 for a non-member, the same as a missing plan", async () => {
    mockUser.mockResolvedValue({ id: 99 });
    q.mockResolvedValueOnce(rows([{ ...plan, member_id: null, role: null }]));
    await rejectsWith(authorizePlan(req(), "7"), "NOT_FOUND");
    q.mockResolvedValueOnce(rows());
    await rejectsWith(authorizePlan(req(), "7"), "NOT_FOUND");
    await rejectsWith(authorizePlan(req(), "7abc"), "NOT_FOUND");
  });

  it("matches a signed-in user by user id", async () => {
    mockUser.mockResolvedValue({ id: 10 });
    q.mockResolvedValueOnce(rows([{ ...plan, member_id: 1, role: "owner" }]));
    const { actor } = await authorizePlan(req(), "7");
    expect(actor).toEqual(owner);
    expect(q.mock.calls[0][0]).toContain("m.user_id = $2");
    expect(q.mock.calls[0][1]).toEqual([7, 10]);
  });

  it("matches a guest by the hash of their token, never the token itself", async () => {
    mockUser.mockResolvedValue(null);
    const token = "g".repeat(32);
    q.mockResolvedValueOnce(rows([{ ...plan, member_id: 4, role: "member" }]));
    const { actor } = await authorizePlan(req({ "X-Plan-Guest": token }), "7");
    expect(actor).toEqual(guest);
    expect(q.mock.calls[0][0]).toContain("m.guest_token_hash = $2");
    expect(q.mock.calls[0][1]).toEqual([7, hashGuestToken(token)]);
  });
});

describe("joinAsGuest", () => {
  const token = () => inviteToken(7, 2);

  it("rejects a replaced or disabled link", async () => {
    q.mockResolvedValueOnce(rows([{ ...plan, invite_version: 3 }]));
    await rejectsWith(joinAsGuest(token(), "דנה"), "NOT_FOUND");
    q.mockResolvedValueOnce(rows([{ ...plan, invite_enabled: false }]));
    await rejectsWith(joinAsGuest(token(), "דנה"), "NOT_FOUND");
  });

  it("needs a 2–40 character name", async () => {
    q.mockResolvedValueOnce(rows([plan]));
    await rejectsWith(joinAsGuest(token(), " a "), "VALIDATION_ERROR");
  });

  it("stops when the plan is full or too many guests joined this hour", async () => {
    q.mockResolvedValueOnce(rows([plan])).mockResolvedValueOnce(rows([{ n: 50 }]));
    await rejectsWith(joinAsGuest(token(), "דנה"), "LIMIT_REACHED");
    q.mockResolvedValueOnce(rows([plan])).mockResolvedValueOnce(rows([{ n: 3 }])).mockResolvedValueOnce(rows([{ n: 20 }]));
    await rejectsWith(joinAsGuest(token(), "דנה"), "LIMIT_REACHED");
  });

  it("stores only the hash and hands the token back once", async () => {
    q.mockResolvedValueOnce(rows([plan]))
      .mockResolvedValueOnce(rows([{ n: 3 }]))
      .mockResolvedValueOnce(rows([{ n: 0 }]))
      .mockResolvedValueOnce(rows([{ id: 12 }]))
      .mockResolvedValueOnce(rows());
    const res = await joinAsGuest(token(), "  דנה  ");
    expect(res.plan_id).toBe(7);
    expect(res.member_id).toBe(12);
    const insert = q.mock.calls[3];
    expect(insert[0]).toContain("INSERT INTO plan_members");
    expect(insert[1]).toEqual([7, "דנה", hashGuestToken(res.guest_token)]);
    expect(insert[1]).not.toContain(res.guest_token);
  });
});

describe("addPlace", () => {
  it("is closed to members once the organizers are deciding", async () => {
    await rejectsWith(addPlace({ ...plan, stage: "deciding" }, guest, { custom_name: "x" }), "FORBIDDEN");
    expect(q).not.toHaveBeenCalled();
  });

  it("needs a place id or a name", async () => {
    await rejectsWith(addPlace(plan, guest, { note: "x" }), "VALIDATION_ERROR");
  });

  it("caps each member's additions", async () => {
    q.mockResolvedValueOnce(rows([{ total: 20, mine: 15 }]));
    await rejectsWith(addPlace(plan, guest, { custom_name: "פיקניק" }), "LIMIT_REACHED");
  });

  it("refuses a place already on the list", async () => {
    q.mockResolvedValueOnce(rows([{ total: 1, mine: 0 }])).mockResolvedValueOnce(rows([{ 1: 1 }])).mockResolvedValueOnce(rows());
    await rejectsWith(addPlace(plan, guest, { location_id: 55 }), "ALREADY_ADDED");
  });

  it("adds and likes it for whoever added it", async () => {
    q.mockResolvedValueOnce(rows([{ total: 1, mine: 0 }]))
      .mockResolvedValueOnce(rows([{ id: 3 }]))
      .mockResolvedValue(rows());
    expect(await addPlace(plan, guest, { custom_name: "  חוף  ", note: "שקיעה" })).toEqual({ id: 3 });
    expect(q.mock.calls[1][1]).toEqual([7, null, "חוף", "שקיעה", 4]);
    expect(q.mock.calls[2][0]).toContain("plan_place_likes");
    expect(q.mock.calls[2][1]).toEqual([3, 4]);
  });
});

describe("changeItem", () => {
  it("two people claiming at once: the second gets ALREADY_CLAIMED", async () => {
    q.mockResolvedValueOnce(rows([{ assignee_id: null, created_by: 1 }])).mockResolvedValueOnce(rows());
    await rejectsWith(changeItem(plan, guest, 9, "claim"), "ALREADY_CLAIMED");
    expect(q.mock.calls[1][0]).toContain("assignee_id IS NULL");
  });

  it("rejects unknown changes", async () => {
    await rejectsWith(changeItem(plan, guest, 9, "steal"), "VALIDATION_ERROR");
  });
});

describe("updatePlan", () => {
  it("is organizers only", async () => {
    await rejectsWith(updatePlan(plan, guest, { title: "x" }), "FORBIDDEN");
  });

  it("writes only known, validated fields", async () => {
    q.mockResolvedValue(rows());
    await updatePlan(plan, owner, { stage: "deciding", chosen_date: "2026-12-05", owner_id: 1, "title = 'x'; --": 1 });
    const [sql, params] = q.mock.calls[0];
    expect(sql).toBe("UPDATE plans SET stage = $2, chosen_date = $3, updated_at = now() WHERE id = $1");
    expect(params).toEqual([7, "deciding", "2026-12-05"]);
  });

  it("rejects a bad stage", async () => {
    await rejectsWith(updatePlan(plan, owner, { stage: "done" }), "VALIDATION_ERROR");
  });
});

describe("getPlanState", () => {
  function mockState() {
    q.mockResolvedValueOnce(rows([
      { id: 1, name: "עומרי", avatar_url: null, role: "owner", is_guest: false, rsvp: "yes", plus_count: 2 },
      { id: 4, name: "דנה", avatar_url: null, role: "member", is_guest: true, rsvp: "maybe", plus_count: 0 },
    ]))
      .mockResolvedValueOnce(rows([
        { id: 1, status: "dropped", liked_by: [1, 4] },
        { id: 2, status: "open", liked_by: [1] },
        { id: 3, status: "open", liked_by: [1, 4] },
        { id: 4, status: "chosen", liked_by: [] },
      ]))
      .mockResolvedValueOnce(rows([{ id: 5, day: "2026-12-05", yes: [4], maybe: [] }]))
      .mockResolvedValueOnce(rows());
  }

  it("orders places chosen → most liked → dropped, and marks my likes and answers", async () => {
    mockState();
    const s = await getPlanState(plan, guest);
    expect(s.places.map(p => p.id)).toEqual([4, 3, 2, 1]);
    expect(s.places.find(p => p.id === 3)).toMatchObject({ likes: 2, liked: true });
    expect(s.places.find(p => p.id === 2)).toMatchObject({ likes: 1, liked: false });
    expect(s.dates[0].my_answer).toBe("yes");
    expect(s.going).toBe(3); // owner + 2 they bring; "maybe" doesn't count
  });

  it("shows the invite link to organizers only", async () => {
    mockState();
    expect((await getPlanState(plan, guest)).invite_token).toBeNull();
    mockState();
    expect((await getPlanState(plan, owner)).invite_token).toBe(inviteToken(7, 2));
    mockState();
    expect((await getPlanState({ ...plan, invite_enabled: false }, owner)).invite_token).toBeNull();
  });

  it("never sends the invite version or flag", async () => {
    mockState();
    const s = await getPlanState(plan, owner);
    expect(s.plan).not.toHaveProperty("invite_version");
    expect(s.plan).not.toHaveProperty("invite_enabled");
  });
});
