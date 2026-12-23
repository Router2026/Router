import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/auth/tokens", () => ({ getUserFromRequest: vi.fn() }));
vi.mock("@/lib/routes/route-service", () => ({ getRoutes: vi.fn(), createRoute: vi.fn() }));

import { POST } from "./route";
import { getUserFromRequest } from "@/lib/auth/tokens";
import { createRoute } from "@/lib/routes/route-service";

const mockUser = getUserFromRequest as ReturnType<typeof vi.fn>;
const mockCreate = createRoute as ReturnType<typeof vi.fn>;
const post = (body: unknown) =>
  new NextRequest("http://localhost/api/routes", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });

beforeEach(() => vi.clearAllMocks());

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
    expect(mockCreate).toHaveBeenCalledWith(expect.objectContaining({ name: "טיול בגליל", user_id: 7 }));
  });

  it("rejects a missing or one-letter name", async () => {
    mockUser.mockResolvedValue({ id: 7, email: "a@b.c", is_admin: false });
    expect((await POST(post({ stops: [] }))).status).toBe(400);
    expect((await POST(post({ name: "x" }))).status).toBe(400);
    expect(mockCreate).not.toHaveBeenCalled();
  });
});
