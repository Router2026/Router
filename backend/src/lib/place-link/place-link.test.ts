import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/db/raw-client", () => ({ rawDb: { query: vi.fn() } }));

import { extractUrl, isGoogleMapsHost, parseMapsUrl } from "./parse";
import { expandMapsLink, LinkExpandError } from "./expand";
import { classifyCandidates, similarNames, type Candidate } from "./duplicates";
import { resolvePlaceLink, ResolveError, type PlacesLookup } from "./resolve";

describe("parseMapsUrl", () => {
  it("takes the name from /place/ and the pin from !3d!4d, not the map centre", () => {
    const p = parseMapsUrl(
      "https://www.google.com/maps/place/%D7%A0%D7%97%D7%9C+%D7%A7%D7%99%D7%A9%D7%95%D7%9F/@32.7,35.0,12z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d32.8123!4d35.0456!16s",
    );
    expect(p).toMatchObject({ name: "נחל קישון", lat: 32.8123, lng: 35.0456, exact: true });
  });

  it("falls back to @lat,lng as an inexact point", () => {
    const p = parseMapsUrl("https://www.google.com/maps/search/מפלים+לבנים/@33.05,35.62,14z");
    expect(p).toMatchObject({ name: "מפלים לבנים", lat: 33.05, lng: 35.62, exact: false });
  });

  it("reads ?q= coordinates and ?q= names", () => {
    expect(parseMapsUrl("https://maps.google.com/?q=32.1,34.8")).toMatchObject({ lat: 32.1, lng: 34.8, exact: true, name: null });
    expect(parseMapsUrl("https://www.google.com/maps?q=%D7%A2%D7%99%D7%9F+%D7%99%D7%A2%D7%A7%D7%91&ftid=0x1:0x2"))
      .toMatchObject({ name: "עין יעקב", lat: null });
  });

  it("reads the api=1 search form with a place id", () => {
    const p = parseMapsUrl("https://www.google.com/maps/search/?api=1&query=Dania&query_place_id=ChIJabcdefghij123");
    expect(p).toMatchObject({ name: "Dania", placeId: "ChIJabcdefghij123" });
  });

  it("reads a directions link: the destination's name and pin, not the origin", () => {
    // The real expansion of a shared maps.app.goo.gl link (tracking params trimmed)
    const p = parseMapsUrl(
      "https://www.google.com/maps/dir/32.8004028,35.0889463/%D7%A4%D7%90%D7%A8%D7%A7+%D7%94%D7%A7%D7%99%D7%A9%D7%95%D7%9F%E2%80%AD/data=!4m12!4m11!1m1!4e1!1m5!1m4!1s0x151dba725c4d1f33:0xf5be8aca1888b36d!8m2!3d32.8040862!4d35.029311!2m1!11b1!3e0?g_st=ac",
    );
    expect(p).toMatchObject({ name: "פארק הקישון", lat: 32.8040862, lng: 35.029311, exact: true });
  });

  it("rejects other hosts and non-URLs", () => {
    expect(parseMapsUrl("https://evil.example/maps/place/x/@1,2")).toBeNull();
    expect(parseMapsUrl("https://google.com.evil.example/maps")).toBeNull();
    expect(parseMapsUrl("not a url")).toBeNull();
    expect(isGoogleMapsHost("maps.app.goo.gl")).toBe(true);
    expect(isGoogleMapsHost("google.xyz")).toBe(false);
  });
});

describe("extractUrl", () => {
  it("splits app share text into a name hint and the link", () => {
    expect(extractUrl("נחל קישון\nhttps://maps.app.goo.gl/AbC123?g_st=ic")).toEqual({
      url: "https://maps.app.goo.gl/AbC123?g_st=ic",
      hint: "נחל קישון",
    });
    expect(extractUrl("no link here")).toBeNull();
  });
});

function redirect(location: string, status = 302): Response {
  return new Response(null, { status, headers: { location } });
}

