import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest, NextResponse } from "next/server";

vi.mock("@/lib/db/raw-client", () => ({ rawDb: { query: vi.fn() } }));
vi.mock("@/lib/xp/xp-service", () => ({ awardXp: vi.fn(), XP_REWARDS: { TRIP_SHARED: 10 } }));
vi.mock("@/lib/trip-collab/authorize", () => ({ authorizeRoute: vi.fn() }));

import { DELETE, POST } from "./route";
import { rawDb } from "@/lib/db/raw-client";
import { authorizeRoute } from "@/lib/trip-collab/authorize";
import { shareKey } from "@/lib/routes/share-link";

process.env.JWT_SECRET ??= "test-secret";
const mockDb = rawDb.query as ReturnType<typeof vi.fn>;
const mockAuthz = authorizeRoute as ReturnType<typeof vi.fn>;
const params = { params: Promise.resolve({ id: "5" }) };
const req = (method: string) => new NextRequest("http://localhost/api/routes/5/share", { method });

beforeEach(() => vi.clearAllMocks());

describe("POST /api/routes/:id/share", () => {
  it("turns the link on and returns its key", async () => {
    mockAuthz.mockResolvedValue({ routeId: 5, userId: 7, isOwner: true });
    mockDb.mockResolvedValueOnce({ rows: [{ share_version: 3 }] }).mockResolvedValueOnce({ rows: [] });
    const res = await POST(req("POST"), params);
    expect(res.status).toBe(200);
    expect((await res.json()).data.share_key).toBe(shareKey(5, 3));
    expect(mockDb.mock.calls[0][0]).toMatch(/link_shared = TRUE/);
    expect(mockAuthz).toHaveBeenCalledWith(expect.anything(), "5", "member");
  });
});

describe("DELETE /api/routes/:id/share", () => {
  it("is for the owner only", async () => {
    mockAuthz.mockResolvedValue({ error: NextResponse.json({}, { status: 403 }) });
    expect((await DELETE(req("DELETE"), params)).status).toBe(403);
    expect(mockAuthz).toHaveBeenCalledWith(expect.anything(), "5", "owner");
    expect(mockDb).not.toHaveBeenCalled();
  });

  it("turns the link off and bumps the version, so old keys stop working", async () => {
    mockAuthz.mockResolvedValue({ routeId: 5, userId: 7, isOwner: true });
    mockDb.mockResolvedValueOnce({ rows: [{ share_version: 4 }] });
    const res = await DELETE(req("DELETE"), params);
    expect(res.status).toBe(200);
    expect(mockDb.mock.calls[0][0]).toMatch(/link_shared = FALSE, share_version = share_version \+ 1/);
    expect((await res.json()).data.share_key).toBe(shareKey(5, 4));
  });
});
