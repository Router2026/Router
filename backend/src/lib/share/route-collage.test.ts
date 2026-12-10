import { describe, expect, it } from "vitest";
import { collageCells, COLLAGE_H, COLLAGE_W, isAllowedPhotoUrl } from "./route-collage";

describe("collageCells", () => {
  it("fills the frame with one photo", () => {
    expect(collageCells(1)).toEqual([{ x: 0, y: 0, w: COLLAGE_W, h: COLLAGE_H }]);
  });

  it("puts the first photo big on the right, like the card", () => {
    for (const n of [2, 3]) {
      const [big, ...rest] = collageCells(n);
      expect(big.x + big.w).toBe(COLLAGE_W);
      expect(big.w).toBeGreaterThan(rest[0].w);
      expect(rest.every(c => c.x === 0 && c.x + c.w < big.x)).toBe(true);
    }
    const [, top, bottom] = collageCells(3);
    expect(bottom.y + bottom.h).toBe(COLLAGE_H);
    expect(top.y + top.h).toBeLessThan(bottom.y);
  });
});

describe("isAllowedPhotoUrl", () => {
  it("fetches only our photo hosts over https", () => {
    expect(isAllowedPhotoUrl("https://media.routeril.com/locations/1/a.jpg")).toBe(true);
    expect(isAllowedPhotoUrl("https://upload.wikimedia.org/x.jpg")).toBe(true);
    expect(isAllowedPhotoUrl("http://media.routeril.com/a.jpg")).toBe(false);
    expect(isAllowedPhotoUrl("https://media.routeril.com:8443/a.jpg")).toBe(false);
    expect(isAllowedPhotoUrl("https://169.254.169.254/latest/meta-data")).toBe(false);
    expect(isAllowedPhotoUrl("https://media.routeril.com.evil.com/a.jpg")).toBe(false);
    expect(isAllowedPhotoUrl("not a url")).toBe(false);
  });
});
