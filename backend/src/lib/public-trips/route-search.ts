// Search over the community routes. People write a direction ("מפלים בגולן לזוג"), not a phrase from a
// title, so the text is read into what it asks for (who, how hard, how long, what, where) and every
// public route is scored against each part. All public routes fit in memory, and the list is cached.

import { haversineMeters } from "@/lib/ai-route/sequence";
import { normalizeName } from "@/lib/locations/suggest";
import { normalizeDifficulty, normalizeGroup } from "@/lib/routes/route-details";
import { detectRegions, REGION_ALIASES } from "@/lib/search/regions";
import type { PublicTrip } from "./public-trips-service";

// ── What the words mean ─────────────────────────────────────────────────────

const AUDIENCE: Record<string, string[]> = {
  "זוג": ["זוג", "זוגי", "זוגית", "זוגות", "רומנטי", "רומנטית", "couple", "couples", "romantic"],
  "משפחה": ["משפחה", "משפחות", "משפחתי", "משפחתית", "ילדים", "ילד", "family", "families", "kids"],
  "חברים": ["חברים", "חברות", "חברה", "חבורה", "friends"],
  "יחיד": ["יחיד", "לבד", "סולו", "solo", "alone"],
};
const DIFFICULTY: Record<string, string[]> = {
  "קל": ["קל", "קלה", "קלים", "קלות", "קליל", "קלילה", "easy"],
  "בינוני": ["בינוני", "בינונית", "moderate"],
  "קשה": ["קשה", "קשים", "קשות", "hard"],
  "מאתגר": ["מאתגר", "מאתגרת", "מאתגרים", "אתגרי", "אתגר", "challenging"],
};
/** A topic: the words for it, the style that is about it, and place categories that are it. */
const TOPICS: Record<string, { words: string[]; styles?: string[]; categories?: string[] }> = {
  "מפלים": { words: ["מפל", "מפלים", "waterfall", "waterfalls"] },
  "מעיינות": { words: ["מעיין", "מעיינות", "עין", "עינות", "spring", "springs"], categories: ["מעיין"] },
  "מים": { words: ["מים", "רחצה", "שכשוך", "בריכה", "בריכות", "נחל", "נחלים", "water", "stream"], styles: ["מים"], categories: ["מעיין", "מים", "נחל"] },
  "חופים": { words: ["חוף", "חופים", "ים", "beach", "beaches"], styles: ["חופים", "חוף"], categories: ["חוף"] },
  "נוף": { words: ["נוף", "נופים", "תצפית", "תצפיות", "מצפה", "מצפור", "view", "views", "viewpoint"], styles: ["נוף", "צילום"], categories: ["מצפה", "נוף"] },
  "שקיעה": { words: ["שקיעה", "שקיעות", "sunset"], styles: ["שקיעה"] },
  "היסטוריה": { words: ["היסטוריה", "היסטורי", "היסטורית", "היסטוריים", "עתיקות", "ארכיאולוגיה", "ארכאולוגיה", "מבצר", "history"], styles: ["היסטוריה"], categories: ["אתר היסטורי", "היסטוריה"] },
  "טבע": { words: ["טבע", "שמורה", "שמורות", "nature"], styles: ["טבע"], categories: ["שמורת טבע", "טבע"] },
  "יער": { words: ["יער", "יערות", "חורש", "חורשה", "forest"], categories: ["יער"] },
  "הליכה": { words: ["הליכה", "רגלי", "רגלית", "hike", "hiking"], styles: ["מסלולים", "טיולים"], categories: ["מסלול"] },
  "גיאולוגיה": { words: ["גיאולוגיה", "גיאולוגי", "מכתש", "geology"], styles: ["גיאולוגיה"], categories: ["גיאולוגיה"] },
  "יין ואוכל": { words: ["יין", "יקב", "יקבים", "אוכל", "מסעדה", "wine", "winery", "food"], styles: ["יין ואוכל"] },
  "נגיש": { words: ["נגיש", "נגישה", "נגישים", "נגישות", "עגלה", "עגלות", "accessible"] },
  "מעגלי": { words: ["מעגלי", "מעגלית", "circular", "loop"] },
};
const SEASON_WORDS: Record<string, string> = {
  "אביב": "אביב", "קיץ": "קיץ", "סתיו": "סתיו", "חורף": "חורף", "חורפי": "חורף", "קיצי": "קיץ", "אביבי": "אביב",
};
export type DurationBucket = "short" | "half" | "full";
const STOPWORDS = new Set(("מסלול מסלולים טיול טיולים לטייל לטיול יום ימי של עם על את או גם יש בלי אני אנחנו רוצה רוצים מחפש מחפשת מחפשים " +
  "ליד באזור אזור איזור הכי טוב טובים יפה יפים מומלץ מומלצים כמה משהו מקום מקומות בסביבה איפה מה route routes trip trips in for with a the and near").split(" "));

