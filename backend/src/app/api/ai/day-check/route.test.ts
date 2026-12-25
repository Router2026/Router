import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/db/raw-client", () => ({ rawDb: { query: vi.fn() } }));
vi.mock("@/lib/trip-agents/conditions-agent", async (orig) => ({
  ...(await orig<typeof import("@/lib/trip-agents/conditions-agent")>()),
  fetchOpenMeteo: vi.fn(async (ps: unknown[]) => ps.map(() => ({ tempMaxC: 21, tempMinC: 12, precipMm: 0, precipProb: 5, gustsKmh: 20, prevPrecipMm: 0, sunrise: "06:35", sunset: "16:42", weatherCode: 1 }))),
}));

import { POST } from "./route";
import { rawDb } from "@/lib/db/raw-client";

const query = (rawDb as unknown as { query: ReturnType<typeof vi.fn> }).query;
const call = (body: unknown) => POST(new NextRequest("http://localhost/api/ai/day-check", { method: "POST", body: JSON.stringify(body) }));
const date = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
const body = { region: "כרמל", groupType: "couple", date, startTime: "08:00", endTime: "17:00" };

beforeEach(() => { query.mockResolvedValue({ rows: [{ center_lat: "32.7", center_lng: "35.0" }] }); });

describe("POST /api/ai/day-check", () => {
  it("returns the area's weather without signing in", async () => {
    const res = await call(body);
    expect(res.status).toBe(200);
    expect((await res.json()).data).toMatchObject({ date, weather: { available: true, tempMaxC: 21 }, conflicts: [], pin_risks: [] });
  });

  it("returns clashes between pins, before anything is planned", async () => {
    const p = { name: "א", lat: 32.7, lng: 35.1, minutes: 60 };
    const res = await call({ ...body, pinned: [{ ...p, key: "a", start: "12:00" }, { ...p, key: "b", lat: 32.8, start: "12:30" }] });
    expect((await res.json()).data.conflicts).toMatchObject([{ code: "overlap" }]);
  });

  it("rejects an unknown region", async () => {
    query.mockResolvedValue({ rows: [] });
    expect((await call(body)).status).toBe(400);
  });
});
