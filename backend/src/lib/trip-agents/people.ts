// Who is coming, and what that means for every agent: which places are out, which go first, and what
// must be said because our data can't confirm it. Plain code, so nothing depends on a model's goodwill.

import { z } from "zod";
import { haversineMeters } from "@/lib/ai-route/sequence";
import { normalizeName } from "@/lib/locations/suggest";
import type { TripIntent } from "./intent-agent";
import { withoutColdWater } from "./season";
import type { PoiCandidate } from "./types";

export const PeopleSchema = z.object({
  group: z.enum(["solo", "couple", "family", "friends"]).nullable(),
  small_kids: z.boolean(),
  stroller: z.boolean(),
  elderly: z.boolean(),
  wheelchair: z.boolean(),
  dog: z.boolean(),
  kosher: z.boolean(),
  /** Shekels for the whole day, when the user gave a number. */
  budget: z.number().int().min(0).max(100_000).nullable(),
  /** "בזול", "בלי לשלם", or a budget. */
  cheap: z.boolean(),
});
export type People = z.infer<typeof PeopleSchema>;

export const NOBODY: People = { group: null, small_kids: false, stroller: false, elderly: false, wheelchair: false, dog: false, kosher: false, budget: null, cheap: false };

/** A walk longer than this is too much for small kids, grandparents or a stroller. */
const MAX_GENTLE_WALK = 180;

export const needsGentle = (p: People | undefined) => !!p && (p.small_kids || p.stroller || p.elderly || p.wheelchair);
export const needsAccess = (p: People | undefined) => !!p && (p.stroller || p.wheelchair);

/** Hebrew, for the recap: "עם ילדים קטנים, עגלה וכלב". Empty when nothing was said. */
export function peopleText(p: People): string {
  const who = [
    p.small_kids ? "ילדים קטנים" : p.group === "family" ? "המשפחה" : "",
    p.group === "friends" ? "חברים" : "", p.elderly ? "אנשים מבוגרים" : "",
    p.stroller ? "עגלה" : "", p.wheelchair ? "כיסא גלגלים" : "", p.dog ? "כלב" : "",
  ].filter(Boolean);
  if (!who.length) return p.group === "couple" ? "בזוג" : p.group === "solo" ? "לבד" : "";
  return `עם ${who.length > 1 ? `${who.slice(0, -1).join(", ")} ו${who.at(-1)}` : who[0]}`;
}

/** The same for the models' prompts. */
export function peopleFacts(p: People | undefined): string[] {
  if (!p) return [];
  return [
    p.small_kids && "small children: short, easy visits",
    p.stroller && "a stroller: needs accessible places",
    p.wheelchair && "a wheelchair: needs accessible places",
    p.elderly && "elderly people: easy, little walking",
    p.dog && "a dog",
    p.kosher && "food must be kosher",
    p.budget !== null && `budget ${p.budget} shekels for the day`,
    p.budget === null && p.cheap && "wants it cheap or free",
  ].filter((x): x is string => !!x);
}

const NEAR_SAME_M = 120;
const SAME_NAME_M = 1500;

/** One place in two rows (the catalogue was imported from several sources), or a stop and its double. */
export function samePlace(a: Pick<PoiCandidate, "id" | "name" | "lat" | "lng">, b: Pick<PoiCandidate, "id" | "name" | "lat" | "lng">): boolean {
  if (a.id === b.id) return true;
  const meters = haversineMeters(a, b);
  if (meters < NEAR_SAME_M) return true;
  return meters < SAME_NAME_M && normalizeName(a.name) === normalizeName(b.name);
}

/** Said no to: by id, or by name for places that aren't in `locations`. */
export function isAvoided(p: Pick<PoiCandidate, "id" | "name"> & { category?: string }, avoid: TripIntent["avoid"]): boolean {
  if (!avoid) return false;
  return avoid.ids.includes(p.id) || (!!p.category && !!avoid.categories?.includes(p.category)) || avoid.names.some((n) => normalizeName(n) === normalizeName(p.name));
}

/**
 * The places these people can use, best for them first. Places the user refused never come back;
 * places that don't suit the travellers are out; the same place isn't offered twice; and what the user
 * already planned before goes only when there is enough that is new.
 */
export function suitPeople(places: PoiCandidate[], intent: TripIntent, enough = intent.max_stops + 2): PoiCandidate[] {
  const gentle = needsGentle(intent.people);
  const kept: PoiCandidate[] = [];
  for (const p of places) {
    if (isAvoided(p, intent.avoid)) continue;
    if (gentle && (p.difficulty === "מאתגר" || (p.durationMinutes ?? 0) > MAX_GENTLE_WALK)) continue;
    if (kept.some((k) => samePlace(k, p))) continue;
    kept.push(p);
  }
  // In winter springs and pools are left out, unless the user asked for water.
  let out = withoutColdWater(kept, intent);
  if (needsAccess(intent.people) || intent.needs_accessible) {
    const open = out.filter((p) => p.accessible);
    out = open.length >= enough ? open : [...open, ...out.filter((p) => !p.accessible)];
  }
  const seen = new Set(intent.seen ?? []);
  if (seen.size) {
    const fresh = out.filter((p) => !seen.has(p.id));
    out = fresh.length >= enough ? fresh : [...fresh, ...out.filter((p) => seen.has(p.id))];
  }
  return out;
}
