import { describe, it, expect, vi } from "vitest";

// generate.ts imports the default DB-backed candidate fetcher; tests inject their own.
vi.mock("@/lib/db/raw-client", () => ({ rawDb: { query: vi.fn() } }));

import { planRoute, NoCandidatesError, type PlanRouteDeps } from "./generate";
import type { RoutePreferences } from "./plan-input";
import { makeCandidate } from "./test-fixtures";
import type { Candidate } from "./types";

const prefs: RoutePreferences = {
  regionName: "גולן", groupType: "couple", styles: ["water"], dayStart: "09:00", dayEnd: "16:00",
};

// 6 places in a small northern cluster, 60 min each -> round(420/85) = 5 fit, but 7 hours hold 4 without rushing
const candidates: Candidate[] = Array.from({ length: 6 }, (_, i) =>
  makeCandidate({ key: `L${i + 1}`, locationId: 100 + i, name: `מקום ${i + 1}`, lat: 33 + i * 0.01, lng: 35.6, durationMinutes: 60 }),
);

function deps(extra: Partial<PlanRouteDeps> = {}): PlanRouteDeps & { fetchCandidates: ReturnType<typeof vi.fn> } {
  return { fetchCandidates: vi.fn().mockResolvedValue({ candidates, usedFallback: false }), ...extra } as never;
}

const input = { regionId: 3, prefs, seed: "s" };

describe("planRoute", () => {
  it("picks nearby DB places and schedules them from the start of the day", async () => {
    const route = await planRoute(input, deps());
    expect(route.source).toBe("fallback");
    expect(route.title).toBe("יום טבע בגולן");
    expect(route.stops.length).toBeGreaterThanOrEqual(2);
    expect(route.stops.every((s) => candidates.some((c) => c.locationId === s.candidate.locationId))).toBe(true);
    expect(route.stops[0].arrivalTime).toBe("09:00");
    expect(route.diagnostics).toMatchObject({ candidateCount: 6, targetStops: 4, usedCategoryFallback: false });
  });

  it("passes resolved Hebrew categories and the seed to the candidate query", async () => {
    const d = deps();
    await planRoute(input, d);
    expect(d.fetchCandidates).toHaveBeenCalledWith(expect.objectContaining({
      regionId: 3, categories: ["מעיין", "נחל", "מים"], seed: "s", start: null,
    }));
  });

  it("throws NoCandidatesError when the region has no places", async () => {
    const d = deps({ fetchCandidates: vi.fn().mockResolvedValue({ candidates: [], usedFallback: false }) });
    await expect(planRoute(input, d)).rejects.toBeInstanceOf(NoCandidatesError);
  });

  it("reserves the drive home when a start point is given", async () => {
    const far = { lat: 32.08, lng: 34.78 }; // Tel Aviv, ~130km from the cluster
    const route = await planRoute({ ...input, prefs: { ...prefs, start: far } }, deps());
    expect(route.stops[0].driveMinutesFromPrev).toBeGreaterThan(100);
    expect(route.diagnostics.droppedForTime).toBeGreaterThan(0);
  });

  it("propagates candidate query errors instead of hiding them", async () => {
    const d = deps({ fetchCandidates: vi.fn().mockRejectedValue(new TypeError("bug")) });
    await expect(planRoute(input, d)).rejects.toThrow("bug");
  });
});