const STYLE_ALIASES: Record<string, string[]> = { "נוף": ["צילום"], "מסלולים": ["טיולים"], "חופים": ["חוף"] };

// ── Text ────────────────────────────────────────────────────────────────────

const PREFIX = /^[והבלמשכ]/;
/** A word with up to two of its letters taken off the front, if they can be prefixes: "ולזוג" → ולזוג, לזוג, זוג. */
function forms(word: string): string[] {
  const out = [word];
  let w = word;
  for (let i = 0; i < 2 && w.length > 2 && PREFIX.test(w); i++) out.push(w = w.slice(1));
  return out;
}
const words = (s: string | null | undefined): string[] => (s ? normalizeName(s).split(" ").filter(Boolean) : []);

/**
 * The word itself, or a longer form of it ("בניאס" / "הבניאס", "כלנית" / "כלניות"). `typed` words may
 * carry prefixes; our own ("מים") are taken as they are, or the sea ("ים") would count as water.
 */
function sameWord(asked: string, have: string, typed: boolean): boolean {
  const a = typed ? forms(asked) : [asked], h = forms(have);
  if (h.includes(asked) || a.includes(have)) return true;
  const stem = (w: string) => w.replace(/(ים|ות|ית|ה|ת)$/, "");
  return a.some((x) => { const s = stem(x); return s.length >= 3 && h.some((y) => stem(y) === s); });
}
const hasWord = (asked: string, list: string[], typed = false) => list.some((w) => sameWord(asked, w, typed));

function facetOf<T>(word: string, table: Record<string, T>, wordsOf: (v: T) => string[]): string | null {
  const f = forms(word);
  for (const [key, v] of Object.entries(table)) if (wordsOf(v).some((w) => f.includes(w))) return key;
  return null;
}

// ── The query, understood ───────────────────────────────────────────────────

export interface ParsedQuery {
  regions: { slugs: string[]; matched: string[] };
  audience: string[];
  difficulty: string[];
  topics: string[];
  seasons: string[];
  duration: DurationBucket | null;
  /** Words with no known meaning: a name, a place, a creator. */
  words: string[];
}

