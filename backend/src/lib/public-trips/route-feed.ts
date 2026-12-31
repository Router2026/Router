// Every public route, read once and kept for 30 s (feed-cache.ts), for the search, the completions and
// the AI search; and what people search for.

import { rawDb } from "@/lib/db/raw-client";
import { getCachedFeed, setCachedFeed } from "./feed-cache";
import { getPublicTrips, MAX_PUBLIC_ROUTES, type PublicTrip } from "./public-trips-service";
import { parseQuery, queryTopics, routeTopics, searchRoutes } from "./route-search";

let loading: Promise<PublicTrip[]> | null = null;

export async function allPublicRoutes(): Promise<PublicTrip[]> {
  const cached = getCachedFeed<PublicTrip[]>("all");
  if (cached) return cached;
  // One read at a time: several people opening the page together wait for the same one.
  loading ??= getPublicTrips({ limit: MAX_PUBLIC_ROUTES })
    .then((trips) => { setCachedFeed("all", trips); return trips; })
    .finally(() => { loading = null; });
  return loading;
}

/** Counts the known topics of a search that found something. Never throws, and never keeps the text. */
export async function countSearch(text: string): Promise<void> {
  const topics = queryTopics(parseQuery(text));
  if (!topics.length) return;
  try {
    await rawDb.query(
      `INSERT INTO route_search_topics (topic, searches) SELECT t, 1 FROM unnest($1::text[]) AS t
       ON CONFLICT (topic) DO UPDATE SET searches = route_search_topics.searches + 1`, [topics]);
  } catch (err) { console.error("[route-search] counting failed", err); }
}

const SHOWN = 8;
/** Fewer searches than this and "popular" would mean one person. */
const MIN_SEARCHES = 5;

/**
 * What to offer before anything is typed. `popular` are real searches that find routes today; until
 * there are enough of those, `topics` are what the published routes are about.
 */
export async function popularSearches(): Promise<{ popular: string[]; topics: string[] }> {
  const all = await allPublicRoutes();
  const { rows } = await rawDb.query<{ topic: string }>(
    `SELECT topic FROM route_search_topics WHERE searches >= $1 ORDER BY searches DESC, topic LIMIT 20`, [MIN_SEARCHES]);
  const popular = rows.map((r) => r.topic).filter((q) => searchRoutes(all, { q, limit: 1, offset: 0 }).total > 0).slice(0, SHOWN);
  const topics = routeTopics(all).map((t) => t.topic).filter((t) => !popular.includes(t)).slice(0, SHOWN - popular.length);
  return { popular, topics };
}
