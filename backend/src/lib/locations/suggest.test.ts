import { beforeEach, describe, expect, it, vi } from "vitest";

const query = vi.hoisted(() => vi.fn());
vi.mock("@/lib/db/raw-client", () => ({ rawDb: { query } }));

import { NextRequest } from "next/server";
import { GET } from "@/app/api/locations/suggest/route";
import { buildSuggestSql, normalizeName, suggestLocations } from "./suggest";

beforeEach(() => { query.mockReset().mockResolvedValue({ rows: [] }); });

describe("normalizeName", () => {
  it.each([
    ['עין הנצי"ב', "עין הנציב"], ["עין הנצי״ב", "עין הנציב"], ["מצפור בר-לב", "מצפור בר לב"], ["עין א־תחתא", "עין א תחתא"],
    ["  נַחַל  עוּג'ה ", "נחל עוגה"], ["Ein Gedi", "ein gedi"], ["%_.*", ""],
  ])("%s", (raw, clean) => expect(normalizeName(raw)).toBe(clean));
});

describe("buildSuggestSql", () => {
  it("asks for every word, at the start of a word", () => {
    const { params } = buildSuggestSql("מפל תנור", { region: "גליל עליון", limit: 8 })!;
    expect(params.slice(1)).toEqual(["מפל תנור", "(^| )ה?מפל תנור", ["(^| )ה?מפל", "(^| )ה?תנור"], "גליל עליון", 8]);
  });
  it("nothing for one letter, symbols only, or a sentence", () => {
    for (const q of ["", "ע", "%%%", "א".repeat(61)]) expect(buildSuggestSql(q, { limit: 8 })).toBeNull();
  });
  it("doesn't touch the DB when there is nothing to look for", async () => {
    expect(await suggestLocations("%", { limit: 8 })).toEqual([]);
    expect(query).not.toHaveBeenCalled();
  });
});

describe("GET /api/locations/suggest", () => {
  const get = (qs: string) => GET(new NextRequest(`http://x/api/locations/suggest?${qs}`));
  it("keeps the limit in range and lets the CDN hold the answer", async () => {
    const res = await get(`q=${encodeURIComponent("עין גדי")}&limit=500`);
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toContain("s-maxage=120");
    expect(query.mock.calls[0][1].at(-1)).toBe(10);
    await get(`q=${encodeURIComponent("עין גדי")}&limit=abc`);
    expect(query.mock.calls[1][1].at(-1)).toBe(8);
  });
  it("a DB failure is a 500, not an empty list", async () => {
    query.mockRejectedValue(new Error("down"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await get(`q=${encodeURIComponent("עין")}`)).status).toBe(500);
  });
});