export function parseQuery(raw: string): ParsedQuery {
  let text = raw.slice(0, 100);
  const regions = detectRegions(text);
  // "עין גדי" is a region here, not a spring.
  for (const m of regions.matched) text = text.replace(new RegExp(`\\S{0,3}${m.replace(/ /g, "\\s+")}`, "i"), " ");
  let duration: DurationBucket | null = null;
  text = text.replace(/חצי\s+יום|יום\s+(שלם|מלא)|יום\s+ארוך|שעתיים|שעה|קצר(ים|ה)?(?=\s|$)|half\s+day|full\s+day/i, (m) => {
    duration = /חצי|half/i.test(m) ? "half" : /יום|full/i.test(m) ? "full" : "short";
    return " ";
  });
  const q: ParsedQuery = { regions, audience: [], difficulty: [], topics: [], seasons: [], duration, words: [] };
  const add = (list: string[], v: string) => { if (!list.includes(v)) list.push(v); };
  for (const w of words(text)) {
    if (forms(w).some((f) => STOPWORDS.has(f))) continue;
    const audience = facetOf(w, AUDIENCE, (v) => v);
    const difficulty = facetOf(w, DIFFICULTY, (v) => v);
    const topic = facetOf(w, TOPICS, (v) => v.words);
    const season = facetOf(w, SEASON_WORDS as Record<string, string>, (v) => [v]) ?? SEASON_WORDS[w];
    if (audience) add(q.audience, audience);
    else if (difficulty) add(q.difficulty, difficulty);
    else if (season) add(q.seasons, SEASON_WORDS[season] ?? season);
    else if (topic) add(q.topics, topic);
    else if (w.length >= 2) add(q.words, w);
  }
  return q;
}

/** What was asked for, by the names the site uses: safe to count for "popular searches". */
export function queryTopics(q: ParsedQuery): string[] {
  return [...q.audience, ...q.topics, ...q.difficulty, ...(q.regions.matched.length === 1 ? q.regions.matched : [])].slice(0, 6);
}

// ── Scoring ─────────────────────────────────────────────────────────────────

const styleList = (t: PublicTrip) => (t.style ?? "").split(",").map((s) => s.trim()).filter(Boolean);

/** The words of a route, split once per search. */
interface Indexed { trip: PublicTrip; name: string[]; stops: string[]; region: string[]; creator: string[]; text: string[] }

function indexTrip(trip: PublicTrip): Indexed {
  return {
    trip,
    name: words(trip.title),
    stops: trip.locations.flatMap((s) => words(s.name)),
    region: [...words(trip.region), ...trip.locations.flatMap((s) => words(s.region_name))],
    creator: [...words(trip.creator_name), ...words(trip.creator_username)],
    text: words([trip.user_description, trip.description, trip.points_of_interest, trip.recommended_stops].filter(Boolean).join(" ")),
  };
}

function mentions(ix: Indexed, list: string[]): number {
  if (list.some((w) => hasWord(w, ix.name))) return 1;
  if (list.some((w) => hasWord(w, ix.stops))) return 1;
  return list.some((w) => hasWord(w, ix.text)) ? 0.6 : 0;
}

export function durationBucket(hours: number | undefined): DurationBucket | null {
  if (!hours) return null;
  return hours <= 2 ? "short" : hours <= 5 ? "half" : "full";
}

/** 0–1 for one part of the query. */
type Part = { weight: number; match: (ix: Indexed) => number };

function partsOf(q: ParsedQuery): Part[] {
  const parts: Part[] = [];
  for (const a of q.audience) {
    parts.push({ weight: 2, match: (ix) => (normalizeGroup(ix.trip.group_type) === a ? 1 : Math.min(0.6, mentions(ix, AUDIENCE[a]))) });
  }
  for (const d of q.difficulty) {
    parts.push({ weight: 2, match: (ix) => (normalizeDifficulty(ix.trip.difficulty) === d ? 1 : 0) });
  }
  if (q.duration) parts.push({ weight: 1.5, match: (ix) => (durationBucket(ix.trip.total_duration_hours) === q.duration ? 1 : 0) });
  for (const s of q.seasons) {
    parts.push({ weight: 1.5, match: (ix) => (ix.trip.best_seasons?.includes(s) ? 1 : mentions(ix, [s])) });
  }
  for (const key of q.topics) {
    const t = TOPICS[key];
    parts.push({
      weight: 2,
      match: (ix) => {
        if (key === "נגיש") return ix.trip.accessible === "all" ? 1 : ix.trip.accessible === "some" ? 0.6 : 0;
        if (key === "מעגלי") return ix.trip.is_circular ? 1 : mentions(ix, t.words);
        const byText = mentions(ix, t.words);
        const byStyle = t.styles?.some((s) => styleList(ix.trip).includes(s)) ? 0.9 : 0;
        const byPlace = t.categories && ix.trip.locations.some((l) => t.categories!.includes(l.category)) ? 0.7 : 0;
        // A waterfall is water, but a water route isn't a waterfall route.
        const near = key === "מפלים" && (styleList(ix.trip).includes("מים") || ix.trip.locations.some((l) => l.category === "נחל")) ? 0.3 : 0;
        return Math.max(byText, byStyle, byPlace, near);
      },
    });
  }
  for (const w of q.words) {
    parts.push({
      weight: 2,
      match: (ix) => hasWord(w, ix.name, true) ? 1 : hasWord(w, [...ix.stops, ...ix.region, ...ix.creator], true) ? 0.9 : hasWord(w, ix.text, true) ? 0.6 : 0,
    });
  }
  return parts;
}

