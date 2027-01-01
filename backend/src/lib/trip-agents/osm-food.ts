// Somewhere to eat or have coffee near the day's stops, from OpenStreetMap (Overpass, free). Router's
// own catalogue is nature places, so this is the only honest source: names, positions and the tags
// people wrote there. What isn't tagged (kosher, hours, prices) stays unknown.

import { haversineMeters } from "@/lib/ai-route/sequence";
import { sanitizeForPrompt } from "@/lib/ai-route/text";
import type { PoiCandidate } from "./types";

const OVERPASS_URLS = [process.env.OVERPASS_API_URL || "https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"];
const TIMEOUT_MS = 7_000;
const RADIUS_M = 7_000;
export const MAX_FOOD = 12;
/** Ids of these places within one answer. Never a row of `locations` (those are positive) nor a free pin (-1..-10). */
export const FOOD_ID_BASE = -2001;
export const FOOD_CATEGORY = "אוכל";
const COFFEE_MINUTES = 45;
const MEAL_MINUTES = 60;

/** The request mentions eating or drinking something. */
export const FOOD_WORDS = /קפה|מסעד|לאכול|אוכל|ארוחת|ארוחה|גלידה|פיצה|coffee|cafe|restaurant|lunch|\beat\b|food/i;

interface Element { lat?: number; lon?: number; center?: { lat: number; lon: number }; tags?: Record<string, string> }

export function toFood(elements: Element[], near: { lat: number; lng: number }[], kosherOnly: boolean): PoiCandidate[] {
  const seen = new Set<string>();
  return elements.flatMap((e) => {
    const t = e.tags ?? {};
    const lat = e.lat ?? e.center?.lat;
    const lng = e.lon ?? e.center?.lon;
    const name = t["name:he"] || t.name;
    if (!name || lat === undefined || lng === undefined || seen.has(name)) return [];
    const kosher = /^(yes|only)$/.test(t["diet:kosher"] ?? "");
    if (kosherOnly && !kosher) return [];
    seen.add(name);
    const cafe = t.amenity !== "restaurant";
    const facts = [cafe ? "בית קפה" : "מסעדה", kosher ? "מסומן ככשר" : "", t.opening_hours ? `שעות: ${t.opening_hours}` : ""].filter(Boolean);
    return [{ place: { name, lat, lng, cafe, facts, accessible: t.wheelchair === "yes" }, meters: Math.min(...near.map((p) => haversineMeters(p, { lat, lng }))) }];
  }).sort((a, b) => a.meters - b.meters).slice(0, MAX_FOOD).map(({ place: p }, i): PoiCandidate => ({
    id: FOOD_ID_BASE - i, name: sanitizeForPrompt(p.name, 80), category: FOOD_CATEGORY, regionName: null, lat: p.lat, lng: p.lng,
    durationMinutes: p.cafe ? COFFEE_MINUTES : MEAL_MINUTES, difficulty: null, hasWater: false, hasShade: false, accessible: p.accessible,
    rating: null, description: `${p.facts.join(", ")} (לפי OpenStreetMap)`, mainImage: null, sources: [],
  }));
}

/** From the hours people wrote on the map (`toFood` puts them in the description). Unknown = no. */
export const opensOnSaturday = (about: string) => /24\/7|Mo-Su|Su-Sa|Sa-Su|\bSa\b(?![^;]*\boff\b)/.test(about);

/** Nearest first; empty when there is none or the map can't be asked. */
export async function foodNear(points: { lat: number; lng: number }[], kosherOnly = false, fetcher: typeof fetch = fetch): Promise<PoiCandidate[]> {
  if (!points.length) return [];
  const around = points.slice(0, 6).map((p) => `nwr["amenity"~"^(cafe|restaurant)$"]["name"](around:${RADIUS_M},${p.lat.toFixed(4)},${p.lng.toFixed(4)});`).join("");
  const body = `[out:json][timeout:6];(${around});out center tags 120;`;
  for (const url of OVERPASS_URLS) {
    try {
      const res = await fetcher(url, {
        method: "POST", body: new URLSearchParams({ data: body }), headers: { "User-Agent": "trip-planner/1.0" }, signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`Overpass HTTP ${res.status}`);
      const json = (await res.json()) as { elements?: Element[] };
      return toFood(json.elements ?? [], points, kosherOnly);
    } catch (err) {
      console.error("[osm-food] asking the map failed", err);
    }
  }
  return [];
}
