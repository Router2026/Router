/* eslint-disable @typescript-eslint/no-explicit-any */
// src/lib/locations/location-service.ts
// OPTIMIZED: slim SELECT for list queries, full-text search, server-side filters
// getLocationById() still fetches all columns — used only by POIDetail.

import { rawDb } from "@/lib/db/raw-client";
import { CATEGORY_ALIASES, DIFFICULTY_ALIASES, withAliases } from "./aliases";
import { cacheDeletePrefix, cacheGet, cacheSet } from "@/lib/cache/mem-cache";

/**
 * After any write to a place: drop this instance's cached lists (cards, map, nearby). Other
 * serverless instances keep theirs until the TTL ends; the place page itself is never cached.
 */
export function forgetCachedLocations(): void {
  cacheDeletePrefix("locations:");
}
import { deleteStoredMediaFile, deleteStoredMediaFiles } from "@/lib/location-images/location-media-service";

const MAP_CACHE_TTL = Number.parseInt(process.env.MAP_CACHE_TTL || "30");
const LIST_CACHE_TTL = Number.parseInt(process.env.LIST_CACHE_TTL || "300");

// ── Types ─────────────────────────────────────────────────────────────────────

export interface Location {
  id: number;
  name: string;
  description: string;
  category: string;
  region_id: number;
  region_name?: string;
  latitude: number;
  longitude: number;
  images: string[];
  main_image?: string;
  source: "kkl" | "inpa" | "osm" | "manual" | "seed" | "community";
  source_id?: string;
  /** null = nobody rated it (no default since migration 0030). */
  difficulty?: string | null;
  duration_minutes?: number;
  /** Migration 0033: a person set the value. Unverified ones are import guesses — don't show them. */
  difficulty_verified?: boolean;
  duration_verified?: boolean;
  has_water?: boolean;
  /** Water is unreliable (dry most of the year) — see migration 0012. */
  water_seasonal?: boolean;
  has_shade?: boolean;
  accessible?: boolean;
  is_featured?: boolean;
  /** Ranking score (seeded / admin-set). 0 = none. For display use google_* and user_* below. */
  average_rating: number;
  /** Google's rating — admin Google refresh (migration 0025). Show with Google attribution. */
  google_rating?: number | null;
  google_rating_count?: number | null;
  google_maps_uri?: string;
  /** Router users' rating, kept in step with reviews by a DB trigger (migration 0025). */
  user_rating?: number | null;
  user_rating_count?: number;
  /** Detail only (getLocationById): from the Google refresh. */
  google_website?: string;
  google_phone?: string;
  /** Google's weekday lines in Hebrew, e.g. "יום ראשון: 8:00–16:00". */
  google_opening_hours?: string[];
  photo_credit?: string;
  uploaded_by?: string;
  /** 'wikipedia' → show attribution linking description_source_url (CC BY-SA). See migration 0011. */
  description_source?: "wikipedia" | "facts";
  description_source_url?: string;
  created_at: Date;
  updated_at: Date;
}

export interface NearbyLocation extends Location {
  distance_meters: number;
}

export type LocationWithDistance = Location & { distance_meters?: number };

export interface LocationQuery {
  region?: string;
  category?: string;
  difficulty?: string;
  has_water?: boolean;
  has_shade?: boolean;
  accessible?: boolean;
  /** Only places with full details, for lists that recommend places. */
  complete?: boolean;
  search?: string;
  limit?: number;
  offset?: number;
  user_lat?: number;
  user_lng?: number;
  radius?: number;
}

export interface MapBounds {
  north: number;
  south: number;
  east: number;
  west: number;
}

export interface Cluster {
  lat: number;
  lng: number;
  count: number;
  ids: number[];
  category?: string;
}

/** Returned by GET /api/locations/meta — used to populate filter dropdowns */
export interface LocationMeta {
  categories: string[];
  difficulties: string[];
  total_count: number;
}

// ── Row mappers ───────────────────────────────────────────────────────────────

const numOrNull = (v: unknown): number | null => {
  if (v == null) return null;
  const n = typeof v === "number" ? v : Number.parseFloat(String(v));
  return Number.isFinite(n) ? n : null;
};

/** Google and Router-user rating fields, shared by the list and detail mappers. */
function ratingFields(row: Record<string, unknown>) {
  return {
    average_rating: numOrNull(row.average_rating) ?? 0,
    google_rating: numOrNull(row.google_rating),
    google_rating_count: numOrNull(row.google_rating_count),
    google_maps_uri: (row.google_maps_uri as string) || undefined,
    user_rating: numOrNull(row.user_rating_avg),
    user_rating_count: numOrNull(row.user_rating_count) ?? 0,
  };
}