function inRegion(ix: Indexed, regions: ParsedQuery["regions"]): number {
  if (ix.trip.region_slug && regions.slugs.includes(ix.trip.region_slug)) return 1;
  // A route saved without a region, or a town inside one ("צפת") that only a name mentions.
  return regions.matched.some((m) => words(m).every((w) => hasWord(w, [...ix.name, ...ix.stops, ...ix.region]))) ? 0.9 : 0;
}

/** At least this much of what was asked must be there. */
const MIN_MATCH = 0.5;

export function scoreTrips(trips: PublicTrip[], q: ParsedQuery): { trip: PublicTrip; score: number }[] {
  const parts = partsOf(q);
  const total = parts.reduce((s, p) => s + p.weight, 0);
  const needRegion = q.regions.slugs.length > 0;
  const out: { trip: PublicTrip; score: number; suits: boolean }[] = [];
  for (const trip of trips) {
    const ix = indexTrip(trip);
    const region = needRegion ? inRegion(ix, q.regions) : 0;
    if (needRegion && region === 0) continue;
    const got = total ? parts.reduce((s, p) => s + p.weight * p.match(ix), 0) / total : 1;
    if (got < MIN_MATCH) continue;
    // Votes only order routes that match equally well.
    const votes = Math.min(1, (trip.likes_count ?? 0) / 50 + ((trip.ratings_count ?? 0) > 0 ? (trip.average_rating ?? 0) / 10 : 0));
    const suits = q.audience.every((a) => normalizeGroup(trip.group_type) === a || mentions(ix, AUDIENCE[a]) > 0);
    out.push({ trip, score: got + region * 0.1 + votes * 0.02, suits });
  }
  // A couple's route isn't an answer to "משפחה קל", unless there is nothing for families.
  const right = out.some((r) => r.suits) ? out.filter((r) => r.suits) : out;
  return right.sort((a, b) => b.score - a.score || +new Date(b.trip.created_at) - +new Date(a.trip.created_at));
}

// ── Filters, order, page ────────────────────────────────────────────────────

export const ROUTE_SORTS = ["relevance", "new", "top", "rating", "duration", "near"] as const;
export type RouteSort = (typeof ROUTE_SORTS)[number];

export interface RouteSearchQuery {
  q?: string;
  region?: string;
  difficulty?: string;
  style?: string;
  group_type?: string;
  duration?: DurationBucket;
  /** The length of the route, km. */
  max_km?: number;
  /** The viewer's position, for "near" and for `within_km`. */
  from?: { lat: number; lng: number };
  /** Starts at most this far from the viewer. */
  within_km?: number;
  sort?: RouteSort;
  limit: number;
  offset: number;
}

export type FoundTrip = PublicTrip & { /** From the viewer to the first stop. */ distance_from_me_km?: number };

export interface RouteSearchResult {
  items: FoundTrip[];
  total: number;
  has_more: boolean;
  /** Nothing in the region that was asked for: these are the matches elsewhere. */
  relaxed: boolean;
  /** "אולי התכוונת ל…": a query that does find routes. Only when this one found none. */
  suggestion: string | null;
}

