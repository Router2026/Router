import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/auth/tokens", () => ({ getUserFromRequest: vi.fn() }));
vi.mock("@/lib/public-trips/public-trips-service", () => ({
  getPublicTripById: vi.fn(), updateRouteStops: vi.fn(), publishRoute: vi.fn(),
}));
vi.mock("@/lib/public-trips/route-social-service", () => ({ updateRouteMedia: vi.fn() }));
vi.mock("@/lib/public-trips/feed-cache", () => ({ invalidatePublicTripsCache: vi.fn() }));

import { GET } from "./route";
import { getUserFromRequest } from "@/lib/auth/tokens";
import { getPublicTripById } from "@/lib/public-trips/public-trips-service";

const mockUser = getUserFromRequest as ReturnType<typeof vi.fn>;
const mockTrip = getPublicTripById as ReturnType<typeof vi.fn>;
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const req = () => new NextRequest("http://localhost/api/trips/public/5");

beforeEach(() => vi.clearAllMocks());

describe("GET /api/trips/public/:id", () => {
  it("serves a published route to anyone", async () => {
    mockTrip.mockResolvedValue({ id: 5, user_id: 7, is_public: true });
    mockUser.mockResolvedValue(null);
    expect((await GET(req(), params("5"))).status).toBe(200);
  });

  it("hides an unpublished route from strangers like a missing one", async () => {
    mockTrip.mockResolvedValue({ id: 5, user_id: 7, is_public: false, title: "secret" });
    mockUser.mockResolvedValue(null);
    const anon = await GET(req(), params("5"));
    expect(anon.status).toBe(404);
    expect(JSON.stringify(await anon.json())).not.toContain("secret");
    mockUser.mockResolvedValue({ id: 8, is_admin: false });
    expect((await GET(req(), params("5"))).status).toBe(404);
  });

  it("still shows an unpublished route to its owner and to admins", async () => {
    mockTrip.mockResolvedValue({ id: 5, user_id: 7, is_public: false });
    mockUser.mockResolvedValue({ id: 7, is_admin: false });
    expect((await GET(req(), params("5"))).status).toBe(200);
    mockUser.mockResolvedValue({ id: 9, is_admin: true });
    expect((await GET(req(), params("5"))).status).toBe(200);
  });
});
