// Hybrid retrieval SQL: full-text rank + vector rank (+ region-scoped vector rank when the query
// names a region), fused with Reciprocal Rank Fusion. Hard filters apply to every list.

import { LIST_COLUMNS } from "@/lib/locations/location-service";
import { ATTRIBUTE_SQL, type AttributeKey } from "./attributes";

/** RRF constant (standard value from the RRF paper). */
export const RRF_K = 60;
/** Candidates taken from each ranked list before fusion. */
export const PER_LIST_LIMIT = 50;
/** Added to locations in a region the query mentioned — equal to a #1 rank in one list. */
export const REGION_BOOST = 1 / (RRF_K + 1);
/** Added per detected attribute the location has (accessible, shaded, ...). */
export const ATTRIBUTE_BOOST = 1 / (RRF_K + 1);
/**
 * Cosine distance past which a vector neighbour is noise. Measured on the catalogue
 * (text-embedding-3-small): relevant top hits sit at 0.40–0.58, unrelated tails past 0.60.
 */
export const MAX_VECTOR_DISTANCE = 0.62;
/**
 * Stricter cut when no query word appears anywhere in the catalogue text. Keyboard mashing
 * ("גכדגכדג", "asdkjhqwe") lands at 0.54–0.80, so it comes back empty instead of 50 random places.
 */
export const UNKNOWN_WORDS_MAX_VECTOR_DISTANCE = 0.5;

export type AttributeMode = "boost" | "filter";

export interface HybridSqlParams {
  /** Text for full-text / name matching (Hebrew translation if we have one). */
  ftsText: string;
  /** Serialized pgvector literal, or null → full-text only. */
  vector: string | null;
  boostRegionSlugs: string[];
  /** Hard filters (from UI), matched against region slug or name like getLocations(). */
  regions?: string[];
  categories?: string[];
  difficulties?: string[];
  /** Attributes the user selected as filter chips — always required. */
  requiredAttributes?: AttributeKey[];
  near?: { lat: number; lng: number; radiusM?: number } | null;
  /** Route planning: only places whose coordinates are verified (migration 0010). */
  verifiedCoordsOnly?: boolean;
  /** Attributes detected in the query. */
  attributes?: AttributeKey[];
  /** "boost" (default): rank matching places higher. "filter": require all of them. */
  attributeMode?: AttributeMode;
  /** Vector neighbours farther than this are dropped (default MAX_VECTOR_DISTANCE). */
  maxVectorDistance?: number;
  limit: number;
}