function kmFrom(from: { lat: number; lng: number }, trip: PublicTrip): number | undefined {
  const first = trip.locations.find((s) => s.latitude !== 0 || s.longitude !== 0);
  return first ? Math.round(haversineMeters(from, { lat: first.latitude, lng: first.longitude }) / 100) / 10 : undefined;
}

function passes(t: FoundTrip, f: RouteSearchQuery): boolean {
  if (f.region && t.region !== f.region && t.region_slug !== f.region) return false;
  if (f.difficulty && normalizeDifficulty(t.difficulty) !== normalizeDifficulty(f.difficulty)) return false;
  if (f.group_type && normalizeGroup(t.group_type) !== normalizeGroup(f.group_type)) return false;
  if (f.style && ![f.style, ...(STYLE_ALIASES[f.style] ?? [])].some((s) => styleList(t).includes(s))) return false;
  if (f.duration && durationBucket(t.total_duration_hours) !== f.duration) return false;
  if (f.max_km && !(t.total_distance_km && t.total_distance_km <= f.max_km)) return false;
  if (f.within_km && !(t.distance_from_me_km !== undefined && t.distance_from_me_km <= f.within_km)) return false;
  return true;
}

const newest = (a: PublicTrip, b: PublicTrip) => +new Date(b.created_at) - +new Date(a.created_at) || b.id - a.id;
/** A missing value always goes last. */
const byNumber = (get: (t: FoundTrip) => number | undefined, dir: 1 | -1) => (a: FoundTrip, b: FoundTrip) => {
  const x = get(a), y = get(b);
  if (x === undefined || y === undefined) return x === y ? newest(a, b) : x === undefined ? 1 : -1;
  return (x - y) * dir || newest(a, b);
};
const rated = (t: PublicTrip) => ((t.ratings_count ?? 0) > 0 ? t.average_rating : undefined);

const COMPARE: Record<Exclude<RouteSort, "relevance">, (a: FoundTrip, b: FoundTrip) => number> = {
  new: newest,
  top: (a, b) => (b.likes_count ?? 0) + b.saves_count - (a.likes_count ?? 0) - a.saves_count || b.views_count - a.views_count || newest(a, b),
  rating: (a, b) => byNumber(rated, -1)(a, b) || (b.ratings_count ?? 0) - (a.ratings_count ?? 0),
  duration: byNumber((t) => t.total_duration_hours, 1),
  near: byNumber((t) => t.distance_from_me_km, 1),
};

export function searchRoutes(all: PublicTrip[], f: RouteSearchQuery): RouteSearchResult {
  const pool: FoundTrip[] = (f.from ? all.map((t) => ({ ...t, distance_from_me_km: kmFrom(f.from!, t) })) : all).filter((t) => passes(t, f));
  const text = f.q?.trim() ?? "";
  let found = pool;
  let relaxed = false;
  let suggestion: string | null = null;
  if (text) {
    const q = parseQuery(text);
    found = scoreTrips(pool, q).map((r) => r.trip);
    if (!found.length && q.regions.slugs.length && partsOf(q).length) {
      found = scoreTrips(pool, { ...q, regions: { slugs: [], matched: [] } }).map((r) => r.trip);
      relaxed = found.length > 0;
    }
    if (!found.length) suggestion = didYouMean(text, all);
  }
  const sort = f.sort ?? (text ? "relevance" : "new");
  if (sort !== "relevance" && !(sort === "near" && !f.from)) found = [...found].sort(COMPARE[sort]);
  else if (!text) found = [...found].sort(newest);
  return {
    items: found.slice(f.offset, f.offset + f.limit),
    total: found.length,
    has_more: found.length > f.offset + f.limit,
    relaxed, suggestion,
  };
}

// ── Completion and correction ───────────────────────────────────────────────

