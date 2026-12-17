import { describe, it, expect, beforeAll } from "vitest";
import { shareKey, verifyShareKey } from "./share-link";

beforeAll(() => { process.env.JWT_SECRET ??= "test-secret"; });

describe("share link key", () => {
  it("is a 22-character URL-safe key, the same each time", () => {
    expect(shareKey(5, 1)).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(shareKey(5, 1)).toBe(shareKey(5, 1));
  });

  it("opens only its own route at its own version", () => {
    expect(verifyShareKey(shareKey(5, 1), 5, 1)).toBe(true);
    expect(verifyShareKey(shareKey(5, 1), 6, 1)).toBe(false);
    expect(verifyShareKey(shareKey(5, 1), 5, 2)).toBe(false);
  });

  it("rejects anything that is not a key", () => {
    for (const bad of [null, undefined, "", "short", 123, `${shareKey(5, 1)}x`]) {
      expect(verifyShareKey(bad, 5, 1)).toBe(false);
    }
  });
});