export function openingHoursLines(v: unknown): string[] | undefined {
  const lines = (v as { weekdayDescriptions?: unknown } | null)?.weekdayDescriptions;
  return Array.isArray(lines) && lines.every(l => typeof l === "string") ? lines : undefined;
}

/**
 * Maps a full DB row (all columns) → Location.
 * Used by getLocationById, upsertLocation, updateLocation, deleteLocation.
 */
function rowToLocation(row: Record<string, unknown>): Location {
  const parsedImages = typeof row.images === "string" ? JSON.parse(row.images) : [];
  const images = Array.isArray(row.images) ? (row.images as string[]) : parsedImages;
  return {
    id: row.id as number,
    name: row.name as string,
    description: (row.description as string) || "",
    category: row.category as string,
    region_id: row.region_id as number,
    region_name: row.region_name as string | undefined,
    latitude: Number.parseFloat(row.latitude as string),
    longitude: Number.parseFloat(row.longitude as string),
    images,
    main_image: (row.main_image as string) || images[0] || "",
    source: row.source as Location["source"],
    source_id: row.source_id as string | undefined,
    difficulty: (row.difficulty as string) || null,
    duration_minutes: row.duration_minutes as number | undefined,
    difficulty_verified: row.difficulty_verified === true,
    duration_verified: row.duration_verified === true,
    has_water: row.has_water as boolean | undefined,
    water_seasonal: (row.water_seasonal as boolean | undefined) ?? undefined,
    has_shade: row.has_shade as boolean | undefined,
    accessible: row.accessible as boolean | undefined,
    is_featured: row.is_featured as boolean | undefined,
    ...ratingFields(row),
    google_website: (row.google_website as string) || undefined,
    google_phone: (row.google_phone as string) || undefined,
    google_opening_hours: openingHoursLines(row.google_opening_hours),
    photo_credit: (row.photo_credit as string) || undefined,
    uploaded_by: (row.uploaded_by as string) || undefined,
    description_source: (row.description_source as Location["description_source"]) || undefined,
    description_source_url: (row.description_source_url as string) || undefined,
    created_at: row.created_at as Date,
    updated_at: row.updated_at as Date,
  };
}

/**
 * Maps a SLIM DB row → Location.
 * Only the columns fetched by getLocations() for list/explore/map views.
 * description, source, source_id, created_at, updated_at are NOT fetched
 * in list queries — they add significant payload for no UI benefit.
 */
export function rowToLocationSlim(row: Record<string, unknown>): Location {
  return {
    id: row.id as number,
    name: row.name as string,
    description: "",                        // not fetched in list — loaded lazily in detail
    category: row.category as string,
    region_id: row.region_id as number,
    region_name: row.region_name as string | undefined,
    latitude: Number.parseFloat(row.latitude as string),
    longitude: Number.parseFloat(row.longitude as string),
    images: [],                        // not fetched in list — main_image is enough
    main_image: (row.main_image as string) || "",
    source: "manual",                  // not needed in list view
    difficulty: (row.difficulty as string) || null,
    duration_minutes: row.duration_minutes as number | undefined,
    difficulty_verified: row.difficulty_verified === true,
    duration_verified: row.duration_verified === true,
    has_water: row.has_water as boolean | undefined,
    water_seasonal: (row.water_seasonal as boolean | undefined) ?? undefined,
    has_shade: row.has_shade as boolean | undefined,
    accessible: row.accessible as boolean | undefined,
    is_featured: row.is_featured as boolean | undefined,
    ...ratingFields(row),
    photo_credit: (row.photo_credit as string) || undefined,
    uploaded_by: (row.uploaded_by as string) || undefined,
    created_at: new Date(0),               // not needed in list view
    updated_at: new Date(0),
  };
}

