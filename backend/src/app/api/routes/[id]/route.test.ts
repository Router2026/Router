import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/auth/tokens", () => ({ getUserFromRequest: vi.fn() }));
vi.mock("@/lib/routes/route-service", () => ({
  getRouteById: vi.fn(),
  canViewRoute: vi.fn(),
  isRoutePerson: vi.fn(),
  withShareKey: (r: Record<string, unknown>) => { const rest = { ...r }; delete rest.share_version; return { ...rest, share_key: "KEY" }; },
  frameFor: (r: Record<string, unknown>, viewerId?: number) => ({ ...r, frame_for: viewerId }),
  forOutsiders: (r: Record<string, unknown>) => { const rest = { ...r }; delete rest.share_version; return rest; },
  deleteRoute: vi.fn(),
  updateRoute: vi.fn(),
}));

import { DELETE, GET, PATCH } from "./route";
import { getUserFromRequest } from "@/lib/auth/tokens";
import { canViewRoute, deleteRoute, getRouteById, isRoutePerson, updateRoute } from "@/lib/routes/route-service";

const mockUser = getUserFromRequest as ReturnType<typeof vi.fn>;
const mockGet = getRouteById as ReturnType<typeof vi.fn>;
const mockDelete = deleteRoute as ReturnType<typeof vi.fn>;
const mockUpdate = updateRoute as ReturnType<typeof vi.fn>;

const params = (id: string) => ({ params: Promise.resolve({ id }) });
const req = (method: string, body?: unknown) =>
  new NextRequest("http://localhost/api/routes/5", { method, ...(body ? { body: JSON.stringify(body) } : {}) });

beforeEach(() => {
  vi.clearAllMocks();
  mockGet.mockResolvedValue({ id: 5, user_id: 7, stops: [] });
});

describe("DELETE /api/routes/:id", () => {
  it("rejects anonymous requests without deleting", async () => {
    mockUser.mockResolvedValue(null);
    expect((await DELETE(req("DELETE"), params("5"))).status).toBe(401);
    expect(mockDelete).not.toHaveBeenCalled();
  });

  it("rejects another user's route without deleting", async () => {
    mockUser.mockResolvedValue({ id: 8, is_admin: false });
    expect((await DELETE(req("DELETE"), params("5"))).status).toBe(403);
    expect(mockDelete).not.toHaveBeenCalled();
  });

  it("returns 404 for a missing route and 400 for a bad id", async () => {
    mockUser.mockResolvedValue({ id: 7, is_admin: false });
    mockGet.mockResolvedValueOnce(null);
    expect((await DELETE(req("DELETE"), params("5"))).status).toBe(404);
    expect((await DELETE(req("DELETE"), params("abc"))).status).toBe(400);
    expect(mockDelete).not.toHaveBeenCalled();
  });

  it("lets the owner and admins delete", async () => {
    mockUser.mockResolvedValue({ id: 7, is_admin: false });
    expect((await DELETE(req("DELETE"), params("5"))).status).toBe(200);
    mockUser.mockResolvedValue({ id: 99, is_admin: true });
    expect((await DELETE(req("DELETE"), params("5"))).status).toBe(200);
    expect(mockDelete).toHaveBeenCalledTimes(2);
    expect(mockDelete).toHaveBeenCalledWith(5);
  });
});

describe("PATCH /api/routes/:id", () => {
  it("keeps the same owner check", async () => {
    mockUser.mockResolvedValue({ id: 8, is_admin: false });
    expect((await PATCH(req("PATCH", { name: "x" }), params("5"))).status).toBe(403);
    expect(mockUpdate).not.toHaveBeenCalled();

    mockUser.mockResolvedValue({ id: 7, is_admin: false });
    mockUpdate.mockResolvedValue({ id: 5, name: "טיול" });
    expect((await PATCH(req("PATCH", { name: " טיול " }), params("5"))).status).toBe(200);
    expect(mockUpdate).toHaveBeenCalledWith(5, { name: "טיול" });
  });

  it("rejects a blank rename but allows a description-only change", async () => {
    mockUser.mockResolvedValue({ id: 7, is_admin: false });
    expect((await PATCH(req("PATCH", { name: "  " }), params("5"))).status).toBe(400);
    expect(mockUpdate).not.toHaveBeenCalled();
    mockUpdate.mockResolvedValue({ id: 5, name: "טיול" });
    expect((await PATCH(req("PATCH", { description: "חדש" }), params("5"))).status).toBe(200);
  });
});

describe("GET /api/routes/:id", () => {
  const mockCanView = canViewRoute as ReturnType<typeof vi.fn>;
  const mockPerson = isRoutePerson as ReturnType<typeof vi.fn>;
  const get = (search = "") => GET(new NextRequest(`http://localhost/api/routes/5${search}`), params("5"));

  beforeEach(() => mockGet.mockResolvedValue({ id: 5, user_id: 7, share_version: 2, stops: [] }));

  it("answers 404 for a route the viewer may not see", async () => {
    mockUser.mockResolvedValue({ id: 8, is_admin: false });
    mockCanView.mockResolvedValue(false);
    expect((await get()).status).toBe(404);
  });

  it("passes the link key from ?s= to the access check", async () => {
    mockUser.mockResolvedValue(null);
    mockCanView.mockResolvedValue(true);
    mockPerson.mockResolvedValue(false);
    const res = await get("?s=abc");
    expect(res.status).toBe(200);
    expect(mockCanView).toHaveBeenCalledWith(expect.objectContaining({ id: 5 }), null, "abc");
  });

  it("sends the link key only to the route's people, and the version to nobody", async () => {
    mockUser.mockResolvedValue(null);
    mockCanView.mockResolvedValue(true);
    mockPerson.mockResolvedValue(false);
    const outsider = (await (await get("?s=abc")).json()).data;
    expect(outsider.share_key).toBeUndefined();
    expect(outsider.share_version).toBeUndefined();

    mockUser.mockResolvedValue({ id: 7, is_admin: false });
    mockPerson.mockResolvedValue(true);
    const owner = (await (await get()).json()).data;
    expect(owner.share_key).toBe("KEY");
    expect(owner.share_version).toBeUndefined();
  });
});
