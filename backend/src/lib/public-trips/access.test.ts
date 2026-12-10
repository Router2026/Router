import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/db/raw-client", () => ({ rawDb: { query: vi.fn() } }));

import { rawDb } from "@/lib/db/raw-client";
import { canSeePublicTrip } from "./access";

const mockQuery = rawDb.query as unknown as ReturnType<typeof vi.fn>;
const route = (row: object | null) => mockQuery.mockResolvedValue({ rows: row ? [row] : [] });

beforeEach(() => vi.clearAllMocks());

describe("canSeePublicTrip", () => {
  it("lets anyone see a published route", async () => {
    route({ user_id: 7, is_public: true });
    expect(await canSeePublicTrip(5, null)).toBe(true);
  });

  it("hides an unpublished route from strangers and other users", async () => {
    route({ user_id: 7, is_public: false });
    expect(await canSeePublicTrip(5, null)).toBe(false);
    expect(await canSeePublicTrip(5, { id: 8 })).toBe(false);
  });

  it("shows an unpublished route to its owner and to admins", async () => {
    route({ user_id: 7, is_public: false });
    expect(await canSeePublicTrip(5, { id: 7 })).toBe(true);
    expect(await canSeePublicTrip(5, { id: 9, is_admin: true })).toBe(true);
  });

  it("answers no for a missing route", async () => {
    route(null);
    expect(await canSeePublicTrip(5, { id: 9, is_admin: true })).toBe(false);
  });
});