export function buildHybridSql(p: HybridSqlParams): { sql: string; params: unknown[] } {
  const params: unknown[] = [];
  const add = (v: unknown) => {
    params.push(v);
    return `$${params.length}`;
  };

  const filters: string[] = [
    // Same coordinate sanity rule as the AI planner's candidate query.
    "NOT (l.latitude = 0 AND l.longitude = 0)",
  ];
  if (p.regions?.length) {
    const r = add(p.regions);
    filters.push(`(r.slug = ANY(${r}::text[]) OR r.name = ANY(${r}::text[]))`);
  }
  if (p.categories?.length) filters.push(`l.category = ANY(${add(p.categories)}::text[])`);
  if (p.difficulties?.length) filters.push(`l.difficulty = ANY(${add(p.difficulties)}::text[])`);
  // UI filter chips are explicit choices → always hard filters (fixed SQL whitelist).
  for (const a of p.requiredAttributes ?? []) if (a in ATTRIBUTE_SQL) filters.push(ATTRIBUTE_SQL[a]);
  if (p.verifiedCoordsOnly) filters.push("l.coords_verified");

  let distanceSelect = "NULL::float8 AS distance_meters";
  if (p.near) {
    const point = `ST_SetSRID(ST_MakePoint(${add(p.near.lng)}::float8, ${add(p.near.lat)}::float8), 4326)::geography`;
    distanceSelect = `ST_Distance(l.geom::geography, ${point}) AS distance_meters`;
    if (p.near.radiusM) filters.push(`ST_DWithin(l.geom::geography, ${point}, ${add(p.near.radiusM)}::float8)`);
  }

  // Attribute SQL comes from a fixed whitelist keyed by AttributeKey — no user text.
  const attrConds = (p.attributes ?? []).filter((a) => a in ATTRIBUTE_SQL).map((a) => ATTRIBUTE_SQL[a]);
  const attributeMode = p.attributeMode ?? "boost";
  if (attributeMode === "filter") filters.push(...attrConds);
  const boostAttrs = attributeMode === "boost" ? attrConds : [];
  const attrMatchAll = boostAttrs.length ? boostAttrs.join(" AND ") : "FALSE";
  const attrBoostExpr = boostAttrs.length
    ? boostAttrs.map((c) => `CASE WHEN ${c} THEN ${ATTRIBUTE_BOOST}::float8 ELSE 0 END`).join(" + ")
    : "0";

  const q = add(p.ftsText);
  const like = add(`%${p.ftsText.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
  const vec = add(p.vector);
  const maxDist = add(p.maxVectorDistance ?? MAX_VECTOR_DISTANCE);
  const boost = add(p.boostRegionSlugs);
  const perList = add(PER_LIST_LIMIT);
  const k = add(RRF_K);
  const boostWeight = add(REGION_BOOST);
  const limit = add(p.limit);

  const sql = `
WITH filtered AS (
  SELECT l.id, r.slug AS region_slug, (${attrMatchAll}) AS attr_match
  FROM locations l
  LEFT JOIN regions r ON r.id = l.region_id
  WHERE ${filters.join("\n    AND ")}
),
fts AS (
  SELECT l.id,
         ROW_NUMBER() OVER (ORDER BY ts_rank(l.search_vec, plainto_tsquery('simple', ${q})) DESC,
                                     l.average_rating DESC NULLS LAST, l.id) AS rnk
  FROM locations l
  JOIN filtered f ON f.id = l.id
  WHERE l.search_vec @@ plainto_tsquery('simple', ${q})
     OR l.name ILIKE ${like}
  ORDER BY rnk
  LIMIT ${perList}
),
vec AS (
  SELECT e.location_id AS id,
         ROW_NUMBER() OVER (ORDER BY e.embedding <=> ${vec}::vector, e.location_id) AS rnk
  FROM location_embeddings e
  JOIN filtered f ON f.id = e.location_id
  WHERE ${vec}::vector IS NOT NULL
    AND (e.embedding <=> ${vec}::vector) <= ${maxDist}::float8
  ORDER BY rnk
  LIMIT ${perList}
),
vec_region AS (
  SELECT e.location_id AS id,
         ROW_NUMBER() OVER (ORDER BY e.embedding <=> ${vec}::vector, e.location_id) AS rnk
  FROM location_embeddings e
  JOIN filtered f ON f.id = e.location_id
  WHERE ${vec}::vector IS NOT NULL
    AND (e.embedding <=> ${vec}::vector) <= ${maxDist}::float8
    AND f.region_slug = ANY(${boost}::text[])
  ORDER BY rnk
  LIMIT ${perList}
),
vec_attr AS (
  SELECT e.location_id AS id,
         ROW_NUMBER() OVER (ORDER BY e.embedding <=> ${vec}::vector, e.location_id) AS rnk
  FROM location_embeddings e
  JOIN filtered f ON f.id = e.location_id
  WHERE ${vec}::vector IS NOT NULL
    AND (e.embedding <=> ${vec}::vector) <= ${maxDist}::float8
    AND f.attr_match
  ORDER BY rnk
  LIMIT ${perList}
),
ids AS (
  SELECT id FROM fts UNION SELECT id FROM vec UNION SELECT id FROM vec_region UNION SELECT id FROM vec_attr
),
fused AS (
  SELECT ids.id,
         fts.rnk AS fts_rank,
         vec.rnk AS vec_rank,
         COALESCE(1.0 / (${k} + fts.rnk), 0)
       + COALESCE(1.0 / (${k} + vec.rnk), 0)
       + COALESCE(1.0 / (${k} + vec_region.rnk), 0)
       + COALESCE(1.0 / (${k} + vec_attr.rnk), 0) AS rrf
  FROM ids
  LEFT JOIN fts USING (id)
  LEFT JOIN vec USING (id)
  LEFT JOIN vec_region USING (id)
  LEFT JOIN vec_attr USING (id)
)
SELECT ${LIST_COLUMNS},
       ${distanceSelect},
       fused.fts_rank,
       fused.vec_rank,
       fused.rrf
         + CASE WHEN r.slug = ANY(${boost}::text[]) THEN ${boostWeight}::float8 ELSE 0 END
         + (${attrBoostExpr}) AS score
FROM fused
JOIN locations l ON l.id = fused.id
LEFT JOIN regions r ON r.id = l.region_id
ORDER BY score DESC, l.average_rating DESC NULLS LAST, l.id
LIMIT ${limit}`;

  return { sql, params };
}

// ── Name search ───────────────────────────────────────────────────────────────

/**
 * Words that start countless place names ("עין X", "הר Y", "נחל Z"). On their own they say
 * nothing about which place is meant, so they never count as a whole-word name match.
 */
export const GENERIC_NAME_WORDS = new Set([
  "עין", "עינות", "מעיין", "מעיינות", "הר", "הרי", "נחל", "שמורת", "שמורה", "מצפה", "מצפור", "תצפית", "יער",
  "חוף", "תל", "גן", "פארק", "גבעת", "גבעה", "ראש", "מערת", "מערה", "ואדי", "בריכת", "בריכות", "מסלול",
  "אתר", "עמק", "חורבת", "חורבה", "מפל", "אגם", "בית", "קבר", "של", "עם", "על", "ליד", "את", "the", "of",
]);

/** Search words that can identify a place by name: letters/digits only, not generic. */
export function significantNameWords(text: string): string[] {
  const words = text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 2 && !GENERIC_NAME_WORDS.has(w));
  return [...new Set(words)];
}

/** Name match levels used by buildNameSql (higher = better). */
export const NAME_TIER = { exact: 4, prefix: 3, phrase: 2, word: 1 } as const;

/**
 * Text-only ranking by how the place's name matches the query:
 *   4 exact name · 3 name starts with the query · 2 the whole query in the name (or full-text)
 *   1 a significant query word as a whole word in the name.
 * Rows with tier 0 are left out. Same hard filters as buildHybridSql. No embedding needed.
 */
export function buildNameSql(p: Omit<HybridSqlParams, "vector" | "attributes" | "attributeMode">): { sql: string; params: unknown[] } {
  const params: unknown[] = [];
  const add = (v: unknown) => {
    params.push(v);
    return `$${params.length}`;
  };
  const filters: string[] = ["NOT (l.latitude = 0 AND l.longitude = 0)"];
  if (p.regions?.length) {
    const r = add(p.regions);
    filters.push(`(r.slug = ANY(${r}::text[]) OR r.name = ANY(${r}::text[]))`);
  }
  if (p.categories?.length) filters.push(`l.category = ANY(${add(p.categories)}::text[])`);
  if (p.difficulties?.length) filters.push(`l.difficulty = ANY(${add(p.difficulties)}::text[])`);
  for (const a of p.requiredAttributes ?? []) if (a in ATTRIBUTE_SQL) filters.push(ATTRIBUTE_SQL[a]);
  if (p.verifiedCoordsOnly) filters.push("l.coords_verified");

  let distanceSelect = "NULL::float8 AS distance_meters";
  if (p.near) {
    const point = `ST_SetSRID(ST_MakePoint(${add(p.near.lng)}::float8, ${add(p.near.lat)}::float8), 4326)::geography`;
    distanceSelect = `ST_Distance(l.geom::geography, ${point}) AS distance_meters`;
    if (p.near.radiusM) filters.push(`ST_DWithin(l.geom::geography, ${point}, ${add(p.near.radiusM)}::float8)`);
  }

  const text = p.ftsText.trim();
  const esc = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);
  const q = add(text);
  const exact = add(text.toLowerCase());
  const prefix = add(`${esc(text)}%`);
  // Whole words only: "רמון" must not match "חרמון".
  const phrase = add(`(^|[^א-תa-z0-9])${text.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^א-תa-z0-9]|$)`);
  // Words are letters/digits only (significantNameWords), so they are safe inside a regex.
  const words = add(significantNameWords(text).map((w) => `(^|[^א-תa-z0-9])${w}([^א-תa-z0-9]|$)`));
  const boost = add(p.boostRegionSlugs);
  const boostWeight = add(REGION_BOOST);
  const limit = add(p.limit);

  const sql = `
WITH named AS (
  SELECT l.id,
         CASE
           WHEN lower(btrim(l.name)) = ${exact} THEN ${NAME_TIER.exact}
           WHEN l.name ILIKE ${prefix} THEN ${NAME_TIER.prefix}
           WHEN l.name ~* ${phrase} OR l.search_vec @@ plainto_tsquery('simple', ${q}) THEN ${NAME_TIER.phrase}
           WHEN l.name ~* ANY(${words}::text[]) THEN ${NAME_TIER.word}
           ELSE 0
         END AS tier,
         ts_rank(l.search_vec, plainto_tsquery('simple', ${q})) AS text_rank
  FROM locations l
  LEFT JOIN regions r ON r.id = l.region_id
  WHERE ${filters.join("\n    AND ")}
)
SELECT ${LIST_COLUMNS},
       ${distanceSelect},
       named.tier AS name_tier,
       named.tier
         + CASE WHEN r.slug = ANY(${boost}::text[]) THEN ${boostWeight}::float8 ELSE 0 END
         + named.text_rank * 0.1 AS score
FROM named
JOIN locations l ON l.id = named.id
LEFT JOIN regions r ON r.id = l.region_id
WHERE named.tier > 0
ORDER BY named.tier DESC, score DESC, l.average_rating DESC NULLS LAST, l.id
LIMIT ${limit}`;
  return { sql, params };
}

// ── Known-words check ─────────────────────────────────────────────────────────

/** Query words as prefix terms for to_tsquery ("מעיין" → "מעיין:*"); letters/digits only, so safe. */
export function queryWordTerms(text: string): string[] {
  const words = text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 2);
  return [...new Set(words)].slice(0, 12).map((w) => `${w}:*`);
}

/** One row when any query word (as a prefix) appears in any place's indexed text, else none. */
export function buildKnownWordsSql(text: string): { sql: string; params: unknown[] } | null {
  const terms = queryWordTerms(text);
  if (!terms.length) return null;
  return {
    sql: `SELECT 1 AS known FROM locations l WHERE l.search_vec @@ to_tsquery('simple', $1) LIMIT 1`,
    params: [terms.join(" | ")],
  };
}
