import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/trip-collab/authorize", () => ({ authorizeRoute: vi.fn() }));
vi.mock("@/lib/db/raw-client", () => ({ rawDb: { query: vi.fn() } }));

import { POST } from "./route";
import { authorizeRoute } from "@/lib/trip-collab/authorize";
import { rawDb } from "@/lib/db/raw-client";
import { NextResponse } from "next/server";

const mockAuthz = authorizeRoute as ReturnType<typeof vi.fn>;
const mockQuery = rawDb.query as ReturnType<typeof vi.fn>;
const call = (body: unknown) =>
  POST(new NextRequest("http://localhost/api/routes/5/complete", { method: "POST", body: JSON.stringify(body) }), { params: Promise.resolve({ id: "5" }) });

beforeEach(() => {
  vi.clearAllMocks();
  mockAuthz.mockResolvedValue({ routeId: 5, userId: 7, isOwner: true });
});

describe("POST /api/routes/:id/complete", () => {
  it("records it, and a repeat changes nothing", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [{ n: 3 }] }).mockResolvedValueOnce({ rows: [] });
    const res = await call({ stops_done: 2 });
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({ completed: true });
    expect(mockQuery.mock.calls[1][0]).toContain("ON CONFLICT (route_id, user_id) DO NOTHING");
  });

  it.each([0, 4, 1.5, "x", undefined])("rejects stops_done=%s", async (n) => {
    mockQuery.mockResolvedValueOnce({ rows: [{ n: 3 }] });
    expect((await call({ stops_done: n })).status).toBe(400);
    expect(mockQuery).toHaveBeenCalledTimes(1);
  });

  it("passes through an authorization failure", async () => {
    mockAuthz.mockResolvedValue({ error: NextResponse.json({}, { status: 403 }) });
    expect((await call({ stops_done: 1 })).status).toBe(403);
    expect(mockQuery).not.toHaveBeenCalled();
  });
});
