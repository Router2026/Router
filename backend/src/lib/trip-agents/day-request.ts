// The form's hard rules → DayConstraints: pinned places from `locations` get their facts (category,
// shade, position) from the DB; a free name keeps the position the user gave and nothing else.

import type { ParsedRouteRequest, PinnedRequest } from "@/lib/ai-route/http";
import { sanitizeForPrompt } from "@/lib/ai-route/text";
import { getLocationById } from "@/lib/locations/location-service";
import type { DayConstraints, PinnedStop } from "./day-constraints";
import type { PoiCandidate } from "./types";

type Loader = (id: number) => Promise<Awaited<ReturnType<typeof getLocationById>>>;

/** A place the user named themselves. The negative id never matches a row in `locations`. */
function freePlace(p: PinnedRequest, index: number): PoiCandidate {
  return {
    id: -(index + 1), name: sanitizeForPrompt(p.name, 100), category: "עצירה אישית", regionName: null, lat: p.lat, lng: p.lng,
    durationMinutes: p.minutes, difficulty: null, hasWater: false, hasShade: false, accessible: false, rating: null,
    description: "", mainImage: null, sources: [],
  };
}

export async function resolveConstraints(rules: NonNullable<ParsedRouteRequest["rules"]>, load: Loader = getLocationById): Promise<DayConstraints> {
  const pinned = await Promise.all(rules.pinned.map(async (p, i): Promise<PinnedStop> => {
    const row = p.locationId ? await load(p.locationId) : null;
    const lat = Number(row?.latitude);
    const lng = Number(row?.longitude);
    const place: PoiCandidate = row && Number.isFinite(lat) && Number.isFinite(lng)
      ? {
        id: row.id, name: row.name, category: row.category, regionName: row.region_name ?? null, lat, lng,
        durationMinutes: p.minutes, difficulty: row.difficulty ?? null, hasWater: !!row.has_water, hasShade: !!row.has_shade,
        accessible: !!row.accessible, rating: null, description: sanitizeForPrompt(row.description), mainImage: row.main_image ?? null, sources: [],
      }
      : freePlace(p, i);
    return { key: p.key, place, start: p.start, minutes: p.minutes };
  }));
  return { pinned, minStops: rules.min, maxStops: rules.max, destination: rules.destination, originLabel: rules.originLabel };
}