/** Edit distance, given up on past `max`. Two letters swapped count as one mistake. */
export function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1);
    }
    before = prev;
    prev = row;
  }
  return prev[b.length];
}

/** Topics and regions that a public route really has, most routes first. */
export function routeTopics(all: PublicTrip[]): { topic: string; routes: number }[] {
  const counts = new Map<string, number>();
  const count = (k: string | undefined) => { if (k) counts.set(k, (counts.get(k) ?? 0) + 1); };
  for (const t of all) {
    count(normalizeGroup(t.group_type) ?? undefined);
    count(t.region);
    styleList(t).forEach(count);
  }
  return [...counts].map(([topic, routes]) => ({ topic, routes })).sort((a, b) => b.routes - a.routes || a.topic.localeCompare(b.topic, "he"));
}

export function didYouMean(text: string, all: PublicTrip[]): string | null {
  const vocabulary = new Set<string>();
  for (const table of [AUDIENCE, DIFFICULTY]) for (const list of Object.values(table)) list.forEach((w) => vocabulary.add(w));
  for (const t of Object.values(TOPICS)) t.words.forEach((w) => vocabulary.add(w));
  for (const list of Object.values(REGION_ALIASES)) for (const a of list) words(a).forEach((w) => vocabulary.add(w));
  for (const t of all) [t.title, t.creator_name, ...t.locations.map((s) => s.name)].forEach((s) => words(s).forEach((w) => vocabulary.add(w)));

  let changed = false;
  const fixed = words(text).map((w) => {
    if (forms(w).some((f) => vocabulary.has(f) || STOPWORDS.has(f))) return w;
    const max = w.length >= 6 ? 2 : 1;
    let best: string | null = null, bestDistance = max + 1;
    if (w.length >= 3) for (const f of forms(w)) for (const v of vocabulary) {
      if (v.length < 3 || f.length < 3) continue;
      const d = editDistance(f, v, max);
      if (d < bestDistance) { best = w.slice(0, w.length - f.length) + v; bestDistance = d; }
    }
    if (best) changed = true;
    return best ?? w;
  }).join(" ");
  if (!changed) return null;
  return scoreTrips(all, parseQuery(fixed)).length ? fixed : null;
}

export interface RouteSuggestion { type: "route" | "place" | "topic" | "creator"; text: string; route_id?: number }

/** Completions for what is being typed: topics and regions that have routes, routes, their stops and creators. */
export function suggestRoutes(all: PublicTrip[], typed: string, limit = 8): RouteSuggestion[] {
  const text = normalizeName(typed);
  if (text.length < 2 || typed.length > 60) return [];
  const starts = (s: string) => {
    const n = normalizeName(s);
    return n.startsWith(text) ? 2 : n.split(" ").some((w, i, list) => forms(w).some((f) => [f, ...list.slice(i + 1)].join(" ").startsWith(text))) ? 1 : 0;
  };
  const out: (RouteSuggestion & { rank: number })[] = [];
  const seen = new Set<string>();
  const add = (s: RouteSuggestion, bonus: number) => {
    const rank = starts(s.text);
    const key = `${s.type}:${normalizeName(s.text)}`;
    if (!rank || seen.has(key)) return;
    seen.add(key);
    out.push({ ...s, rank: rank * 10 + bonus });
  };
  routeTopics(all).forEach((t) => add({ type: "topic", text: t.topic }, 4));
  for (const t of all) add({ type: "route", text: t.title, route_id: t.id }, 3);
  for (const t of all) for (const s of t.locations) if (s.location_id) add({ type: "place", text: s.name }, 2);
  for (const t of all) add({ type: "creator", text: t.creator_name }, 1);
  return out.sort((a, b) => b.rank - a.rank || a.text.length - b.text.length).slice(0, limit).map(({ type, text, route_id }) => ({ type, text, ...(route_id ? { route_id } : {}) }));
}