// ── Explore default order: the rating each card shows ────────────────────────
// Cards show Google's rating when there is one, else Router users' (RatingBadges). The list is
// sorted by that same number (one decimal, as shown), then by how many people rated, so the order
// on screen always reads high → low: a 5.0 never appears below a 4.8. (It used to be a Bayesian
// blend of both ratings, which the cards don't show, so the order looked wrong.)
// NULL when the place has neither rating (the same rule as the cards' hasGoogle / hasUsers).
// PRODUCT DECISION (Dec 2026): only Google's rating is shown for now (too few Router users), so
// only it orders the list. Keep in step with SHOW_ROUTER_RATING in frontend/src/utils/ratings.ts.
export const SHOW_ROUTER_RATING = false;
/** A rating by fewer people is neither shown nor sorted by. Keep in step with MIN_RATINGS in frontend/src/utils/ratings.ts. */
export const MIN_RATINGS = 5;
const HAS_GOOGLE_SQL = `COALESCE(l.google_rating, 0) > 0 AND COALESCE(l.google_rating_count, 0) >= ${MIN_RATINGS}`;
const USER_RATING_SQL = SHOW_ROUTER_RATING
  ? `WHEN l.user_rating_avg IS NOT NULL AND COALESCE(l.user_rating_count, 0) > 0 THEN l.user_rating_avg`
  : '';
const SHOWN_RATING_SQL = `(CASE WHEN ${HAS_GOOGLE_SQL} THEN l.google_rating
       ${USER_RATING_SQL} END)`;
const SHOWN_VOTES_SQL = `(CASE WHEN ${HAS_GOOGLE_SQL} THEN COALESCE(l.google_rating_count, 0)
       ELSE ${SHOW_ROUTER_RATING ? 'COALESCE(l.user_rating_count, 0)' : '0'} END)`;
export const RATING_ORDER_SQL = `ROUND(${SHOWN_RATING_SQL}::numeric, 1) DESC NULLS LAST, ${SHOWN_VOTES_SQL} DESC`;

// Card image: the place's own main image, else its first gallery image, else the newest
// community photo (a place with no picture of its own but with user photos used to show
// the category placeholder). photo_credit belongs to the place's own image only.
const OWN_IMAGE_SQL = `COALESCE(NULLIF(l.main_image, ''), NULLIF(l.images ->> 0, ''))`;
export const CARD_IMAGE_SQL = `COALESCE(${OWN_IMAGE_SQL}, (
    SELECT m.media_url FROM location_media m
    WHERE  m.location_id = l.id AND m.media_type = 'image' AND m.is_approved
    ORDER  BY m.created_at DESC LIMIT 1))`;

/** Enough to recommend a place by: a photo, a description that says something, a region and a position. */
const COMPLETE_SQL = `${CARD_IMAGE_SQL} IS NOT NULL AND LENGTH(TRIM(COALESCE(l.description, ''))) >= 40
    AND l.region_id IS NOT NULL AND l.latitude <> 0 AND l.longitude <> 0`;

// ── Slim column list for list/explore/map queries ─────────────────────────────
// Excludes: description (~300 chars avg), images[] (JSON array), source,
// source_id, created_at, updated_at — none are rendered in card/marker UI.
export const LIST_COLUMNS = `
  l.id, l.name, l.category,
  l.latitude, l.longitude,
  ${CARD_IMAGE_SQL} AS main_image,
  l.difficulty, l.duration_minutes, l.difficulty_verified, l.duration_verified,
  l.has_water, l.water_seasonal, l.has_shade, l.accessible, l.is_featured,
  l.average_rating,
  l.google_rating, l.google_rating_count, l.google_maps_uri,
  l.user_rating_avg, l.user_rating_count,
  CASE WHEN ${OWN_IMAGE_SQL} IS NULL THEN NULL ELSE l.photo_credit END AS photo_credit,
  l.uploaded_by,
  l.region_id,
  r.name AS region_name
`;

// ── Query Builder Helper ──────────────────────────────────────────────────────

/**
 * Builds the WHERE clause and params array for getLocations and getFilteredCount.
 * Handles arrays for region, category, difficulty, and advanced full-text search.
 */
