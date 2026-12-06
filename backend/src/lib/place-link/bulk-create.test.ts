import { describe, expect, it, vi, beforeEach } from "vitest";

const client = { query: vi.fn(), release: vi.fn() };
vi.mock("@/lib/db/raw-client", () => ({ rawDb: { query: vi.fn(), getClient: vi.fn(async () => client) } }));
vi.mock("@/lib/community-poi/community-poi-service", () => ({
  classifyRegion: vi.fn(async () => ({ region_id: 7, region_name: "כרמל" })),
}));
vi.mock("@/lib/locations/location-service", () => ({ forgetCachedLocations: vi.fn() }));

import { createPlaces, parseNewPlaces, MAX_BULK_PLACES, type NewPlace } from "./bulk-create";
import { forgetCachedLocations } from "@/lib/locations/location-service";

const valid = { name: "פארק הקישון", latitude: 32.804, longitude: 35.029, category: "טבע" };

describe("parseNewPlaces", () => {
  it("accepts a minimal place and fills the defaults", () => {
    expect(parseNewPlaces({ places: [valid] })).toEqual([{
      ...valid, difficulty: null, description: null, googlePlaceId: null, coordsVerified: true,
    }]);
  });

  it("names the first bad place", () => {
    expect(parseNewPlaces({ places: [valid, { ...valid, name: " " }] })).toMatch(/place 2: a name/);
    expect(parseNewPlaces({ places: [{ ...valid, latitude: 200 }] })).toMatch(/latitude/);
    expect(parseNewPlaces({ places: [{ ...valid, difficulty: "קשה מאוד" }] })).toMatch(/difficulty/);
    expect(parseNewPlaces({ places: [] })).toMatch(/non-empty/);
    expect(parseNewPlaces({ places: Array(MAX_BULK_PLACES + 1).fill(valid) })).toMatch(/at most/);
    expect(parseNewPlaces(null)).toMatch(/non-empty/);
  });

  it("drops a malformed Google id instead of storing it", () => {
    const [p] = parseNewPlaces({ places: [{ ...valid, googlePlaceId: "x'; drop" }] }) as NewPlace[];
    expect(p.googlePlaceId).toBeNull();
  });
});

describe("createPlaces", () => {
  beforeEach(() => vi.clearAllMocks());

  const place = (over: Partial<NewPlace> = {}): NewPlace => ({
    ...valid, difficulty: null, description: null, googlePlaceId: null, coordsVerified: true, ...over,
  });

  it("inserts in one transaction, skips a Google id already on a nearby place", async () => {
    client.query.mockImplementation(async (sql: string) => {
      if (sql.startsWith("SELECT id, name FROM locations")) return { rows: [{ id: 99, name: "הקישון" }] };
      if (sql.includes("INSERT INTO locations")) return { rows: [{ id: 500 }] };
      return { rows: [] };
    });

    const out = await createPlaces([place({ googlePlaceId: "ChIJexisting1" }), place({ name: "חדש" })], "omri");

    expect(out).toEqual({
      created: [{ index: 1, id: 500, name: "חדש" }],
      skipped: [{ index: 0, name: "פארק הקישון", existingId: 99, existingName: "הקישון" }],
    });
    const sqls = client.query.mock.calls.map(c => String(c[0]).trim().split(/\s+/)[0]);
    expect(sqls[0]).toBe("BEGIN");
    expect(sqls.at(-1)).toBe("COMMIT");
    const insert = client.query.mock.calls.find(c => String(c[0]).includes("INSERT INTO locations"))!;
    expect(insert[1]).toEqual(["חדש", "טבע", "", 32.804, 35.029, 35.029, 32.804, 7, null, null, true, "omri"]);
    expect(forgetCachedLocations).toHaveBeenCalled();
    expect(client.release).toHaveBeenCalled();
  });

  it("rolls back everything when one insert fails", async () => {
    client.query.mockImplementation(async (sql: string) => {
      if (sql.includes("INSERT INTO locations")) throw new Error("boom");
      return { rows: [] };
    });
    await expect(createPlaces([place()], null)).rejects.toThrow("boom");
    expect(client.query.mock.calls.map(c => c[0])).toContain("ROLLBACK");
    expect(client.release).toHaveBeenCalled();
    expect(forgetCachedLocations).not.toHaveBeenCalled();
  });
});
