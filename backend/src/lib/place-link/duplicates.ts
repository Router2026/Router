// "Does this place already exist?" for the add-a-place form.
//
// Candidates come from the DB by distance (3 km around the point) and by Google place id; the
// decision is made here, so it is easy to test:
//   same Google place id, within 3 km        → certain (stored ids are sometimes wrong)
//   within 150 m                             → likely (whatever the name)
//   similar name within 3 km                 → likely
//   anything else within 1 km                → nearby (shown, not a warning)
// Pending community submissions are checked too, so two people do not submit the same place.

import { rawDb } from "@/lib/db/raw-client";
import { distanceMeters } from "@/lib/google-places/places-service";

export type MatchLevel = "certain" | "likely" | "nearby";

export interface ExistingPlace {
  /** locations.id, or community_pois.id when kind is "pending". */
  id: number;
  kind: "place" | "pending";
  name: string;
  distanceM: number;
  level: MatchLevel;
}

export interface Candidate {
  id: number;
  kind: "place" | "pending";
  name: string;
  latitude: number;
  longitude: number;
  googlePlaceId: string | null;
}

const SAME_SPOT_M = 150;
const SIMILAR_NAME_M = 3000;
const NEARBY_M = 1000;
const MAX_RESULTS = 5;

/** Words that say what kind of place it is, not which one: "נחל קישון" and "קישון" are the same. */
const GENERIC = new Set([
  "נחל", "עין", "מעיין", "מעין", "חוף", "שמורת", "שמורה", "טבע", "גן", "לאומי", "הר", "מצפה", "תצפית",
  "פארק", "מפל", "מפלי", "מפלים", "בריכת", "בריכות", "אתר", "חורבת", "מערת", "מערה", "יער", "אגם",
  "the", "park", "national", "nature", "reserve", "spring", "beach", "falls", "waterfall", "mount", "lake",
]);

/** Lower case, no niqqud, quotes or punctuation; "נחל הקישון" → ["נחל", "קישון"]. */
export function nameTokens(name: string): string[] {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replaceAll(/[֑-ׇ]/g, "")
    .replaceAll(/["'״׳`]/g, "")
    .replaceAll(/[^\p{L}\p{N}]+/gu, " ")
    .split(" ")
    .filter(Boolean)
    // A leading ה (the) is dropped from longer words: הקישון = קישון.
    .map(t => (/^ה[א-ת]{3,}$/.test(t) ? t.slice(1) : t));
}

/** Two names refer to the same place: their distinctive words overlap enough. */
export function similarNames(a: string, b: string): boolean {
  const ta = nameTokens(a);
  const tb = nameTokens(b);
  if (!ta.length || !tb.length) return false;
  // When a name is only generic words ("חוף הים"), compare all of it.
  const core = (t: string[]) => {
    const c = t.filter(w => !GENERIC.has(w));
    return new Set(c.length ? c : t);
  };
  const ca = core(ta);
  const cb = core(tb);
  const shared = [...ca].filter(w => cb.has(w)).length;
  return shared > 0 && shared / Math.min(ca.size, cb.size) >= 0.5 && shared / Math.max(ca.size, cb.size) >= 0.34;
}

export function classifyCandidates(
  point: { latitude: number; longitude: number },
  name: string | null,
  placeId: string | null,
  candidates: readonly Candidate[],
): ExistingPlace[] {
  const rank: Record<MatchLevel, number> = { certain: 0, likely: 1, nearby: 2 };
  const seen = new Set<string>();
  const out: ExistingPlace[] = [];
  for (const c of candidates) {
    const key = `${c.kind}:${c.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const distanceM = Math.round(distanceMeters(point.latitude, point.longitude, c.latitude, c.longitude));
    let level: MatchLevel | null = null;
    // Stored Google ids are sometimes wrong matches (see places-service): a far one is not trusted.
    if (placeId && c.googlePlaceId === placeId && distanceM <= SIMILAR_NAME_M) level = "certain";
    else if (distanceM <= SAME_SPOT_M) level = "likely";
    else if (name && distanceM <= SIMILAR_NAME_M && similarNames(name, c.name)) level = "likely";
    else if (distanceM <= NEARBY_M) level = "nearby";
    if (level) out.push({ id: c.id, kind: c.kind, name: c.name, distanceM, level });
  }
  return out
    .sort((a, b) => rank[a.level] - rank[b.level] || a.distanceM - b.distanceM)
    .slice(0, MAX_RESULTS);
}

/** Places and pending submissions that may be the same as the one being added. */
export async function findExistingPlaces(
  point: { latitude: number; longitude: number },
  name: string | null,
  placeId: string | null,
): Promise<ExistingPlace[]> {
  const { latitude, longitude } = point;
  // ~3 km box for community_pois, which have no geom column.
  const dLat = SIMILAR_NAME_M / 111_000;
  const dLng = SIMILAR_NAME_M / (111_000 * Math.cos((latitude * Math.PI) / 180));

  const [places, pending] = await Promise.all([
    rawDb.query<{ id: number; name: string; latitude: string; longitude: string; google_place_id: string | null }>(
      `SELECT id, name, latitude, longitude, google_place_id
       FROM   locations
       WHERE  ST_DWithin(geom::geography, ST_SetSRID(ST_MakePoint($2, $1), 4326)::geography, $3)
          OR  ($4::text IS NOT NULL AND google_place_id = $4)
       ORDER  BY ($4::text IS NOT NULL AND google_place_id = $4) DESC,
                 geom::geography <->ST_SetSRID(ST_MakePoint($2, $1), 4326)::geography
       LIMIT  80`,
      [latitude, longitude, SIMILAR_NAME_M, placeId],
    ),
    rawDb.query<{ id: number; name: string; latitude: string; longitude: string }>(
      `SELECT id, name, latitude, longitude
       FROM   community_pois
       WHERE  status = 'pending'
         AND  latitude  BETWEEN $1 AND $2
         AND  longitude BETWEEN $3 AND $4
       LIMIT  40`,
      [latitude - dLat, latitude + dLat, longitude - dLng, longitude + dLng],
    ),
  ]);

  const candidates: Candidate[] = [
    ...places.rows.map(r => ({
      id: r.id, kind: "place" as const, name: r.name,
      latitude: Number(r.latitude), longitude: Number(r.longitude), googlePlaceId: r.google_place_id,
    })),
    ...pending.rows.map(r => ({
      id: r.id, kind: "pending" as const, name: r.name,
      latitude: Number(r.latitude), longitude: Number(r.longitude), googlePlaceId: null,
    })),
  ];
  return classifyCandidates(point, name, placeId, candidates);
}
