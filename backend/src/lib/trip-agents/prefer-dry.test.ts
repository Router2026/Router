import { describe, it, expect } from "vitest";
import type { Candidate } from "@/lib/ai-route/types";
import { fallbackRouteConditions, preferDryOnRain, type WeatherCheck } from "./fallback-weather";

const place = (id: number, category: string): Candidate => ({
  key: `l${id}`, locationId: id, name: `מקום ${id}`, category, description: "", lat: 32, lng: 35,
  durationMinutes: 60, difficulty: null, hasWater: category === "מעיין", hasShade: false, accessible: false,
  rating: null, mainImage: null, distanceFromStartM: null,
});
const rain = [{ code: "rain" as const, severity: "warning" as const, detail: "rain 6mm" }];

function check(kept: Candidate[], rainyIds: number[]): WeatherCheck {
  return { kept, date: "2026-12-07", forecastAvailable: true, rejected: [], notes: new Map(kept.map((c) => [c.locationId, rainyIds.includes(c.locationId) ? rain : []])) };
}

describe("preferDryOnRain", () => {
  const kept = [place(1, "מעיין"), place(2, "נחל"), place(3, "היסטוריה"), place(4, "מצפה"), place(5, "כפר")];

  it("drops rainy water places when enough others remain, and says so", () => {
    const out = preferDryOnRain(check(kept, [1, 2, 3, 4, 5]), 3);
    expect(out.kept.map((c) => c.locationId)).toEqual([3, 4, 5]);
    expect(out.rainAvoided).toEqual(["מקום 1", "מקום 2"]);
    expect(fallbackRouteConditions(out, []).warnings[0]).toContain("צפוי גשם");
  });

  it("keeps them when too few other places remain", () => {
    const out = preferDryOnRain(check(kept, [1, 2]), 4);
    expect(out.kept).toHaveLength(5);
    expect(out.rainAvoided).toBeUndefined();
  });

  it("does nothing without rain", () => {
    expect(preferDryOnRain(check(kept, []), 3).kept).toHaveLength(5);
  });
});
