import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/auth/tokens", () => ({ getUserFromRequest: vi.fn() }));
vi.mock("@/lib/db/raw-client", () => ({ rawDb: { query: vi.fn() } }));
vi.mock("@/lib/ai-credits/plans", () => ({ startPlan: vi.fn() }));
vi.mock("@/lib/plan-jobs/store", async (real) => ({ ...(await real<typeof import("@/lib/plan-jobs/store")>()), runningJobId: vi.fn(async () => null) }));
vi.mock("@/lib/ai-credits/devices", () => ({ rememberDevice: vi.fn() }));
vi.mock("@/lib/auth/rate-limit", () => ({ checkRateLimit: vi.fn(async () => true) }));
// The planner switch: the backup planner by default in these tests; the agent tests below opt in.
vi.mock("@/lib/trip-agents/wizard-planner", () => ({
  routePlanner: vi.fn(() => "basic"),
  planWithAgents: vi.fn(),
  AgentsTimeoutError: class AgentsTimeoutError extends Error {},
}));
vi.mock("@/lib/ai-route/generate", async (orig) => ({
  ...(await orig<typeof import("@/lib/ai-route/generate")>()),
  planRoute: vi.fn(),
}));
vi.mock("@/lib/ai-route/candidates", () => ({ fetchCandidatesWithFallback: vi.fn() }));
vi.mock("@/lib/trip-agents/fallback-weather", async (orig) => ({
  ...(await orig<typeof import("@/lib/trip-agents/fallback-weather")>()),
  checkCandidatesWeather: vi.fn(),
}));

import { POST } from "./route";
import { getUserFromRequest } from "@/lib/auth/tokens";
import { rawDb } from "@/lib/db/raw-client";
import { startPlan } from "@/lib/ai-credits/plans";
import { checkRateLimit } from "@/lib/auth/rate-limit";
import { planRoute, NoCandidatesError, type PlannedRoute } from "@/lib/ai-route/generate";
import { makeCandidate } from "@/lib/ai-route/test-fixtures";
import { AgentsTimeoutError, planWithAgents, routePlanner } from "@/lib/trip-agents/wizard-planner";
import { fetchCandidatesWithFallback } from "@/lib/ai-route/candidates";
import { checkCandidatesWeather } from "@/lib/trip-agents/fallback-weather";

const mockUser = getUserFromRequest as ReturnType<typeof vi.fn>;
const mockQuery = (rawDb as unknown as { query: ReturnType<typeof vi.fn> }).query;
const mockStart = startPlan as ReturnType<typeof vi.fn>;
const finish = vi.fn();
const refused = (status: number, code: string) => ({ refused: { status, code, message: "הודעה", allowance: { free_left: 0 } } });
const mockPlan = planRoute as ReturnType<typeof vi.fn>;

function request(body: unknown) {
  return new NextRequest("http://localhost/api/ai/generate-route", {
    method: "POST",
    body: typeof body === "string" ? body : JSON.stringify(body),
    headers: { "Content-Type": "application/json", Authorization: "Bearer t" },
  });
}

const validBody = { region: "גולן", groupType: "family", styles: ["water"] };

const planned: PlannedRoute = {
  title: "יום מים", source: "ai",
  stops: [{
    candidate: makeCandidate({ key: "L1", locationId: 77, name: "בניאס" }),
    reasoning: "מתאים", visitMinutes: 60, orderIndex: 0,
    arrivalTime: "09:00", departureTime: "10:00", driveMinutesFromPrev: 0, distanceFromPrevKm: 0,
  }],
  totalDriveMinutes: 0, totalDistanceKm: 0, endTime: "10:00",
  diagnostics: {
    candidateCount: 1, usedCategoryFallback: false, targetStops: 1, droppedForTime: 0,
  },
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  mockUser.mockResolvedValue({ id: 5, email: "a@b.c", is_admin: false });
  mockQuery.mockResolvedValue({ rows: [{ id: 3, name: "גולן", slug: "golan_hermon" }] });
  (routePlanner as ReturnType<typeof vi.fn>).mockReturnValue("basic");
  mockStart.mockResolvedValue({ run: { id: "run-1", track: (fn: () => unknown) => fn(), finish } });
  mockPlan.mockResolvedValue(planned);
  (checkRateLimit as ReturnType<typeof vi.fn>).mockResolvedValue(true);
});

