import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db/raw-client", () => ({ rawDb: { query: vi.fn() } }));
vi.mock("@/lib/routes/route-service", () => ({ createRoute: vi.fn() }));
vi.mock("@/lib/trip-bucket/bucket-db", () => ({ fetchBucketPois: vi.fn() }));
vi.mock("@/lib/trip-agents/bucket", () => ({
  runBucketPipeline: vi.fn(),
  toSmartPlan: vi.fn(() => ({
    route_title: "יום בצפון", route_description: "תיאור", why: "כי", stops: [
      { location_id: "11", poi_name: "א", arrival_time: "09:00", duration_minutes: 60, smart_insight: "טיפ", reason: "סיבה" },
      { location_id: "12", poi_name: "ב", arrival_time: "11:00", duration_minutes: 90, smart_insight: "", reason: "" },
    ],
  })),
}));

import { rawDb } from "@/lib/db/raw-client";
import { createRoute } from "@/lib/routes/route-service";
import { fetchBucketPois } from "@/lib/trip-bucket/bucket-db";
import { PlanError, type PlanRow } from "./http";
import type { Actor } from "./permissions";
import type { PlanPlace, PlanState } from "./plan-service";
import { buildRouteFromPlan, groupRequestText, MAX_PLACES, pickPlaces } from "./build-route";

const q = rawDb.query as unknown as ReturnType<typeof vi.fn>;
const mockCreate = createRoute as unknown as ReturnType<typeof vi.fn>;
const mockFetch = fetchBucketPois as unknown as ReturnType<typeof vi.fn>;

let nextId = 1;
const place = (over: Partial<PlanPlace>): PlanPlace => ({
  id: nextId++, location_id: 100 + nextId, name: `מקום ${nextId}`, main_image: null, category: null, region: null,
  latitude: null, longitude: null, note: null, status: "open", added_by: 1, likes: 0, liked_by: [], liked: false, ...over,
});

const planRow: PlanRow = {
  id: 7, owner_id: 10, title: "חנוכה בגליל", kind: "trip", description: "משהו עם מים", stage: "deciding",
  chosen_date: "2026-12-18", region_id: 3, group_type: "family", route_id: null, invite_version: 1, invite_enabled: true,
};
const owner: Actor = { memberId: 1, role: "owner", userId: 10, isGuest: false };
const guest: Actor = { memberId: 4, role: "member", userId: null, isGuest: true };

function stateWith(places: PlanPlace[]): PlanState {
  const { invite_version: _v, invite_enabled: _e, ...p } = planRow;
  void _v; void _e;
  return {
    plan: { ...p, region: "גליל" }, me: { member_id: 1, role: "owner", is_guest: false }, invite_token: null,
    members: [
      { id: 1, name: "עומרי", avatar_url: null, role: "owner", is_guest: false, rsvp: "yes", plus_count: 2 },
      { id: 4, name: "דנה", avatar_url: null, role: "member", is_guest: true, rsvp: "yes", plus_count: 0 },
    ],
    places, dates: [], items: [], going: 4, route: null,
  };
}

beforeEach(() => { vi.clearAllMocks(); nextId = 1; });

describe("pickPlaces", () => {
  it("uses the chosen places, most liked first, and ignores open ones when two or more are chosen", () => {
    const a = place({ status: "chosen", likes: 1 });
    const b = place({ status: "chosen", likes: 5 });
    const c = place({ status: "open", likes: 9 });
    const pick = pickPlaces([a, b, c]);
    expect(pick.ids).toEqual([b.location_id, a.location_id]);
    expect(pick.filledFromLikes).toBe(false);
  });

  it("fills in from the most liked open places when fewer than two are chosen", () => {
    const a = place({ status: "chosen", likes: 0 });
    const b = place({ status: "open", likes: 2 });
    const c = place({ status: "open", likes: 7 });
    const d = place({ status: "dropped", likes: 20 });
    const pick = pickPlaces([a, b, c, d]);
    expect(pick.ids).toEqual([a.location_id, c.location_id, b.location_id]);
    expect(pick.filledFromLikes).toBe(true);
  });

  it("keeps free-text ideas out of the stops and caps the day", () => {
    const idea = place({ location_id: null, name: "פיקניק", likes: 3 });
    const many = Array.from({ length: MAX_PLACES + 2 }, (_, i) => place({ status: "chosen", likes: i }));
    const pick = pickPlaces([idea, ...many]);
    expect(pick.ids).toHaveLength(MAX_PLACES);
    expect(pick.overflow).toHaveLength(2);
    expect(pick.ideas.map(p => p.name)).toEqual(["פיקניק"]);
    expect(pick.overflow.every(p => p.likes <= 1)).toBe(true); // least liked are the ones left out
  });
});

