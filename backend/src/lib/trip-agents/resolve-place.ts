// A place the user named → a real place. First Router's own catalogue, then OpenStreetMap (Nominatim,
// free). Never the model's memory: a place found in neither is reported as not found.

import { cacheGet, cacheSet } from "@/lib/cache/mem-cache";
import { normalizeName, suggestLocations } from "@/lib/locations/suggest";
import { validAnchor } from "./intent-agent";

const NOMINATIM_URL = "https://nominatim.openstreetmap.org/search";
const GEOCODE_TIMEOUT_MS = 4_000;
/** Nominatim's policy: one request a second. */
const GEOCODE_GAP_MS = 1_100;
const GEOCODE_CACHE_SECONDS = 24 * 3600;

export interface FoundPlace {
  name: string;
  lat: number;
  lng: number;
  /** null: on the map, but not one of Router's places. */
  locationId: number | null;
  category: string | null;
  /** Where it is, for telling similar names apart: the region, or the municipality on the map. */
  detail: string;
}
export interface PlaceSearch { found: FoundPlace | null; /** Other places with this name, when it isn't clear which. */ others: FoundPlace[] }

interface NominatimRow { lat: string; lon: string; name?: string; display_name: string; category?: string; class?: string; type?: string }

const OSM_CATEGORY: Record<string, string> = {
  spring: "מעיין", viewpoint: "מצפה", beach: "חוף", nature_reserve: "שמורת טבע", national_park: "שמורת טבע", archaeological_site: "אתר היסטורי",
  ruins: "אתר היסטורי", castle: "אתר היסטורי", museum: "אתר היסטורי", peak: "מצפה", wood: "יער", forest: "יער", water: "מים", waterfall: "נחל", stream: "נחל", river: "נחל",
  cave_entrance: "גיאולוגיה", cafe: "אוכל", restaurant: "אוכל",
};

let lastCall = 0;
async function politely(): Promise<void> {
  const wait = lastCall + GEOCODE_GAP_MS - Date.now();
  lastCall = Math.max(Date.now(), lastCall + GEOCODE_GAP_MS);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
}

/** On the map: the best match in Israel whose name really has the words asked for. Throws when the map can't be asked. */
export async function geocode(name: string, fetcher: typeof fetch = fetch): Promise<FoundPlace | null> {
  const wanted = normalizeName(name);
  if (!wanted) return null;
  const key = `geocode:${wanted}`;
  const kept = cacheGet<{ place: FoundPlace | null }>(key);
  if (kept) return kept.place;
  await politely();
  const params = new URLSearchParams({ q: name, format: "jsonv2", limit: "5", countrycodes: "il,ps", "accept-language": "he" });
  const res = await fetcher(`${NOMINATIM_URL}?${params}`, { headers: { "User-Agent": "trip-planner/1.0" }, signal: AbortSignal.timeout(GEOCODE_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`Nominatim HTTP ${res.status}`);
  const rows = (await res.json()) as NominatimRow[];
  const bare = (w: string) => w.replace(/^ה/, "");
  const words = wanted.split(" ").map(bare);
  const row = rows.find((r) => {
    const have = new Set(normalizeName(`${r.name ?? ""} ${r.display_name}`).split(" ").map(bare));
    return words.every((w) => have.has(w)) && validAnchor({ name, lat: Number(r.lat), lng: Number(r.lon) });
  });
  const parts = row?.display_name.split(",").map((p) => p.trim()) ?? [];
  const place: FoundPlace | null = row ? {
    name: row.name || parts[0], lat: Number(row.lat), lng: Number(row.lon), locationId: null,
    category: OSM_CATEGORY[row.type ?? ""] ?? null,
    // The council or the town says more than the nearest track.
    detail: parts.slice(1).find((p) => /^(?:מועצה|עיריית)/.test(p)) ?? parts.slice(1).filter((p) => !/^(ישראל|מחוז .*|נפת .*|\d{5,7})$/.test(p)).at(-1) ?? "",
  } : null;
  cacheSet(key, { place }, GEOCODE_CACHE_SECONDS);
  return place;
}

export interface ResolveDeps {
  suggest?: typeof suggestLocations;
  geocode?: (name: string) => Promise<FoundPlace | null>;
}

/** `region`: where the trip is, for choosing between places with the same name. */
export async function resolvePlace(name: string, region: string | undefined, deps: ResolveDeps = {}): Promise<PlaceSearch> {
  const wanted = normalizeName(name);
  const rows = await (deps.suggest ?? suggestLocations)(name, { region, limit: 4 }).catch((err) => { console.error("[resolve-place] catalogue", err); return []; });
  const matches = rows.map((r): FoundPlace => ({
    name: r.name, lat: Number(r.latitude), lng: Number(r.longitude), locationId: r.id, category: r.category, detail: r.region_name ?? "",
  })).filter((m) => Number.isFinite(m.lat) && Number.isFinite(m.lng));
  const exact = matches.filter((m) => normalizeName(m.name).replace(/^ה/, "") === wanted.replace(/^ה/, ""));
  if (exact.length) return { found: exact[0], others: [] };
  // Part of a longer name ("עין גדי" → "שמורת עין גדי"). One match is it; several are for the user to choose from.
  if (matches.length) return { found: matches[0], others: matches.slice(1) };
  const onMap = await (deps.geocode ?? geocode)(name).catch((err) => { console.error("[resolve-place] map", err); return null; });
  return { found: onMap, others: [] };
}