function buildLocationConditions(query: Omit<LocationQuery, "limit" | "offset">) {
  const conditions: string[] = [];
  const params: unknown[] = [];

  // Region filter — matches slug OR display name using ANY()
  if (query.region) {
    const regions = query.region.split(',');
    params.push(regions);
    conditions.push(`(r.slug = ANY($${params.length}) OR r.name = ANY($${params.length}))`);
  }

  // Category filter using ANY()
  if (query.category) {
    const cats = withAliases(query.category.split(','), CATEGORY_ALIASES);
    params.push(cats);
    conditions.push(`l.category = ANY($${params.length})`);
  }

  // Difficulty filter using ANY()
  if (query.difficulty) {
    const diffs = withAliases(query.difficulty.split(','), DIFFICULTY_ALIASES);
    params.push(diffs);
    conditions.push(`l.difficulty = ANY($${params.length})`);
  }

  // Boolean feature flags
  if (query.has_water) conditions.push(`l.has_water = TRUE AND NOT l.water_seasonal`);
  if (query.has_shade) conditions.push(`l.has_shade = TRUE`);
  if (query.accessible) conditions.push(`l.accessible = TRUE`);
  if (query.complete) conditions.push(COMPLETE_SQL);

  // Full-text search with support for multiple words and region matching
  if (query.search) {
    const term = query.search.trim();
    params.push(term);
    const exactIdx = params.length;
    params.push(`%${term}%`);
    const likeIdx = params.length;

    // Split words to support searches like "מעיין ירושלים"
    const words = term.split(/\s+/).filter(w => w.length > 1);
    let wordsCondition = "";
    if (words.length > 1) {
      const wordConds = words.map(w => {
        params.push(`%${w}%`);
        const wIdx = params.length;
        return `(l.name ILIKE $${wIdx} OR l.category ILIKE $${wIdx} OR r.name ILIKE $${wIdx} OR r.slug ILIKE $${wIdx})`;
      });
      wordsCondition = `OR (${wordConds.join(' AND ')})`;
    }

    conditions.push(`(
      l.search_vec @@ plainto_tsquery('simple', $${exactIdx})
      OR l.name ILIKE $${likeIdx}
      OR r.name ILIKE $${likeIdx}
      ${wordsCondition}
    )`);
  }

  return { conditions, params };
}

// ── getLocations (Explore + MapView list) ─────────────────────────────────────

export async function getLocations(query: LocationQuery): Promise<LocationWithDistance[]> {
  const cacheKey = `locations:list:${JSON.stringify(query)}`;
  const cached = cacheGet<LocationWithDistance[]>(cacheKey);
  if (cached) return cached;

  const { conditions, params } = buildLocationConditions(query);
  let where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

  // Cap limit at 100 for list views
  const limit = Math.min(query.limit ?? 40, 100);
  const offset = query.offset ?? 0;
  params.push(limit);
  const limitIdx = params.length;
  params.push(offset);
  const offsetIdx = params.length;

  // Proximity sort: add distance column when user coords are provided
  const hasCoords = query.user_lat !== undefined && query.user_lng !== undefined;

  let distanceSelect = "";
  // By the ratings the cards show (Google, Router users), weighted by votes; unrated places last,
  // in ranking-score order. l.id last: a total order, so offset pages never repeat or skip rows.
  let orderBy = `ORDER BY ${RATING_ORDER_SQL}, l.average_rating DESC NULLS LAST, l.name, l.id`;

  if (hasCoords) {
    params.push(query.user_lng!);   // MakePoint(lng, lat)
    const lngIdx = params.length;
    params.push(query.user_lat!);
    const latIdx = params.length;
    distanceSelect = `,
      ST_Distance(
        l.geom::geography,
        ST_SetSRID(ST_MakePoint($${lngIdx}, $${latIdx}), 4326)::geography
      ) AS distance_meters`;

    // Add radius condition for city searches
    if (query.radius) {
      params.push(query.radius);
      const radiusIdx = params.length;
      const radiusCond = `ST_DWithin(l.geom::geography, ST_SetSRID(ST_MakePoint($${lngIdx}, $${latIdx}), 4326)::geography, $${radiusIdx})`;
      where = where ? `${where} AND ${radiusCond}` : `WHERE ${radiusCond}`;
    }

    orderBy = `ORDER BY distance_meters ASC`;
  }

  const sql = `
    SELECT
      ${LIST_COLUMNS}
      ${distanceSelect}
    FROM locations l
    LEFT JOIN regions r ON l.region_id = r.id
    ${where}
    ${orderBy}
    LIMIT $${limitIdx} OFFSET $${offsetIdx}
  `;

  const { rows } = await rawDb.query(sql, params);

  const result = rows.map(row => {
    const loc = rowToLocationSlim(row) as LocationWithDistance;
    if (row.distance_meters !== undefined && row.distance_meters !== null) {
      loc.distance_meters = Number.parseFloat(row.distance_meters as string);
    }
    return loc;
  });

  cacheSet(cacheKey, result, LIST_CACHE_TTL);
  return result;
}

// ── getTotalCount (for pagination metadata) ───────────────────────────────────

