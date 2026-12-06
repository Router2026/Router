import { describe, it, expect, vi, beforeEach } from "vitest";

const execute = vi.fn();
vi.mock("@/lib/db/client", () => ({ db: { execute: (...a: unknown[]) => execute(...a) } }));

import { GET } from "./route";

describe("GET /api/health", () => {
  beforeEach(() => { execute.mockReset(); });

  it("is 200 when the database answers", async () => {
    execute.mockResolvedValue([{ "?column?": 1 }]);
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: "ok", db: "ok" });
  });

  it("is 503 without leaking the error when the database fails", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    execute.mockImplementation(async () => { throw new Error("password authentication failed for user x"); });
    const res = await GET();
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body).toEqual({ status: "degraded", db: "unreachable" });
    expect(logged).toHaveBeenCalled();
    logged.mockRestore();
  });
});
