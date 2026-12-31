import { withinBudget } from "@/lib/ai-credits/spend";
import { rawDb } from "@/lib/db/raw-client";
import { cacheGet, cacheSet } from "@/lib/cache/mem-cache";
import {
  EMBEDDING_DIMENSIONS,
  EMBEDDING_MODEL,
  getEmbeddingProvider,
  normalizeQuery,
  toPgVector,
  type EmbeddingProvider,
} from "@/lib/embeddings";
import { rowToLocationSlim, type LocationWithDistance } from "@/lib/locations/location-service";
import { normalizeName } from "@/lib/ai-route/text";
import {
  buildHybridSql,
  buildKnownWordsSql,
  buildNameSql,
  MAX_VECTOR_DISTANCE,
  NAME_TIER,
  significantNameWords,
  UNKNOWN_WORDS_MAX_VECTOR_DISTANCE,
  type AttributeMode,
} from "./hybrid";
import { detectAttributes, type AttributeKey } from "./attributes";
import { detectRegions } from "./regions";
import { CATEGORY_ALIASES, DIFFICULTY_ALIASES, withAliases } from "@/lib/locations/aliases";
import { GroqQueryTranslator, needsTranslation, type QueryTranslator } from "./translate";

/** User-facing latency budget per external call; on timeout we degrade, never fail. */
export const TRANSLATE_TIMEOUT_MS = 1500;
export const EMBED_TIMEOUT_MS = 1500;
const QUERY_CACHE_TTL_S = 24 * 60 * 60; // translations / query vectors are deterministic enough
const RESULT_CACHE_TTL_S = 5 * 60;
export const MAX_SEARCH_LIMIT = 50;
const DEDUPE_HEADROOM = 10;
/** Chosen by npm run search:eval (boost vs filter). */
export const ATTRIBUTE_MODE: AttributeMode = "boost";

export interface SearchInput {
  q: string;
  regions?: string[];
  categories?: string[];
  difficulties?: string[];
  /** Filter chips (has_water / has_shade / accessible) — hard filters. */
  requiredAttributes?: AttributeKey[];
  near?: { lat: number; lng: number; radiusM?: number } | null;
  /** Route planning only: skip places with unverified coordinates (migration 0010). */
  verifiedCoordsOnly?: boolean;
  limit?: number;
}

export type SearchResultItem = LocationWithDistance & { score: number };

export interface SearchOutput {
  results: SearchResultItem[];
  meta: {
    query: string;
    /** The text actually used for matching (Hebrew translation when one was made). */
    searchedAs: string;
    translated: boolean;
    boostedRegions: string[];
    /** Structured attributes detected in the query (accessible, shade, water, challenging). */
    attributes: AttributeKey[];
    /**
     * "name" = the query names places (matched by name only, no embedding call);
     * "hybrid" = full-text + semantic; "fts" = semantic unavailable, full-text only.
     */
    mode: "name" | "hybrid" | "fts";
  };
}

export interface SearchDeps {
  db: { query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }> };
  embedder: EmbeddingProvider;
  translator: QueryTranslator;
  cache: { get<T>(key: string): T | null; set<T>(key: string, value: T, ttlS: number): void };
}

/** Upper estimates for the daily cap: text-embedding-3-small, and a ~700-token translation with 400 out. */
const EMBED_USD_PER_MTOK = 0.02;
const TRANSLATE_MAX_USD = 0.0005;

let defaultDeps: SearchDeps | null = null;
function getDefaultDeps(): SearchDeps {
  const translator = new GroqQueryTranslator();
  defaultDeps ??= {
    db: rawDb,
    // Lazy: the provider constructor throws without OPENAI_API_KEY. Deferring it into
    // embed() puts that failure inside embedQuery's try → full-text fallback, not a 500.
    embedder: {
      model: EMBEDDING_MODEL,
      dimensions: EMBEDDING_DIMENSIONS,
      // Inside the site's daily AI cap; past it embedQuery falls back to full-text search.
      embed: (texts, opts) => withinBudget((texts.join("").length * EMBED_USD_PER_MTOK) / 1_000_000, () => getEmbeddingProvider().embed(texts, opts)),
    },
    translator: { toHebrew: (q, opts) => withinBudget(TRANSLATE_MAX_USD, () => translator.toHebrew(q, opts)).catch(() => null) },
    cache: { get: cacheGet, set: cacheSet },
  };
  return defaultDeps;
}