export async function getFilteredCount(query: Omit<LocationQuery, "limit" | "offset">): Promise<number> {
  const cacheKey = `locations:count:${JSON.stringify(query)}`;
  const cached = cacheGet<number>(cacheKey);
  if (cached) return cached;

  const { conditions, params } = buildLocationConditions(query);
  let where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

  // Apply radius filtering to count as well
  if (query.user_lat !== undefined && query.user_lng !== undefined && query.radius) {
    params.push(query.user_lng);
    const lngIdx = params.length;
    params.push(query.user_lat);
    const latIdx = params.length;
    params.push(query.radius);
    const radiusIdx = params.length;
    const radiusCond = `ST_DWithin(l.geom::geography, ST_SetSRID(ST_MakePoint($${lngIdx}, $${latIdx}), 4326)::geography, $${radiusIdx})`;
    where = where ? `${where} AND ${radiusCond}` : `WHERE ${radiusCond}`;
  }

  const { rows } = await rawDb.query(
    `SELECT COUNT(*) AS n
     FROM locations l
     LEFT JOIN regions r ON l.region_id = r.id
     ${where}`,
    params
  );

  const count = Number.parseInt(rows[0].n as string);
  cacheSet(cacheKey, count, LIST_CACHE_TTL);
  return count;
}

// ── getLocationMeta (filter dropdown data) ────────────────────────────────────

export async function getLocationMeta(): Promise<LocationMeta> {
  const cacheKey = "locations:meta:v2";
  const cached = cacheGet<LocationMeta>(cacheKey);
  if (cached) return cached;

  const { rows } = await rawDb.query(`
    SELECT
      ARRAY_AGG(DISTINCT category ORDER BY category) FILTER (WHERE category IS NOT NULL) AS categories,
      ARRAY_AGG(DISTINCT difficulty ORDER BY difficulty) FILTER (WHERE difficulty IS NOT NULL) AS difficulties,
      COUNT(*)::int AS total_count
    FROM locations
  `);

  // One entry per category: "היסטוריה" and "אתר היסטורי" are the same filter.
  const unique = (vals: string[] | null, aliases: Readonly<Record<string, string>>) =>
    [...new Set((vals ?? []).map((v) => aliases[v] ?? v))].sort((a, b) => a.localeCompare(b, "he"));
  const meta: LocationMeta = {
    categories: unique(rows[0].categories as string[] | null, CATEGORY_ALIASES),
    difficulties: unique(rows[0].difficulties as string[] | null, DIFFICULTY_ALIASES),
    total_count: rows[0].total_count as number,
  };

  cacheSet(cacheKey, meta, 3600); // 1 hour
  return meta;
}

// ── getLocationById (POIDetail — full row) ────────────────────────────────────

/**
 * Always read from the DB. It used to be cached in memory for LIST_CACHE_TTL: after an admin
 * removed a photo, the page and the editor read the old row back (and on Vercel each instance
 * has its own memory, so clearing it on one did not reach the others).
 */
export async function getLocationById(id: number): Promise<Location | null> {
  const { rows } = await rawDb.query(
    `SELECT l.*, r.name AS region_name, r.slug AS region_slug
     FROM locations l
     LEFT JOIN regions r ON l.region_id = r.id
     WHERE l.id = $1`,
    [id]
  );
  if (!rows.length) return null;
  return rowToLocation(rows[0]);
}

// ── getNearbyLocations (PostGIS ST_DWithin) ───────────────────────────────────

export async function getNearbyLocations(
  locationId: number,
  limit: number = 6,
  radiusMeters: number = 25000
): Promise<NearbyLocation[]> {
  const cacheKey = `locations:nearby:${locationId}:${limit}:${radiusMeters}`;
  const cached = cacheGet<NearbyLocation[]>(cacheKey);
  if (cached) return cached;

  const ref = await getLocationById(locationId);
  if (!ref) throw Object.assign(new Error("Location not found"), { code: "NOT_FOUND" });

  const { rows } = await rawDb.query(
    `SELECT
       ${LIST_COLUMNS},
       ST_Distance(
         l.geom::geography,
         ST_SetSRID(ST_MakePoint($2, $1), 4326)::geography
       ) AS distance_meters
     FROM locations l
     LEFT JOIN regions r ON l.region_id = r.id
     WHERE l.id <> $3
       AND ST_DWithin(
         l.geom::geography,
         ST_SetSRID(ST_MakePoint($2, $1), 4326)::geography,
         $4
       )
     ORDER BY distance_meters ASC
     LIMIT $5`,
    [ref.latitude, ref.longitude, locationId, radiusMeters, limit]
  );

  const result = rows.map(row => ({
    ...rowToLocationSlim(row),
    distance_meters: Number.parseFloat(row.distance_meters as string),
  }));

  cacheSet(cacheKey, result, LIST_CACHE_TTL);
  return result;
}

