// Comments, likes, ratings and photos of an unpublished route: 404 for anyone but its owner
// or an admin, before any data is read or written.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/auth/tokens", () => ({ getUserFromRequest: vi.fn() }));
vi.mock("@/lib/public-trips/access", async () => {
  const actual = await vi.importActual<typeof import("@/lib/public-trips/access")>("@/lib/public-trips/access");
  return { ...actual, canSeePublicTrip: vi.fn() };
});
vi.mock("@/lib/public-trips/route-social-service", () => ({
  getRouteComments: vi.fn().mockResolvedValue([]), addRouteComment: vi.fn().mockResolvedValue({ id: 1 }), deleteRouteComment: vi.fn(),
  getRouteLikeStatus: vi.fn().mockResolvedValue({ liked: false, likes_count: 0 }), toggleRouteLike: vi.fn().mockResolvedValue({ liked: true, likes_count: 1 }),
  getRouteRatingStatus: vi.fn().mockResolvedValue({ average_rating: 0, ratings_count: 0, user_rating: null }),
  setRouteRating: vi.fn().mockResolvedValue({ average_rating: 5, ratings_count: 1, user_rating: 5 }), deleteRouteRating: vi.fn(),
  getRouteImages: vi.fn().mockResolvedValue([]), addRouteImage: vi.fn(),
}));
vi.mock("@/lib/db/raw-client", () => ({ rawDb: { query: vi.fn().mockResolvedValue({ rows: [] }) } }));
vi.mock("@/lib/xp/xp-service", () => ({ awardXp: vi.fn(), XP_REWARDS: {} }));

import * as comments from "./comments/route";
import * as likes from "./likes/route";
import * as rating from "./rating/route";
import * as images from "./images/route";
import * as media from "./community-media/route";
import { getUserFromRequest } from "@/lib/auth/tokens";
import { canSeePublicTrip } from "@/lib/public-trips/access";
import { addRouteComment, getRouteComments, setRouteRating, toggleRouteLike } from "@/lib/public-trips/route-social-service";

const mockUser = getUserFromRequest as ReturnType<typeof vi.fn>;
const mockCanSee = canSeePublicTrip as ReturnType<typeof vi.fn>;
const params = { params: Promise.resolve({ id: "5" }) };
const get = () => new NextRequest("http://localhost/api/trips/public/5/x");
const post = (body: unknown) => new NextRequest("http://localhost/api/trips/public/5/x", { method: "POST", body: JSON.stringify(body) });

beforeEach(() => { vi.clearAllMocks(); mockUser.mockResolvedValue({ id: 8, is_admin: false }); });

describe("sub-resources of an unpublished route", () => {
  it("404s every read for someone who may not see it", async () => {
    mockCanSee.mockResolvedValue(false);
    for (const handler of [comments.GET, likes.GET, rating.GET, images.GET, media.GET]) {
      expect((await handler(get(), params)).status).toBe(404);
    }
    expect(getRouteComments).not.toHaveBeenCalled();
  });

  it("404s comments, likes and ratings without writing", async () => {
    mockCanSee.mockResolvedValue(false);
    expect((await comments.POST(post({ content: "hi" }), params)).status).toBe(404);
    expect((await likes.POST(post({}), params)).status).toBe(404);
    expect((await rating.POST(post({ rating: 5 }), params)).status).toBe(404);
    expect(addRouteComment).not.toHaveBeenCalled();
    expect(toggleRouteLike).not.toHaveBeenCalled();
    expect(setRouteRating).not.toHaveBeenCalled();
  });

  it("serves them when the route may be seen", async () => {
    mockCanSee.mockResolvedValue(true);
    expect((await comments.GET(get(), params)).status).toBe(200);
    expect((await likes.POST(post({}), params)).status).toBe(200);
    expect(mockCanSee).toHaveBeenCalledWith(5, { id: 8, is_admin: false });
  });
});