describe("groupRequestText", () => {
  it("tells the summary what the group wants: title, group, people, notes, likes, ideas", () => {
    const a = place({ status: "chosen", likes: 4, name: "עין אפק", note: "לילדים" });
    const idea = place({ location_id: null, name: "ארטיק בסוף" });
    const state = stateWith([a, idea]);
    const text = groupRequestText(state, state.members, pickPlaces([a, idea]), [a, idea]);
    expect(text).toContain('"חנוכה בגליל"');
    expect(text).toContain("משפחה");
    expect(text).toContain("4 משתתפים");
    expect(text).toContain("משהו עם מים");
    expect(text).toContain('עין אפק (4 לייקים, "לילדים")');
    expect(text).toContain("ארטיק בסוף");
    expect(text).toContain("מביאים איתם");
  });
});

describe("buildRouteFromPlan", () => {
  const pipeline = vi.fn();

  it("is for signed-in organizers only", async () => {
    const err = await buildRouteFromPlan(planRow, guest, stateWith([]), { useModel: true, pipeline }).catch(e => e);
    expect(err).toBeInstanceOf(PlanError);
    expect(err.code).toBe("FORBIDDEN");
  });

  it("needs two places from the app", async () => {
    const state = stateWith([place({ status: "chosen" }), place({ location_id: null })]);
    const err = await buildRouteFromPlan(planRow, owner, state, { useModel: true, pipeline }).catch(e => e);
    expect(err.code).toBe("VALIDATION_ERROR");
    expect(pipeline).not.toHaveBeenCalled();
  });

  it("feeds the agents in priority order with the plan's date and the group's request, then saves and links the route", async () => {
    const a = place({ status: "chosen", likes: 1, location_id: 11 });
    const b = place({ status: "chosen", likes: 6, location_id: 12 });
    mockFetch.mockResolvedValue([{ id: "11" }, { id: "12" }]); // DB order ≠ priority
    pipeline.mockResolvedValue({ plan: { stops: [{}, {}], startTime: "09:00", endTime: "15:30", totalDistanceKm: 42 }, warnings: ["אזהרה"] });
    mockCreate.mockResolvedValue({ id: 55 });
    q.mockResolvedValue({ rows: [] });

    const res = await buildRouteFromPlan(planRow, owner, stateWith([a, b]), { useModel: false, pipeline });

    expect(mockFetch).toHaveBeenCalledWith(["12", "11"]);
    const [pois, deps] = pipeline.mock.calls[0];
    expect(pois.map((p: { id: string }) => p.id)).toEqual(["12", "11"]);
    expect(deps).toMatchObject({ useModel: false, date: "2026-12-18" });
    expect(deps.query).toContain("חנוכה בגליל");

    expect(mockCreate.mock.calls[0][0]).toMatchObject({
      user_id: 10, name: "יום בצפון", region_id: 3, group_type: "משפחה", total_duration_hours: 6.5, total_distance_km: 42, why: "כי",
    });
    expect(mockCreate.mock.calls[0][0].stops.map((s: { location_id: number }) => s.location_id)).toEqual([11, 12]);

    const sqls = q.mock.calls.map(c => c[0] as string);
    expect(sqls[0]).toContain("INSERT INTO route_collaborators");
    expect(q.mock.calls[0][1]).toEqual([55, 7, 10]);
    expect(sqls[1]).toContain("UPDATE plans SET route_id");
    expect(res).toEqual({ route_id: 55, stops: 2, warnings: ["אזהרה"], ideas: [], filled_from_likes: false });
  });

  it("refuses to save an empty day", async () => {
    mockFetch.mockResolvedValue([{ id: "11" }, { id: "12" }]);
    pipeline.mockResolvedValue({ plan: { stops: [], startTime: "09:00", endTime: "09:00", totalDistanceKm: 0 }, warnings: [] });
    const state = stateWith([place({ status: "chosen", location_id: 11 }), place({ status: "chosen", location_id: 12 })]);
    const err = await buildRouteFromPlan(planRow, owner, state, { useModel: true, pipeline }).catch(e => e);
    expect(err.code).toBe("NO_STOPS");
    expect(mockCreate).not.toHaveBeenCalled();
  });
});
