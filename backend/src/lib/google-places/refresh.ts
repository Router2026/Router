// Admin Google refresh: pulls rating / details / photos for our locations from Google Places.
// Driven in small batches by the admin page (api/admin/locations/enrich) so no single request
// runs long. Columns written here are described in migration 0025.

import { rawDb } from "@/lib/db/raw-client";
import { normalizeName } from "@/lib/ai-route/text";
import {
  distanceMeters,
  getPhotoUrls,
  MAX_MATCH_DISTANCE_M,
  getPlaceDetails,
  searchPlaceId,
  type PlaceDetails,
  type RefreshPart,
} from "./places-service";

export type RefreshScope = "all" | "never_synced" | "stale" | "missing_photos";
export const REFRESH_SCOPES: readonly RefreshScope[] = ["all", "never_synced", "stale", "missing_photos"];

export const MAX_BATCH_SIZE = 25;
const CONCURRENCY = 4;

export interface RefreshRow {
  id: number;
  name: string;
  latitude: string;
  longitude: string;
  google_place_id: string | null;
  has_images: boolean;
}

export type RefreshStatus = "updated" | "not_found" | "error";

export interface RefreshResult {
  id: number;
  name: string;
  status: RefreshStatus;
  /** Google's rating after the refresh, when the rating was asked for. */
  rating?: number | null;
  ratingCount?: number | null;
  photosAdded?: number;
  /** True when the place id was found by search (new) or replaced a stale / wrong one. */
  placeIdChanged?: boolean;
  /** True when the stored place id pointed at a far-away place and nothing better was found:
   *  the id and its Google data were cleared so a wrong rating is not shown. */
  placeIdCleared?: boolean;
  /** Google's place is already on this other location: one Google place, one location. */
  sharedWith?: { id: number; name: string };
  error?: string;
}

const NO_IMAGES_SQL = `(COALESCE(images, '[]'::jsonb) = '[]'::jsonb AND main_image IS NULL)`;

/** Rows for one batch: ordered by id, after the cursor. */
export async function selectBatch(opts: {
  locationId?: number;
  scope: RefreshScope;
  staleDays: number;
  afterId: number;
  batchSize: number;
}): Promise<RefreshRow[]> {
  const cols = `id, name, latitude, longitude, google_place_id, NOT ${NO_IMAGES_SQL} AS has_images`;
  if (opts.locationId) {
    const { rows } = await rawDb.query<RefreshRow>(`SELECT ${cols} FROM locations WHERE id = $1`, [opts.locationId]);
    return rows;
  }
  const where: Record<RefreshScope, string> = {
    all:            "TRUE",
    never_synced:   "google_synced_at IS NULL",
    stale:          "(google_synced_at IS NULL OR google_synced_at < NOW() - make_interval(days => $3))",
    missing_photos: NO_IMAGES_SQL,
  };
  const params: unknown[] = [opts.afterId, opts.batchSize];
  if (opts.scope === "stale") params.push(opts.staleDays);
  const { rows } = await rawDb.query<RefreshRow>(
    `SELECT ${cols} FROM locations
      WHERE id > $1 AND ${where[opts.scope]}
      ORDER BY id
      LIMIT $2`,
    params,
  );
  return rows;
}

/** True when Google's place is close enough to our coordinates to be the same place. */
function isNearby(details: PlaceDetails, lat: number, lng: number): boolean {
  if (!details.location) return false;
  return distanceMeters(lat, lng, details.location.latitude, details.location.longitude) <= MAX_MATCH_DISTANCE_M;
}

/**
 * Details for the row's place. The stored id is used only if Google's place is near our
 * coordinates (hundreds of stored ids are wrong matches shared by far-apart places);
 * otherwise, or if Google no longer knows the id, we search once by name.
 */
async function resolveDetails(
  row: RefreshRow,
  parts: readonly RefreshPart[],
  withPhotos: boolean,
): Promise<{ details: PlaceDetails; placeIdChanged: boolean } | null> {
  const lat = Number.parseFloat(row.latitude);
  const lng = Number.parseFloat(row.longitude);

  if (row.google_place_id) {
    const details = await getPlaceDetails(row.google_place_id, parts, withPhotos);
    if (details && isNearby(details, lat, lng)) {
      return { details, placeIdChanged: details.placeId !== row.google_place_id };
    }
  }

  const found = await searchPlaceId(row.name, lat, lng);
  if (!found || found === row.google_place_id) return null;
  const details = await getPlaceDetails(found, parts, withPhotos);
  return details && isNearby(details, lat, lng) ? { details, placeIdChanged: true } : null;
}

/** Another location (different name) that already holds this Google place id, if any. */
async function otherOwner(placeId: string, row: RefreshRow): Promise<{ id: number; name: string } | null> {
  const { rows } = await rawDb.query<{ id: number; name: string }>(
    `SELECT id, name FROM locations WHERE google_place_id = $1 AND id <> $2 ORDER BY id`,
    [placeId, row.id],
  );
  const mine = normalizeName(row.name);
  return rows.find((r) => r.id !== row.id && normalizeName(String(r.name ?? "")) !== mine) ?? null;
}

/** Clear a wrong place id and everything we took from it (photos stay: they may be ours). */
async function clearGooglePlace(id: number): Promise<void> {
  await rawDb.query(
    `UPDATE locations
        SET google_place_id = NULL, google_rating = NULL, google_rating_count = NULL,
            google_maps_uri = NULL, google_website = NULL, google_phone = NULL,
            google_opening_hours = NULL, google_synced_at = NOW(), updated_at = NOW()
      WHERE id = $1`,
    [id],
  );
}

