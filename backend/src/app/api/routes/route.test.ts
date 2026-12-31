import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/auth/tokens", () => ({ getUserFromRequest: vi.fn() }));
vi.mock("@/lib/routes/route-service", () => ({ getRoutes: vi.fn(), createRoute: vi.fn() }));

vi.mock("@/lib/db/raw-client", () => ({ rawDb: { query: vi.fn() } }));

import { GET, POST } from "./route";
import { rawDb } from "@/lib/db/raw-client";
import { getUserFromRequest } from "@/lib/auth/tokens";
import { createRoute, getRoutes } from "@/lib/routes/route-service";

const mockUser = getUserFromRequest as ReturnType<typeof vi.fn>;
const mockCreate = createRoute as ReturnType<typeof vi.fn>;
const post = (body: unknown) =>
  new NextRequest("http://localhost/api/routes", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });

beforeEach(() => vi.clearAllMocks());

describe("GET /api/routes", () => {
  const list = async (admin: boolean, query: string) => {
    mockUser.mockResolvedValue({ id: 7, email: "a@b.c", is_admin: admin });
    vi.mocked(getRoutes).mockResolvedValue([]);
    await GET(new NextRequest(`http://localhost/api/routes${query}`));
    return vi.mocked(getRoutes).mock.calls[0];
  };
  it("gives an admin their own routes too, and everyone's only when the panel asks", async () => {
    expect(await list(true, "")).toEqual([7, 7]);
    vi.clearAllMocks();
    expect(await list(true, "?all=1")).toEqual([undefined, 7]);
  });
  it("never gives everyone's routes to a regular user", async () => {
    expect(await list(false, "?all=1")).toEqual([7, 7]);
  });
});

describe("POST /api/routes", () => {
  it("rejects anonymous saves", async () => {
    mockUser.mockResolvedValue(null);
    const res = await POST(post({ name: "x" }));
    expect(res.status).toBe(401);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("saves for the signed-in user, ignoring a user_id in the body", async () => {
    mockUser.mockResolvedValue({ id: 7, email: "a@b.c", is_admin: false });
    mockCreate.mockResolvedValue({ id: 1 });
    const res = await POST(post({ name: " טיול בגליל ", user_id: 99 }));
    expect(res.status).toBe(201);
    expect(mockCreate).toHaveBeenCalledWith(expect.objectContaining({ name: "טיול בגליל", user_id: 7 }), "manual");
  });

  it("rejects a missing or one-letter name", async () => {
    mockUser.mockResolvedValue({ id: 7, email: "a@b.c", is_admin: false });
    expect((await POST(post({ stops: [] }))).status).toBe(400);
    expect((await POST(post({ name: "x" }))).status).toBe(400);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("marks a route as AI-made only by the server's own record of the run", async () => {
    const runId = "3f2b8c1e-0a4d-4c55-9a6e-1b2c3d4e5f60";
    const query = rawDb.query as ReturnType<typeof vi.fn>;
    mockUser.mockResolvedValue({ id: 7, email: "a@b.c", is_admin: false });
    mockCreate.mockResolvedValue({ id: 1 });
    const markOf = async (body: object, runFound = false) => {
      query.mockResolvedValue({ rows: runFound ? [{}] : [] });
      await POST(post({ name: "טיול בגליל", ...body }));
      return mockCreate.mock.lastCall![1];
    };
    expect(await markOf({})).toBe("manual");
    // Claiming it in the body, or sending text that isn't a run id, changes nothing.
    expect(await markOf({ planned_by: "ai", why: "נבנה על ידי הסוכנים" }, true)).toBe("manual");
    expect(await markOf({ ai_run_id: "1 OR 1=1" }, true)).toBe("manual");
    // Someone else's run, or one that failed: not found for this user.
    expect(await markOf({ ai_run_id: runId })).toBe("manual");
    expect(query).toHaveBeenLastCalledWith(expect.stringContaining("status = 'ok'"), [runId, 7, ["plan_form", "plan_text"]]);
    expect(await markOf({ ai_run_id: runId }, true)).toBe("ai");
  });
});