describe("expandMapsLink", () => {
  it("returns a full link without any request", async () => {
    const f = vi.fn();
    const url = "https://www.google.com/maps/place/x/@1,2,3z";
    await expect(expandMapsLink(url, f as unknown as typeof fetch)).resolves.toBe(url);
    expect(f).not.toHaveBeenCalled();
  });

  it("follows a short link to Google Maps, through the consent page", async () => {
    const f = vi.fn()
      .mockResolvedValueOnce(redirect("https://consent.google.com/ml?continue=https://www.google.com/maps/place/A/@1,2,3z"));
    const out = await expandMapsLink("https://maps.app.goo.gl/abc", f as unknown as typeof fetch);
    expect(out).toBe("https://www.google.com/maps/place/A/@1,2,3z");
    expect(f.mock.calls[0][1]).toMatchObject({ redirect: "manual" });
  });

  it("refuses a redirect that leaves Google (SSRF)", async () => {
    const f = vi.fn().mockResolvedValueOnce(redirect("http://169.254.169.254/latest/meta-data"));
    await expect(expandMapsLink("https://maps.app.goo.gl/abc", f as unknown as typeof fetch))
      .rejects.toMatchObject({ code: "invalid" });
  });

  it("refuses non-Google and non-https input before any request", async () => {
    const f = vi.fn();
    await expect(expandMapsLink("http://maps.app.goo.gl/abc", f as unknown as typeof fetch)).rejects.toBeInstanceOf(LinkExpandError);
    await expect(expandMapsLink("https://localhost/maps", f as unknown as typeof fetch)).rejects.toBeInstanceOf(LinkExpandError);
    expect(f).not.toHaveBeenCalled();
  });

  it("reports a dead short link as unreachable", async () => {
    const f = vi.fn().mockResolvedValueOnce(new Response(null, { status: 404 }));
    await expect(expandMapsLink("https://maps.app.goo.gl/abc", f as unknown as typeof fetch))
      .rejects.toMatchObject({ code: "unreachable" });
  });
});

describe("similarNames", () => {
  it("ignores kind-of-place words, ה and quotes", () => {
    expect(similarNames("נחל קישון", "הקישון")).toBe(true);
    expect(similarNames("מפלים לבנים", "המפלים הלבנים")).toBe(true);
    expect(similarNames('גן לאומי "עין חמד"', "עין חמד")).toBe(true);
  });

  it("does not match different places that share a kind word", () => {
    expect(similarNames("עין יעקב", "עין חמד")).toBe(false);
    expect(similarNames("חוף דור", "חוף הבונים")).toBe(false);
  });
});

describe("classifyCandidates", () => {
  const at = { latitude: 32.8, longitude: 35.0 };
  const c = (id: number, name: string, dLat: number, extra: Partial<Candidate> = {}): Candidate => ({
    id, kind: "place", name, latitude: 32.8 + dLat, longitude: 35.0, googlePlaceId: null, ...extra,
  });

  it("ranks: same Google id, then same spot or similar name, then nearby; drops the rest", () => {
    const out = classifyCandidates(at, "נחל קישון", "ChIJ1", [
      c(1, "מסעדה", 0.005),                          // ~550 m, other name → nearby
      c(2, "הקישון", 0.02),                          // ~2.2 km, similar name → likely
      c(3, "חניון", 0.001),                          // ~110 m → likely
      c(4, "משהו", 0.01, { googlePlaceId: "ChIJ1" }),  // same id, ~1.1 km → certain
      c(6, "רחוק", 0.5, { googlePlaceId: "ChIJ1" }),   // same id but 55 km: a wrong stored id → dropped
      c(5, "כפר", 0.02),                             // 2.2 km, other name → dropped
    ]);
    expect(out.map(o => [o.id, o.level])).toEqual([[4, "certain"], [3, "likely"], [2, "likely"], [1, "nearby"]]);
  });
});