export async function refreshLocation(row: RefreshRow, parts: readonly RefreshPart[]): Promise<RefreshResult> {
  const base = { id: row.id, name: row.name };
  try {
    // Photos only for places with none: we never replace existing (R2-hosted) images.
    const wantPhotos = parts.includes("photos") && !row.has_images;
    const resolved = await resolveDetails(row, parts, wantPhotos);
    if (!resolved) {
      if (!row.google_place_id) {
        // Record the attempt so "never synced" runs don't pay to search it again
        await rawDb.query(`UPDATE locations SET google_synced_at = NOW() WHERE id = $1`, [row.id]);
        return { ...base, status: "not_found" };
      }
      await clearGooglePlace(row.id);
      return { ...base, status: "not_found", placeIdCleared: true };
    }
    const { details, placeIdChanged } = resolved;

    // One Google place belongs to one location. Within 3 km Google's nearest hit for a small
    // viewpoint is often the whole area ("מכתש רמון"), which gave 17 viewpoints one rating.
    // Only a row with the same name (a duplicate record, merged separately) may share it.
    const owner = await otherOwner(details.placeId, row);
    if (owner) {
      if (row.google_place_id) await clearGooglePlace(row.id);
      else await rawDb.query(`UPDATE locations SET google_synced_at = NOW() WHERE id = $1`, [row.id]);
      return { ...base, status: "not_found", placeIdCleared: !!row.google_place_id, sharedWith: owner };
    }

    const sets = ["google_place_id = $2", "google_maps_uri = $3", "google_synced_at = NOW()", "updated_at = NOW()"];
    const params: unknown[] = [row.id, details.placeId, details.mapsUri];
    const add = (col: string, value: unknown, cast = "") => {
      params.push(value);
      sets.push(`${col} = $${params.length}${cast}`);
    };
    if (parts.includes("rating")) {
      add("google_rating", details.rating);
      add("google_rating_count", details.ratingCount);
    }
    if (parts.includes("details")) {
      add("google_website", details.website);
      add("google_phone", details.phone?.slice(0, 50) ?? null);
      add("google_opening_hours", details.openingHours == null ? null : JSON.stringify(details.openingHours), "::jsonb");
    }
    await rawDb.query(`UPDATE locations SET ${sets.join(", ")} WHERE id = $1`, params);

    let photosAdded = 0;
    if (wantPhotos && details.photos.length) {
      const urls = await getPhotoUrls(details.photos);
      if (urls.length) {
        // Guard again in SQL: an admin may have added images while we were fetching.
        const { rows: written } = await rawDb.query(
          `UPDATE locations
              SET images = $2::jsonb, main_image = $3, photo_credit = $4, updated_at = NOW()
            WHERE id = $1 AND ${NO_IMAGES_SQL}
            RETURNING id`,
          [row.id, JSON.stringify(urls), urls[0], (details.photos[0].credit ?? "Google").slice(0, 255)],
        );
        if (written.length) photosAdded = urls.length;
      }
    }

    return {
      ...base,
      status: "updated",
      ...(parts.includes("rating") ? { rating: details.rating, ratingCount: details.ratingCount } : {}),
      photosAdded,
      placeIdChanged,
    };
  } catch (err) {
    return { ...base, status: "error", error: err instanceof Error ? err.message : String(err) };
  }
}

/** Refresh rows with a small worker pool; results keep the rows' order. */
export async function refreshRows(rows: readonly RefreshRow[], parts: readonly RefreshPart[]): Promise<RefreshResult[]> {
  const results: RefreshResult[] = new Array(rows.length);
  let next = 0;
  const worker = async () => {
    while (next < rows.length) {
      const i = next++;
      results[i] = await refreshLocation(rows[i], parts);
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, rows.length) }, worker));
  return results;
}

export interface RefreshStats {
  total: number;
  with_place_id: number;
  with_google_rating: number;
  never_synced: number;
  stale_30d: number;
  missing_photos: number;
  with_user_ratings: number;
  /** Locations whose place id is also on another location — likely a wrong match. */
  shared_place_id: number;
  last_synced_at: string | null;
}

export async function getRefreshStats(): Promise<RefreshStats> {
  const { rows } = await rawDb.query<RefreshStats>(
    `SELECT COUNT(*)::int                                                      AS total,
            COUNT(google_place_id)::int                                        AS with_place_id,
            COUNT(google_rating)::int                                          AS with_google_rating,
            COUNT(*) FILTER (WHERE google_synced_at IS NULL)::int              AS never_synced,
            COUNT(*) FILTER (WHERE google_synced_at < NOW() - INTERVAL '30 days')::int AS stale_30d,
            COUNT(*) FILTER (WHERE ${NO_IMAGES_SQL})::int                      AS missing_photos,
            COUNT(*) FILTER (WHERE user_rating_count > 0)::int                 AS with_user_ratings,
            COUNT(*) FILTER (WHERE google_place_id IN (
              SELECT google_place_id FROM locations
               WHERE google_place_id IS NOT NULL
               GROUP BY 1 HAVING COUNT(*) > 1))::int                           AS shared_place_id,
            MAX(google_synced_at)                                              AS last_synced_at
       FROM locations`,
  );
  return rows[0];
}