// ── getFeaturedLocations (slim columns) ───────────────────────────────────────

export async function getFeaturedLocations(limit: number = 10): Promise<Location[]> {
  const cacheKey = `locations:featured:${limit}`;
  const cached = cacheGet<Location[]>(cacheKey);
  if (cached) return cached;

  let rows: Record<string, unknown>[];
  try {
    ({ rows } = await rawDb.query(
      `SELECT ${LIST_COLUMNS}
       FROM   locations l
       LEFT   JOIN regions r ON l.region_id = r.id
       WHERE  l.is_featured = TRUE
       ORDER  BY l.average_rating DESC NULLS LAST, l.name
       LIMIT  $1`,
      [limit]
    ));
  } catch (err: any) {
    if (err?.code === "42703") {
      console.warn("[getFeaturedLocations] is_featured column missing — falling back to top-rated.");
      ({ rows } = await rawDb.query(
        `SELECT ${LIST_COLUMNS}
         FROM   locations l
         LEFT   JOIN regions r ON l.region_id = r.id
         ORDER  BY l.average_rating DESC NULLS LAST, l.name
         LIMIT  $1`,
        [limit]
      ));
    } else {
      throw err;
    }
  }

  const result = rows.map(rowToLocationSlim);
  cacheSet(cacheKey, result, LIST_CACHE_TTL);
  return result;
}

// ── getNearbyUserLocations (slim columns) ─────────────────────────────────────

export async function getNearbyUserLocations(
  lat: number,
  lng: number,
  limit: number = 8,
  radiusMeters: number = 30000
): Promise<NearbyLocation[]> {
  const cacheKey = `locations:nearby-user:${lat.toFixed(4)}:${lng.toFixed(4)}:${limit}:${radiusMeters}`;
  const cached = cacheGet<NearbyLocation[]>(cacheKey);
  if (cached) return cached;

  const { rows } = await rawDb.query(
    `SELECT
       ${LIST_COLUMNS},
       ST_Distance(
         l.geom::geography,
         ST_SetSRID(ST_MakePoint($2, $1), 4326)::geography
       ) AS distance_meters
     FROM   locations l
     LEFT   JOIN regions r ON l.region_id = r.id
     WHERE  ST_DWithin(
               l.geom::geography,
               ST_SetSRID(ST_MakePoint($2, $1), 4326)::geography,
               $3
             )
     ORDER  BY distance_meters ASC
     LIMIT  $4`,
    [lat, lng, radiusMeters, limit]
  );

  const result = rows.map(row => ({
    ...rowToLocationSlim(row),
    distance_meters: Number.parseFloat(row.distance_meters as string),
  }));

  cacheSet(cacheKey, result, LIST_CACHE_TTL);
  return result;
}

// ── getLocationsInBounds (slim columns) ───────────────────────────────────────

export async function getLocationsInBounds(bounds: MapBounds): Promise<Location[]> {
  const { north, south, east, west } = bounds;
  const cacheKey = `locations:map:${north.toFixed(4)}:${south.toFixed(4)}:${east.toFixed(4)}:${west.toFixed(4)}`;
  const cached = cacheGet<Location[]>(cacheKey);
  if (cached) return cached;

  const { rows } = await rawDb.query(
    `SELECT ${LIST_COLUMNS}
     FROM locations l
     LEFT JOIN regions r ON l.region_id = r.id
     WHERE ST_Within(l.geom::geometry, ST_MakeEnvelope($1, $2, $3, $4, 4326))
     ORDER BY l.average_rating DESC NULLS LAST
     LIMIT 500`,
    [west, south, east, north]
  );

  const result = rows.map(rowToLocationSlim);
  cacheSet(cacheKey, result, MAP_CACHE_TTL);
  return result;
}

// ── getLocationClusters ───────────────────────────────────────────────────────

