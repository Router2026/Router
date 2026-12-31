import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/auth/tokens", () => ({ getUserFromRequest: vi.fn() }));
vi.mock("@/lib/db/raw-client", () => ({ rawDb: { query: vi.fn() } }));
vi.mock("@/lib/api/user-action-limit", () => ({ consumeActionQuota: vi.fn() }));
vi.mock("@/lib/ai-credits/plans", () => ({ withFreeRun: vi.fn(async (_u: number, _k: string, fn: (m: boolean) => unknown) => fn(true)) }));
vi.mock("@/lib/trip-agents/revise", async (orig) => ({ ...(await orig<typeof import("@/lib/trip-agents/revise")>()), reviseRoute: vi.fn() }));

import { POST } from "./route";
import { getUserFromRequest } from "@/lib/auth/tokens";
import { rawDb } from "@/lib/db/raw-client";
import { consumeActionQuota } from "@/lib/api/user-action-limit";
import { EditConflictError } from "@/lib/trip-agents/day-scheduler";
import { reviseRoute } from "@/lib/trip-agents/revise";

type Mock = ReturnType<typeof vi.fn>;
const call = (b: unknown) => POST(new NextRequest("http://localhost/api/ai/revise-route", { method: "POST", body: JSON.stringify(b) }));
const stop = (over = {}) => ({ key: "a", name: "א", lat: 32.72, lng: 35.13, start: "12:00", minutes: 60, ...over });
const request = { region: "כרמל", groupType: "couple", startTime: "08:00", endTime: "17:00", stopsRange: { min: 2, max: 4 } };

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  (getUserFromRequest as Mock).mockResolvedValue({ id: 5 });
  ((rawDb as unknown as { query: Mock }).query).mockResolvedValue({ rows: [{ id: 1, name: "כרמל", slug: "carmel_emek" }] });
  (consumeActionQuota as Mock).mockResolvedValue({ allowed: true, remaining: 1, resetAt: new Date() });
  (reviseRoute as Mock).mockResolvedValue({ stops: [], revision: { changes: [], note: "", usedModel: true } });
});

describe("POST /api/ai/revise-route", () => {
  it("needs a signed-in user and a valid day", async () => {
    expect((await call({ request, day: { stops: [] } })).status).toBe(400);
    expect((await call(null)).status).toBe(400);
    (getUserFromRequest as Mock).mockResolvedValue(null);
    expect((await call({ request, day: { stops: [stop()] } })).status).toBe(401);
    expect(consumeActionQuota).not.toHaveBeenCalled();
  });

  it("passes the current day on, with what is pinned and edited", async () => {
    const res = await call({ request, day: { stops: [stop({ pinned: true }), stop({ key: "b", lat: 32.73, start: "14:00", edits: ["duration"] })] } });
    expect(res.status).toBe(200);
    const [, day, placed] = (reviseRoute as Mock).mock.calls[0];
    expect(day.stops.map((s: { pinned: boolean; edits: string[] }) => [s.pinned, s.edits])).toEqual([[true, []], [false, ["duration"]]]);
    expect(placed).toHaveLength(2);
  });

  it("returns clashing fixed times before using the quota", async () => {
    const res = await call({ request, day: { stops: [stop({ pinned: true }), stop({ key: "b", lat: 32.73, start: "12:30", edits: ["time"] })] } });
    expect(res.status).toBe(422);
    expect((await res.json()).error).toMatchObject({ code: "PIN_CONFLICT", conflicts: [{ code: "overlap" }] });
    expect(consumeActionQuota).not.toHaveBeenCalled();
  });

  it("explains edits that don't fit, and the hourly limit", async () => {
    (reviseRoute as Mock).mockRejectedValue(new EditConflictError("לא נכנס"));
    const res = await call({ request, day: { stops: [stop()] } });
    expect([res.status, (await res.json()).error.code]).toEqual([422, "EDIT_CONFLICT"]);
    (consumeActionQuota as Mock).mockResolvedValue({ allowed: false, remaining: 0, resetAt: new Date(Date.now() + 60_000) });
    expect((await call({ request, day: { stops: [stop()] } })).status).toBe(429);
  });
});