export async function searchLocations(rawInput: SearchInput, deps: SearchDeps = getDefaultDeps()): Promise<SearchOutput> {
  // "היסטוריה" filters the same places as "אתר היסטורי".
  const input: SearchInput = {
    ...rawInput,
    categories: rawInput.categories?.length ? withAliases(rawInput.categories, CATEGORY_ALIASES) : rawInput.categories,
    difficulties: rawInput.difficulties?.length ? withAliases(rawInput.difficulties, DIFFICULTY_ALIASES) : rawInput.difficulties,
  };
  const query = normalizeQuery(input.q);
  if (!query) throw new Error("searchLocations: empty query");
  const limit = Math.min(Math.max(input.limit ?? 20, 1), MAX_SEARCH_LIMIT);

  // Normalize optional fields so `undefined` and `null` / `[]` share one cache entry.
  const resultKey = `search:v2:${JSON.stringify({
    query,
    r: input.regions?.length ? input.regions : null,
    c: input.categories?.length ? input.categories : null,
    d: input.difficulties?.length ? input.difficulties : null,
    a: input.requiredAttributes?.length ? [...input.requiredAttributes].sort() : null,
    n: input.near ?? null,
    v: input.verifiedCoordsOnly ? 1 : 0,
    limit,
  })}`;
  const cached = deps.cache.get<SearchOutput>(resultKey);
  if (cached) return cached;

  // Region names in the original query (works for both languages).
  const { slugs: boostedRegions } = detectRegions(query);

  // 1. Translate non-Hebrew queries (content is Hebrew).
  let searchedAs = query;
  let translated = false;
  if (needsTranslation(query)) {
    const trKey = `search:tr:${query.toLowerCase()}`;
    let hebrew = deps.cache.get<string>(trKey);
    if (!hebrew) {
      hebrew = await deps.translator.toHebrew(query, { timeoutMs: TRANSLATE_TIMEOUT_MS });
      if (hebrew) deps.cache.set(trKey, hebrew, QUERY_CACHE_TTL_S);
    }
    if (hebrew) {
      searchedAs = hebrew;
      translated = true;
    }
  }

  // 2. Name search first. When the query names places ("עין גדי"), those are the answer:
  //    semantic neighbours ("עין משמר", "עין נמר") would only bury them, and skipping the
  //    embedding call makes these searches fast.
  const named = await searchByName(searchedAs, boostedRegions, input, limit, deps);
  if (named) {
    const output: SearchOutput = {
      results: toResults(named, limit),
      meta: { query, searchedAs, translated, boostedRegions, attributes: [], mode: "name" },
    };
    deps.cache.set(resultKey, output, RESULT_CACHE_TTL_S);
    return output;
  }

  // 3. Does the query use any word the catalogue knows? Gibberish doesn't; for it only a very
  //    close semantic match may come back (in practice: nothing), instead of the 50 nearest.
  const attributes = detectAttributes(query, translated ? searchedAs : null);
  const knownWords = attributes.length > 0 || boostedRegions.length > 0 || (await hasKnownWords(searchedAs, deps));

  // 4. Embed the query; on failure fall back to full-text only.
  const vector = await embedQuery(searchedAs, deps);

  // 5. Fused retrieval.
  const { sql, params } = buildHybridSql({
    ftsText: searchedAs,
    vector,
    boostRegionSlugs: boostedRegions,
    attributes,
    attributeMode: ATTRIBUTE_MODE,
    regions: input.regions,
    categories: input.categories,
    difficulties: input.difficulties,
    requiredAttributes: input.requiredAttributes,
    near: input.near,
    verifiedCoordsOnly: input.verifiedCoordsOnly,
    maxVectorDistance: knownWords ? MAX_VECTOR_DISTANCE : UNKNOWN_WORDS_MAX_VECTOR_DISTANCE,
    // Over-fetch so duplicates removed below don't leave the page short.
    limit: limit + DEDUPE_HEADROOM,
  });
  const { rows } = await deps.db.query<Record<string, unknown>>(sql, params);

  const results = toResults(rows, limit);

  const output: SearchOutput = {
    results,
    meta: { query, searchedAs, translated, boostedRegions, attributes, mode: vector ? "hybrid" : "fts" },
  };
  // Don't cache degraded results — the next request should retry the semantic path.
  if (vector) deps.cache.set(resultKey, output, RESULT_CACHE_TTL_S);
  return output;
}

