import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/db/raw-client", () => ({ rawDb: { query: vi.fn() } }));
import { parseUiStatePatch } from "./ui-state";

describe("parseUiStatePatch", () => {
  it("keeps known keys with valid timestamps, normalized to ISO", () => {
    expect(parseUiStatePatch({ tour_done_at: "2026-12-06T10:00:00+02:00", other: "x" })).toEqual({ tour_done_at: "2026-12-06T08:00:00.000Z" });
  });
  it("null clears a key", () => {
    expect(parseUiStatePatch({ install_dismissed_at: null })).toEqual({ install_dismissed_at: null });
  });
  it("rejects bodies with nothing valid", () => {
    expect(parseUiStatePatch({ tour_done_at: "yesterday-ish" })).toBeNull();
    expect(parseUiStatePatch({ is_admin: true })).toBeNull();
    expect(parseUiStatePatch([])).toBeNull();
    expect(parseUiStatePatch(null)).toBeNull();
  });
});
