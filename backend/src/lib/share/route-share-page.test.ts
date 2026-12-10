import { describe, expect, it } from "vitest";
import { buildSharePage, isPreviewBot, PUBLIC_SITE_URL, renderSharePage, routePhotos } from "./route-share-page";

const route = {
  id: 90, name: "יום בכרמל", region: "חיפה והכרמל", total_duration_hours: 5.8, is_public: false,
  stops: [{ poi_name: "יער נשר", main_image: "https://media.example.com/a.jpg" }, { poi_name: "מסלול הצוק", main_image: null }],
};

describe("buildSharePage", () => {
  it("uses the route's name, facts and photo collage", () => {
    const p = buildSharePage(90, route);
    expect(p.title).toBe("יום בכרמל | ראוטר");
    expect(p.description).toBe("חיפה והכרמל · 2 עצירות · כ-6 שעות — יער נשר, מסלול הצוק");
    expect(p.image).toMatch(new RegExp(`^${PUBLIC_SITE_URL}/r/90/image\\?v=[0-9a-z]+$`));
    expect(p.url).toBe(`${PUBLIC_SITE_URL}/r/90`);
    expect(p.target).toBe("/TripDetail?id=90");
  });

  it("sends published routes to the community page; the cover only when no stop has a photo", () => {
    const p = buildSharePage(90, { ...route, stops: [{ poi_name: "יער נשר", main_image: null }], is_public: true, image_url: "/covers/x.jpg", user_description: "נוף מטורף" });
    expect(p.target).toBe("/trips/90");
    expect(p.image).toContain("/r/90/image?v=");
    expect(p.description.endsWith("נוף מטורף")).toBe(true);
  });

  it("changes the thumbnail URL when the photos change; no photos = site image", () => {
    const p = buildSharePage(90, route);
    const other = buildSharePage(90, { ...route, stops: [{ poi_name: "x", main_image: "https://media.example.com/b.jpg" }] });
    expect(other.image).not.toBe(p.image);
    expect(buildSharePage(90, { ...route, stops: [] }).image).toBe(`${PUBLIC_SITE_URL}/pwa-icon.jpg`);
  });

  it("picks up to 3 different stop photos, like the My Trips card", () => {
    const stops = ["a", "b", "a", null, "c", "d"].map(m => ({ poi_name: "x", main_image: m && `https://m/${m}.jpg` }));
    expect(routePhotos({ id: 1, name: "x", stops })).toEqual(["https://m/a.jpg", "https://m/b.jpg", "https://m/c.jpg"]);
    expect(routePhotos({ id: 1, name: "x", stops: [], image_url: "https://m/cover.jpg" })).toEqual(["https://m/cover.jpg"]);
  });

  it("shows nothing of a private route", () => {
    const p = buildSharePage(7, null);
    expect(p.title).toBe("מסלול טיול | ראוטר");
    expect(p.image).toBe(`${PUBLIC_SITE_URL}/pwa-icon.jpg`);
  });
});

describe("renderSharePage", () => {
  it("escapes text and the redirect", () => {
    const html = renderSharePage(buildSharePage(1, { id: 1, name: `"><script>alert(1)</script>` }));
    expect(html).not.toContain("<script>alert");
    expect(html).toContain('property="og:title" content="&quot;&gt;&lt;script&gt;');
    expect(html).toContain('location.replace("/TripDetail?id=1")');
  });
});

describe("isPreviewBot", () => {
  it("knows the link-preview crawlers", () => {
    expect(isPreviewBot("WhatsApp/2.23.20.0 A")).toBe(true);
    expect(isPreviewBot("facebookexternalhit/1.1")).toBe(true);
    expect(isPreviewBot("TelegramBot (like TwitterBot)")).toBe(true);
    expect(isPreviewBot(null)).toBe(true);
    expect(isPreviewBot("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1")).toBe(false);
  });
});