describe("resolvePlaceLink", () => {
  const noGoogle: PlacesLookup = { configured: () => false, byText: vi.fn(), byId: vi.fn() };
  const noExisting = vi.fn().mockResolvedValue([]);

  it("needs no Google call for a pinned Hebrew link", async () => {
    const byText = vi.fn();
    const out = await resolvePlaceLink("https://www.google.com/maps/place/נחל+קישון/@1,1,3z/data=!3d32.8!4d35.04", {
      places: { configured: () => true, byText, byId: vi.fn() },
      existing: noExisting,
    });
    expect(out).toMatchObject({ name: "נחל קישון", latitude: 32.8, longitude: 35.04, exact: true });
    expect(byText).not.toHaveBeenCalled();
  });

  it("asks Google for the pin when the link has only a name, and keeps the Hebrew name", async () => {
    const byText = vi.fn().mockResolvedValue({ placeId: "ChIJx", name: "White Falls", latitude: 33.1, longitude: 35.6, address: "ישראל" });
    const out = await resolvePlaceLink("https://www.google.com/maps?q=מפלים+לבנים", {
      places: { configured: () => true, byText, byId: vi.fn() },
      existing: noExisting,
    });
    expect(out).toMatchObject({ name: "מפלים לבנים", latitude: 33.1, longitude: 35.6, exact: true, googlePlaceId: "ChIJx" });
  });

  it("uses the share text as the name, and keeps going when Google fails", async () => {
    const byText = vi.fn().mockRejectedValue(new Error("quota"));
    const out = await resolvePlaceLink("דניה\nhttps://maps.app.goo.gl/x", {
      expand: async () => "https://www.google.com/maps/@32.79,35.0,15z",
      places: { configured: () => true, byText, byId: vi.fn() },
      existing: noExisting,
    });
    expect(out).toMatchObject({ name: "דניה", latitude: 32.79, exact: false });
  });

  it("searches Google for a plain name (no link)", async () => {
    const byText = vi.fn().mockResolvedValue({ placeId: "ChIJk", name: "נחל קישון", latitude: 32.8, longitude: 35.05, address: null });
    const out = await resolvePlaceLink("  נחל   קישון ", { places: { configured: () => true, byText, byId: vi.fn() }, existing: noExisting });
    expect(byText).toHaveBeenCalledWith("נחל קישון");
    expect(out).toMatchObject({ name: "נחל קישון", latitude: 32.8, googlePlaceId: "ChIJk" });

    const none = { configured: () => true, byText: vi.fn().mockResolvedValue(null), byId: vi.fn() };
    await expect(resolvePlaceLink("אין כזה", { places: none, existing: noExisting })).rejects.toMatchObject({ code: "not_found" });
  });

  it("takes plain coordinates without Google, and reports a Google failure clearly", async () => {
    const byText = vi.fn().mockRejectedValue(new Error("403"));
    const places = { configured: () => true, byText, byId: vi.fn() };
    await expect(resolvePlaceLink("32.7668, 34.983", { places, existing: noExisting }))
      .resolves.toMatchObject({ name: null, latitude: 32.7668, longitude: 34.983 });
    expect(byText).not.toHaveBeenCalled();
    await expect(resolvePlaceLink("נחל", { places, existing: noExisting })).rejects.toMatchObject({ code: "search_unavailable" });
  });

  it("fails clearly", async () => {
    await expect(resolvePlaceLink("hello", { places: noGoogle, existing: noExisting })).rejects.toMatchObject({ code: "not_a_link" });
    await expect(resolvePlaceLink("https://example.com/x", { places: noGoogle, existing: noExisting })).rejects.toMatchObject({ code: "not_google_maps" });
    await expect(resolvePlaceLink("https://www.google.com/maps?q=somewhere", { places: noGoogle, existing: noExisting }))
      .rejects.toBeInstanceOf(ResolveError);
  });
});
