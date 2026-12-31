import { expect, it, vi } from "vitest";

const list = vi.hoisted(() => vi.fn());
vi.mock("@/lib/community-poi/community-poi-service", () => ({ listAllCommunityPois: list, createCommunityPoi: vi.fn() }));
vi.mock("@/lib/db/raw-client", () => ({ rawDb: { query: vi.fn() } }));
vi.mock("@/lib/db/supabase", () => ({ supabase: {} }));
vi.mock("@/lib/community-poi/owner-photos", () => ({ validateOwnerPhotos: vi.fn() }));

import { GET } from "./route";

it("the public list doesn't carry the submitter's email", async () => {
  list.mockResolvedValue([{ id: 1, name: "מעיין", submitter_username: "dana", submitter_email: "dana@example.com" }]);
  expect((await (await GET()).json()).data).toEqual([{ id: 1, name: "מעיין", submitter_username: "dana" }]);
  expect(list).toHaveBeenCalledWith("approved");
});