async function hasKnownWords(text: string, deps: SearchDeps): Promise<boolean> {
  const q = buildKnownWordsSql(text);
  if (!q) return false;
  const { rows } = await deps.db.query(q.sql, q.params);
  return rows.length > 0;
}

/** Up to this many significant words, one whole-word name hit is enough to treat the query as a name. */
const SHORT_NAME_QUERY_WORDS = 2;

/**
 * Rows when the query names places, else null (→ semantic search). A strong hit (exact, prefix or
 * the whole phrase) always counts; whole-word hits only for short queries, so a sentence like
 * "מקום לטבול עם ילדים" is not reduced to places whose name contains "ילדים".
 */
async function searchByName(
  text: string,
  boostRegionSlugs: string[],
  input: SearchInput,
  limit: number,
  deps: SearchDeps,
): Promise<Record<string, unknown>[] | null> {
  const { sql, params } = buildNameSql({
    ftsText: text,
    boostRegionSlugs,
    regions: input.regions,
    categories: input.categories,
    difficulties: input.difficulties,
    requiredAttributes: input.requiredAttributes,
    near: input.near,
    verifiedCoordsOnly: input.verifiedCoordsOnly,
    limit: limit + DEDUPE_HEADROOM,
  });
  const { rows } = await deps.db.query<Record<string, unknown>>(sql, params);
  if (!rows.length) return null;
  const best = Math.max(...rows.map((r) => Number(r.name_tier) || 0));
  if (best < NAME_TIER.word) return null;
  if (best >= NAME_TIER.phrase) return rows;
  // "מפל בגולן": the word hit is the region ("שביל ישראל גולן"), not the place the user wants.
  if (boostRegionSlugs.length) return null;
  return significantNameWords(text).length <= SHORT_NAME_QUERY_WORDS ? rows : null;
}

/** The ETL imports some places from several sources; keep the best-scored copy (rows are sorted). */
function toResults(rows: Record<string, unknown>[], limit: number): SearchResultItem[] {
  const seen = new Set<string>();
  return rows
    .filter((row) => {
      const key = normalizeName(String(row.name ?? ""));
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, limit)
    .map((row) => {
      const item = rowToLocationSlim(row) as SearchResultItem;
      if (row.distance_meters !== null && row.distance_meters !== undefined) {
        item.distance_meters = Number(row.distance_meters);
      }
      item.score = Number(row.score);
      return item;
    });
}

async function embedQuery(text: string, deps: SearchDeps): Promise<string | null> {
  const key = `search:emb:${deps.embedder.model}:${text}`;
  const cached = deps.cache.get<string>(key);
  if (cached) return cached;
  try {
    const [vec] = await deps.embedder.embed([text], { timeoutMs: EMBED_TIMEOUT_MS, maxRetries: 0 });
    const literal = toPgVector(vec, EMBEDDING_DIMENSIONS);
    deps.cache.set(key, literal, QUERY_CACHE_TTL_S);
    return literal;
  } catch (err) {
    console.warn("[search] query embedding failed, falling back to full-text:", (err as Error).message);
    return null;
  }
}