describe("POST /api/ai/generate-route", () => {
  it("allows any signed-in (non-admin) user and returns stops with location_id", async () => {
    const res = await POST(request(validBody));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.stops[0]).toMatchObject({ location_id: 77, poi_name: "בניאס", smart_insight: "מתאים" });
    expect(json.data.source).toBe("ai");
    // The planner without AI (ROUTE_PLANNER=basic) costs nothing and isn't an AI plan.
    expect(mockStart).not.toHaveBeenCalled();
    expect(json.data.ai_run_id).toBeUndefined();
    expect(mockPlan.mock.calls[0][0]).toMatchObject({ regionId: 3, prefs: { groupType: "family", styles: ["water"] } });
  });

  it("returns 401 for anonymous users without touching the DB", async () => {
    mockUser.mockResolvedValue(null);
    const res = await POST(request(validBody));
    expect(res.status).toBe(401);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it("returns 400 for invalid JSON or fields, without consuming quota", async () => {
    expect((await POST(request("{not json"))).status).toBe(400);
    const res = await POST(request({ ...validBody, groupType: "aliens" }));
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("VALIDATION_ERROR");
    expect(mockStart).not.toHaveBeenCalled();
  });

  it("returns 400 for an unknown region, without consuming quota", async () => {
    mockQuery.mockResolvedValue({ rows: [] });
    const res = await POST(request(validBody));
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("UNKNOWN_REGION");
    expect(mockStart).not.toHaveBeenCalled();
  });

  it("says what is left when the month's plans are used up, without planning anything", async () => {
    (routePlanner as ReturnType<typeof vi.fn>).mockReturnValue("agents");
    mockStart.mockResolvedValue(refused(429, "AI_QUOTA"));
    const res = await POST(request(validBody));
    expect(res.status).toBe(429);
    expect((await res.json()).error).toEqual({ code: "AI_QUOTA", message: "הודעה", allowance: { free_left: 0 } });
    expect(planWithAgents).not.toHaveBeenCalled();
    expect(mockPlan).not.toHaveBeenCalled();
  });

  it("limits how often one user can ask", async () => {
    (checkRateLimit as ReturnType<typeof vi.fn>).mockResolvedValue(false);
    const res = await POST(request(validBody));
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("60");
  });

  it("returns 404 when the region has no locations", async () => {
    mockPlan.mockRejectedValue(new NoCandidatesError());
    const res = await POST(request(validBody));
    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe("NO_LOCATIONS");
  });

  it("hides internal error details from the client", async () => {
    mockPlan.mockRejectedValue(new Error("password=hunter2 connection refused"));
    const res = await POST(request(validBody));
    expect(res.status).toBe(500);
    const text = JSON.stringify(await res.json());
    expect(text).not.toContain("hunter2");
    expect(text).toContain("GENERATION_ERROR");
  });

  describe("trip agents (default planner)", () => {
    const agentRoute = {
      name: "יום מים בגולן", description: "תכננתי לך יום ש…", region: "גולן", region_id: 3, group_type: "family",
      style: "מים", source: "ai", start_time: "09:00", end_time: "14:00", total_duration_hours: 5, total_distance_km: 20,
      total_drive_minutes: 30, stops: [{ location_id: 9, poi_name: "יהודיה", category: "שמורת טבע", latitude: 32.9, longitude: 35.7,
        main_image: null, order_index: 0, arrival_time: "09:00", departure_time: "11:00", duration_minutes: 120,
        drive_minutes_from_prev: 0, distance_from_prev_km: 0, smart_insight: "הביאו נעלי מים" }],
    };

    it("uses the agents and skips the backup planner when they return a route", async () => {
      (routePlanner as ReturnType<typeof vi.fn>).mockReturnValue("agents");
      (planWithAgents as ReturnType<typeof vi.fn>).mockResolvedValue(agentRoute);
      const res = await POST(request(validBody));
      expect(res.status).toBe(200);
      // Charged once, kept, and the id is what later marks the saved route as AI-made.
      expect((await res.json()).data).toMatchObject({ name: "יום מים בגולן", ai_run_id: "run-1" });
      expect(mockStart).toHaveBeenCalledWith(expect.objectContaining({ id: 5 }), "plan_form");
      expect(finish.mock.calls).toEqual([[true]]);
      expect(mockPlan).not.toHaveBeenCalled();
      expect((planWithAgents as ReturnType<typeof vi.fn>).mock.calls[0][1]).toMatchObject({ id: 3, slug: "golan_hermon" });
    });

    it("falls back to the backup planner when the agents fail or find too little", async () => {
      (routePlanner as ReturnType<typeof vi.fn>).mockReturnValue("agents");
      (planWithAgents as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error("anthropic down"));
      let res = await POST(request(validBody));
      expect(res.status).toBe(200);
      const backup = (await res.json()).data;
      expect(backup.stops[0].poi_name).toBe("בניאס");
      expect(backup.ai_run_id).toBeUndefined(); // not an AI plan,
      expect(finish.mock.calls[0]).toEqual([false]); // so it's given back

      (planWithAgents as ReturnType<typeof vi.fn>).mockResolvedValueOnce(null);
      res = await POST(request(validBody));
      expect((await res.json()).data.stops[0].poi_name).toBe("בניאס");
      expect(mockPlan).toHaveBeenCalledTimes(2);
    });

    it("after an agents timeout, plans without any model so the request ends in time", async () => {
      (routePlanner as ReturnType<typeof vi.fn>).mockReturnValue("agents");
      (planWithAgents as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new AgentsTimeoutError());
      const res = await POST(request(validBody));
      expect(res.status).toBe(200);
      expect(mockPlan).toHaveBeenCalledTimes(1);
    });

    it("streams the agents' progress and then the route when asked for NDJSON", async () => {
      (routePlanner as ReturnType<typeof vi.fn>).mockReturnValue("agents");
      (planWithAgents as ReturnType<typeof vi.fn>).mockImplementation(async (_i: unknown, _r: unknown, _b: unknown, onStep: (s: string, p: string, d?: string) => void) => {
        onStep("search", "start");
        onStep("search", "done", "מצאתי 8 מקומות");
        return agentRoute;
      });
      const req = new NextRequest("http://localhost/api/ai/generate-route", {
        method: "POST", body: JSON.stringify(validBody),
        headers: { "Content-Type": "application/json", Accept: "application/x-ndjson", Authorization: "Bearer t" },
      });
      const res = await POST(req);
      expect(res.headers.get("content-type")).toContain("application/x-ndjson");
      const ev = (await res.text()).trim().split(String.fromCharCode(10)).map((l) => JSON.parse(l));
      expect(ev[0]).toEqual({ type: "step", step: "search", phase: "start" });
      expect(ev[1]).toEqual({ type: "step", step: "search", phase: "done", detail: "מצאתי 8 מקומות" });
      expect(ev.at(-1)).toMatchObject({ type: "result", data: { name: "יום מים בגולן" } });
    });

    it("streams a fallback step when the agents fail", async () => {
      (routePlanner as ReturnType<typeof vi.fn>).mockReturnValue("agents");
      (planWithAgents as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error("down"));
      const req = new NextRequest("http://localhost/api/ai/generate-route", {
        method: "POST", body: JSON.stringify(validBody),
        headers: { "Content-Type": "application/json", Accept: "application/x-ndjson", Authorization: "Bearer t" },
      });
      const ev = (await (await POST(req)).text()).trim().split(String.fromCharCode(10)).map((l) => JSON.parse(l));
      expect(ev.map((e) => e.step ?? e.type)).toEqual(["fallback", "fallback", "result"]);
    });

    it("ROUTE_PLANNER=basic skips the agents entirely", async () => {
      await POST(request(validBody));
      expect(planWithAgents).not.toHaveBeenCalled();
      expect(mockPlan).toHaveBeenCalled();
    });
    it("once the site's AI budget is spent, says so kindly and plans nothing", async () => {
      (routePlanner as ReturnType<typeof vi.fn>).mockReturnValue("agents");
      mockStart.mockResolvedValue(refused(503, "AI_PAUSED"));
      const res = await POST(request(validBody));
      expect(res.status).toBe(503);
      expect((await res.json()).error.code).toBe("AI_PAUSED");
      expect(planWithAgents).not.toHaveBeenCalled();
    });
  });

  describe("backup planner weather", () => {
    const candidates = [makeCandidate({ key: "L1", locationId: 77, name: "בניאס" }), makeCandidate({ key: "L2", locationId: 78, name: "נחל צאלים" })];

    /** planRoute that pulls candidates through the route's fetchCandidates, like the real one. */
    function planThroughFetch() {
      mockPlan.mockImplementation(async (input: { regionId: number }, deps: { fetchCandidates: (q: object) => Promise<{ candidates: unknown[] }> }) => {
        const got = await deps.fetchCandidates({ regionId: input.regionId, categories: [], start: null, seed: "s" });
        return { ...planned, diagnostics: { ...planned.diagnostics, candidateCount: got.candidates.length } };
      });
      (fetchCandidatesWithFallback as ReturnType<typeof vi.fn>).mockResolvedValue({ candidates, usedFallback: false });
    }

    it("plans only from places the weather allows, for the form's date, and returns the conditions", async () => {
      planThroughFetch();
      (checkCandidatesWeather as ReturnType<typeof vi.fn>).mockResolvedValue({
        kept: [candidates[0]], date: "2030-01-05", forecastAvailable: true,
        rejected: [{ name: "נחל צאלים", codes: ["flash_flood_risk"] }],
        notes: new Map([[77, [{ code: "rain", severity: "warning", detail: "" }]]]),
      });
      const res = await POST(request({ ...validBody, date: "2030-01-05" }));
      expect(res.status).toBe(200);
      const route = (await res.json()).data;
      expect((checkCandidatesWeather as ReturnType<typeof vi.fn>).mock.calls[0][1]).toBe("2030-01-05");
      expect(route.conditions).toMatchObject({
        date: "2030-01-05", forecast_available: true,
        warnings: expect.arrayContaining(["נחל צאלים הוצא מהמסלול: סכנת שיטפונות בנחל מדברי", "בניאס: צפוי גשם"]),
      });
      // No agent reviewed it: the user is told, on the page and in the saved trip.
      expect(route.check.reviewed).toBe(false);
      expect(route.check.unmet[0]).toMatchObject({ code: "weather_rain", placeIds: [77] });
      expect(route.conditions.warnings.join()).toContain("סוכן הביקורת לא בדק");
    });

    it("says so when the weather rules out every place on that day", async () => {
      planThroughFetch();
      (checkCandidatesWeather as ReturnType<typeof vi.fn>).mockResolvedValue({
        kept: [], date: "2030-01-05", forecastAvailable: true, rejected: [], notes: new Map(),
      });
      const res = await POST(request({ ...validBody, date: "2030-01-05" }));
      expect(res.status).toBe(422);
      expect((await res.json()).error.code).toBe("WEATHER_BLOCKED");
    });
  });
});

describe("POST /api/ai/generate-route with pinned stops", () => {
  const strict = {
    ...validBody, startTime: "08:00", endTime: "17:00", userLocation: { lat: 32.806, lng: 35.106 }, stopsRange: { min: 2, max: 4 },
    date: new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10),
  };
  const pin = { key: "w", name: "יקב", lat: 32.72, lng: 35.13, start: "12:00", minutes: 60 };

  it("returns 422 with the clash and does not use the quota or plan anything", async () => {
    const res = await POST(request({ ...strict, pinned: [pin, { ...pin, key: "x", lat: 32.73, start: "12:30" }] }));
    expect(res.status).toBe(422);
    const { error } = await res.json();
    expect(error).toMatchObject({ code: "PIN_CONFLICT", conflicts: [{ code: "overlap", keys: ["w", "x"] }] });
    expect(error.message).toContain("חופפת");
    expect(mockStart).not.toHaveBeenCalled();
  });

  it("hands the agents the pins as data, not only as text", async () => {
    (routePlanner as ReturnType<typeof vi.fn>).mockReturnValue("agents");
    (planWithAgents as ReturnType<typeof vi.fn>).mockResolvedValue({ stops: [] });
    expect((await POST(request({ ...strict, pinned: [pin] }))).status).toBe(200);
    expect((planWithAgents as ReturnType<typeof vi.fn>).mock.calls[0][0].constraints).toMatchObject({
      minStops: 2, maxStops: 4, pinned: [{ key: "w", start: "12:00", minutes: 60, place: { name: "יקב", id: -1 } }],
    });
  });
});