export async function getLocationClusters(bounds?: MapBounds): Promise<Cluster[]> {
  let where = "";
  const params: number[] = [];

  if (bounds) {
    where = `WHERE ST_Within(l.geom::geometry, ST_MakeEnvelope($1, $2, $3, $4, 4326))`;
    params.push(bounds.west, bounds.south, bounds.east, bounds.north);
  }

  const { rows } = await rawDb.query(
    `SELECT
       ROUND(l.latitude::numeric, 1)  AS lat,
       ROUND(l.longitude::numeric, 1) AS lng,
       COUNT(*)                       AS count,
       ARRAY_AGG(l.id)                AS ids,
       MODE() WITHIN GROUP (ORDER BY l.category) AS category
     FROM locations l
     ${where}
     GROUP BY ROUND(l.latitude::numeric, 1), ROUND(l.longitude::numeric, 1)
     ORDER BY count DESC`,
    params
  );

  return rows.map(r => ({
    lat: Number.parseFloat(r.lat as string),
    lng: Number.parseFloat(r.lng as string),
    count: Number.parseInt(r.count as string),
    ids: r.ids as number[],
    category: r.category as string | undefined,
  }));
}

// ── getTotalCount ─────────────────────────────────────────────────────────────

export async function getTotalCount(): Promise<number> {
  const { rows } = await rawDb.query("SELECT COUNT(*) FROM locations");
  return Number.parseInt(rows[0].count as string);
}

// ── upsertLocation ────────────────────────────────────────────────────────────

export interface UpdateLocationInput {
  name?: string;
  description?: string;
  category?: string;
  difficulty?: string | null;
  duration_minutes?: number;
  has_water?: boolean;
  has_shade?: boolean;
  accessible?: boolean;
  is_featured?: boolean;
  main_image?: string;
  images?: string[];
  photo_credit?: string;
  average_rating?: number;
  region_id?: number;
  latitude?: number;
  longitude?: number;
  source?: string;
  source_id?: string;
  uploaded_by?: string;
}

export async function upsertLocation(
  loc: Partial<Location> & { name: string; latitude: number; longitude: number; source: string }
): Promise<number> {
  const {
    name, description = "", category = "טבע",
    region_id, latitude, longitude,
    images = [], main_image,
    source, source_id,
    difficulty = null, duration_minutes,
    has_water = false, has_shade = false, accessible = false,
    average_rating = 4,
  } = loc;

  const { rows } = await rawDb.query(
    `INSERT INTO locations
      (name, description, category, region_id, latitude, longitude, geom,
       images, main_image, source, source_id, difficulty, duration_minutes,
       has_water, has_shade, accessible, average_rating)
     VALUES ($1,$2,$3,$4,$5,$6,
       ST_SetSRID(ST_MakePoint($6::float8,$5::float8), 4326)::geography,
       $7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
     ON CONFLICT (source, source_id) DO UPDATE SET
       name        = EXCLUDED.name,
       description = EXCLUDED.description,
       latitude    = EXCLUDED.latitude,
       longitude   = EXCLUDED.longitude,
       geom        = EXCLUDED.geom,
       images      = EXCLUDED.images,
       main_image  = EXCLUDED.main_image,
       updated_at  = NOW()
     RETURNING id`,
    [
      name, description, category, region_id || null,
      latitude, longitude,
      JSON.stringify(images), main_image || images[0] || null,
      source, source_id || null, difficulty, duration_minutes || null,
      has_water, has_shade, accessible, average_rating,
    ]
  );
  return rows[0].id as number;
}

/** Set one difficulty (or null = not rated) on many places. Returns how many rows changed. */
export async function setDifficultyBulk(ids: readonly number[], difficulty: string | null): Promise<number> {
  const { rows } = await rawDb.query(
    `UPDATE locations SET difficulty = $2, difficulty_verified = ($2::text IS NOT NULL), updated_at = NOW()
      WHERE id = ANY($1::int[]) RETURNING id`,
    [ids, difficulty],
  );
  forgetCachedLocations();
  return rows.length;
}

