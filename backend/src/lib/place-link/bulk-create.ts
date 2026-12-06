// Admin import: many places at once, straight into `locations` (approved, on the map).
//
// The form has already shown the admin the possible duplicates; here a place whose Google id is
// already on a place within 3 km is still skipped, so a double submit cannot add it twice.
// One transaction: either every new place is saved or none is.

import { rawDb } from "@/lib/db/raw-client";
import { classifyRegion } from "@/lib/community-poi/community-poi-service";
import { forgetCachedLocations } from "@/lib/locations/location-service";
import { isDifficulty } from "@/lib/locations/difficulty";

export const MAX_BULK_PLACES = 100;

export interface NewPlace {
  name: string;
  latitude: number;
  longitude: number;
  category: string;
  difficulty: string | null;
  description: string | null;
  googlePlaceId: string | null;
  /** False when the point is only the map's centre from the link (excluded from route planning). */
  coordsVerified: boolean;
}

export interface BulkResult {
  created: Array<{ index: number; id: number; name: string }>;
  skipped: Array<{ index: number; name: string; existingId: number; existingName: string }>;
}

/** Validate the request body. Returns the places, or the first problem as a message. */
export function parseNewPlaces(body: unknown): NewPlace[] | string {
  const list = (body as { places?: unknown } | null)?.places;
  if (!Array.isArray(list) || list.length === 0) return "places must be a non-empty array";
  if (list.length > MAX_BULK_PLACES) return `at most ${MAX_BULK_PLACES} places at a time`;

  const out: NewPlace[] = [];
  for (const [i, raw] of list.entries()) {
    const p = (raw ?? {}) as Record<string, unknown>;
    const name = typeof p.name === "string" ? p.name.trim() : "";
    const latitude = Number(p.latitude);
    const longitude = Number(p.longitude);
    const category = typeof p.category === "string" ? p.category.trim() : "";
    const difficulty = p.difficulty ?? null;
    const description = typeof p.description === "string" && p.description.trim() ? p.description.trim() : null;
    const googlePlaceId = typeof p.googlePlaceId === "string" && /^[\w-]{10,255}$/.test(p.googlePlaceId) ? p.googlePlaceId : null;

    if (!name || name.length > 255) return `place ${i + 1}: a name (up to 255 characters) is required`;
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
      return `place ${i + 1}: valid latitude and longitude are required`;
    }
    if (!category || category.length > 100) return `place ${i + 1}: a category is required`;
    if (difficulty !== null && !isDifficulty(difficulty)) return `place ${i + 1}: unknown difficulty`;
    if (description && description.length > 5000) return `place ${i + 1}: description is too long`;

    out.push({ name, latitude, longitude, category, difficulty, description, googlePlaceId, coordsVerified: p.coordsVerified !== false });
  }
  return out;
}

export async function createPlaces(places: readonly NewPlace[], uploadedBy: string | null): Promise<BulkResult> {
  const result: BulkResult = { created: [], skipped: [] };
  // Regions first (read-only queries), outside the transaction.
  const regions = await Promise.all(places.map(p => classifyRegion(p.latitude, p.longitude).catch(() => null)));

  const client = await rawDb.getClient();
  try {
    await client.query("BEGIN");
    for (const [index, p] of places.entries()) {
      if (p.googlePlaceId) {
        const { rows } = await client.query<{ id: number; name: string }>(
          `SELECT id, name FROM locations
           WHERE  google_place_id = $1
             AND  ST_DWithin(geom::geography, ST_SetSRID(ST_MakePoint($2, $3), 4326)::geography, 3000)
           LIMIT  1`,
          [p.googlePlaceId, p.longitude, p.latitude],
        );
        if (rows[0]) {
          result.skipped.push({ index, name: p.name, existingId: rows[0].id, existingName: rows[0].name });
          continue;
        }
      }
      // lat/lng twice: numeric columns and float8 for ST_MakePoint (avoids error 42P08).
      const { rows } = await client.query<{ id: number }>(
        `INSERT INTO locations
           (name, category, description, latitude, longitude, geom, images, source, region_id,
            difficulty, google_place_id, coords_verified, uploaded_by)
         VALUES ($1, $2, $3, $4, $5, ST_SetSRID(ST_MakePoint($6::float8, $7::float8), 4326)::geography,
                 '[]'::jsonb, 'manual', $8, $9, $10, $11, $12)
         RETURNING id`,
        [
          p.name, p.category, p.description ?? "", p.latitude, p.longitude, p.longitude, p.latitude,
          regions[index]?.region_id ?? null, p.difficulty, p.googlePlaceId, p.coordsVerified, uploadedBy,
        ],
      );
      result.created.push({ index, id: rows[0].id, name: p.name });
    }
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }

  if (result.created.length) forgetCachedLocations();
  return result;
}
