import { describe, it, expect, vi } from "vitest";

// pipeline.ts pulls in the search agent, which opens the DB on import.
vi.mock("@/lib/db/raw-client", () => ({ rawDb: { query: vi.fn() } }));
vi.mock("@/lib/db", () => ({ db: {} }));
import { collectAlternatives } from "./pipeline";
import { toClientAlternatives } from "./client";
import type { AssessedPlace } from "./conditions-agent";
import type { DayPlan } from "./planner-agent";
import type { PoiCandidate } from "./types";

const place = (id: number, extra: Partial<PoiCandidate> = {}): PoiCandidate => ({
  id, name: `p${id}`, category: "מעיין", regionName: "גליל עליון", lat: 33, lng: 35.5, durationMinutes: 60, difficulty: "קל",
  hasWater: true, hasShade: false, accessible: false, rating: 4, description: "", mainImage: null, sources: ["postgis"], ...extra,
});
const assessed = (p: PoiCandidate, codes: string[] = []): AssessedPlace =>
  ({ place: p, weather: null, notes: codes.map((code) => ({ code, severity: "warning", detail: "" })), rejected: false } as unknown as AssessedPlace);

const plan = {
  stops: [{ place: place(1) }, { place: place(2) }],
  dropped: [{ place: place(5), reason: "day_full" }],
} as unknown as DayPlan;

describe("collectAlternatives", () => {
  it("lists spares first, then what didn't fit, then what the weather ruled out; never a planned stop or a repeat", () => {
    const alts = collectAlternatives(plan, {
      approved: [assessed(place(1)), assessed(place(3), ["heat", "no_forecast"])],
      approvedSpares: [assessed(place(4)), assessed(place(3))],
      rejected: [assessed(place(6), ["flash_flood_risk"])],
    });
    expect(alts.map((a) => [a.place.id, a.kind, a.codes])).toEqual([
      [3, "spare", ["heat"]],
      [4, "spare", []],
      [5, "dropped", ["day_full"]],
      [6, "rejected", ["flash_flood_risk"]],
    ]);
  });

  it("is capped", () => {
    const many = Array.from({ length: 30 }, (_, i) => assessed(place(100 + i)));
    expect(collectAlternatives(plan, { approved: many, approvedSpares: [], rejected: [] })).toHaveLength(12);
  });
});

describe("toClientAlternatives", () => {
  it("sends what the page needs, with a visit length", () => {
    const [a] = toClientAlternatives([{ place: place(3, { durationMinutes: null, category: "תצפית" }), kind: "spare", codes: [] }]);
    expect(a).toMatchObject({ id: 3, name: "p3", region: "גליל עליון", kind: "spare", hasWater: true });
    expect(a.visitMinutes).toBeGreaterThan(0);
  });
});