export async function updateLocation(id: number, input: UpdateLocationInput): Promise<Location> {
  const allowed: (keyof UpdateLocationInput)[] = [
    "name", "description", "category", "difficulty",
    "duration_minutes", "has_water", "has_shade", "accessible",
    "is_featured", "main_image", "images", "photo_credit",
    "average_rating", "region_id", "latitude", "longitude",
    "source", "source_id", "uploaded_by",
  ];

  const fields: string[] = [];
  const params: unknown[] = [];

  for (const key of allowed) {
    if (input[key] !== undefined) {
      params.push(key === "images" ? JSON.stringify(input[key]) : input[key]);
      fields.push(`${key} = $${params.length}`);
    }
  }

  if (!fields.length) throw Object.assign(new Error("No fields to update"), { code: "VALIDATION_ERROR" });

  // A person set these: show them from now on (migration 0033).
  if (input.difficulty !== undefined) fields.push(`difficulty_verified = ${input.difficulty === null ? "FALSE" : "TRUE"}`);
  if (input.duration_minutes !== undefined) fields.push(`duration_verified = TRUE`);

  // A person rewrote the description: it no longer comes from Wikipedia / the facts template.
  if (input.description !== undefined) fields.push(`description_source = NULL`, `description_source_url = NULL`);

  // geom has no trigger: keep it in sync with latitude/longitude. Right-hand-side column
  // references in SET read the OLD row, so take new values from the params when given.
  if (input.latitude !== undefined || input.longitude !== undefined) {
    params.push(input.longitude ?? null, input.latitude ?? null);
    const lng = `COALESCE($${params.length - 1}::float8, longitude::float8)`;
    const lat = `COALESCE($${params.length}::float8, latitude::float8)`;
    fields.push(`geom = ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326)::geography`);
    // A person placed the point: treat it as verified (see migration 0010).
    fields.push(`coords_verified = TRUE`);
  }

  params.push(id);
  // `old` reads the row as it was before this UPDATE (same statement snapshot).
  const { rows } = await rawDb.query(
    `WITH old AS (SELECT main_image, images FROM locations WHERE id = $${params.length})
     UPDATE locations
     SET    ${fields.join(", ")}, updated_at = NOW()
     WHERE  id = $${params.length}
     RETURNING *, (SELECT name FROM regions WHERE id = region_id) AS region_name,
               (SELECT main_image FROM old) AS old_main_image,
               (SELECT images FROM old) AS old_images`,
    params
  );

  if (!rows.length) throw Object.assign(new Error("Location not found"), { code: "NOT_FOUND" });
  forgetCachedLocations();
  const row = rows[0];
  const removed = removedImageUrls(row.old_main_image, row.old_images, row.main_image, row.images);
  // Storage cleanup never throws, and skips a file another row (e.g. a community photo) still uses.
  await Promise.all(removed.map(url => deleteStoredMediaFile(url)));
  return rowToLocation(row);
}

function imageList(main: unknown, images: unknown): string[] {
  const list = typeof images === "string" ? JSON.parse(images) : images;
  return [main, ...(Array.isArray(list) ? list : [])].filter((u): u is string => typeof u === "string" && u !== "");
}

/** URLs the place used before an edit and no longer uses (main image or gallery). */
export function removedImageUrls(oldMain: unknown, oldImages: unknown, newMain: unknown, newImages: unknown): string[] {
  const kept = new Set(imageList(newMain, newImages));
  return [...new Set(imageList(oldMain, oldImages))].filter(u => !kept.has(u));
}

/**
 * Delete a place and its files: its own photos, its community media (rows go by cascade) and,
 * for a community place, the photos of the submission (cleared there, so nothing keeps them).
 * `m` and `old_cp` read the rows as they were before this statement.
 */
export async function deleteLocation(id: number): Promise<boolean> {
  const { rows } = await rawDb.query<{ main_image: string | null; images: unknown; media: string[]; cp_photos: unknown }>(
    `WITH m AS (
       SELECT media_url, thumbnail_url FROM location_media WHERE location_id = $1
     ), d AS (
       DELETE FROM locations WHERE id = $1 RETURNING id, source, source_id, main_image, images
     ), old_cp AS (
       SELECT c.id, c.photos FROM community_pois c JOIN d ON d.source = 'community' AND c.id::text = d.source_id
     ), cp AS (
       UPDATE community_pois c SET photos = '[]'::jsonb, updated_at = NOW()
       FROM old_cp WHERE c.id = old_cp.id
     )
     SELECT d.main_image, d.images,
            ARRAY(SELECT u FROM (SELECT media_url FROM m UNION ALL SELECT thumbnail_url FROM m) s(u) WHERE u IS NOT NULL) AS media,
            (SELECT photos FROM old_cp) AS cp_photos
     FROM d`,
    [id]
  );
  if (!rows.length) return false;
  forgetCachedLocations();
  const r = rows[0];
  const cpPhotos = Array.isArray(r.cp_photos) ? (r.cp_photos as unknown[]).filter((u): u is string => typeof u === "string") : [];
  // Never throws; skips files another row still uses.
  await deleteStoredMediaFiles([...imageList(r.main_image, r.images), ...(r.media ?? []), ...cpPhotos]);
  return true;
}