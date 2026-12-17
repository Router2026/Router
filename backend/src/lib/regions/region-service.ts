import { rawDb } from "@/lib/db/raw-client";
import { cacheGet, cacheSet } from "@/lib/cache/mem-cache";

export interface Region {
  id: number;
  name: string;
  name_en: string;
  slug: string;
  center_lat: number;
  center_lng: number;
  zoom: number;
  radius_meters: number;
  color: string;
  // [lat, lng] pairs — Leaflet order, ready to use directly
  polygon_coords: [number, number][] | null;
  /** Photo for region cards: a featured place's, else the most-rated (Google) place's. Null if none has a photo. */
  cover_image: string | null;
  created_at: Date;
}

function rowToRegion(r: Record<string, unknown>): Region {
  return {
    ...r,
    center_lat: Number.parseFloat(r.center_lat as string),
    center_lng: Number.parseFloat(r.center_lng as string),
    radius_meters: Number.parseInt(r.radius_meters as string),
    polygon_coords: (r.polygon_coords as [number, number][] | null) ?? null,
    cover_image: (r.cover_image as string | null) ?? null,
  } as Region;
}

export async function getAllRegions(): Promise<Region[]> {
  const cacheKey = "regions:all";
  const cached = cacheGet<Region[]>(cacheKey);
  if (cached) return cached;

  const { rows } = await rawDb.query(
    `SELECT r.id, r.name, r.name_en, r.slug, r.center_lat, r.center_lng, r.zoom, r.radius_meters, r.color,
            r.polygon_coords, r.created_at, cover.main_image AS cover_image
     FROM regions r
     LEFT JOIN LATERAL (
       SELECT l.main_image FROM locations l
       WHERE l.region_id = r.id AND l.main_image IS NOT NULL AND l.main_image <> ''
       -- Featured places first: admins chose them, so their photo suits a region card. Then the most-rated.
       ORDER BY l.is_featured DESC NULLS LAST, l.google_rating_count DESC NULLS LAST, l.id
       LIMIT 1
     ) cover ON TRUE
     ORDER BY r.name`
  );

  const regions = rows.map(rowToRegion);
  cacheSet(cacheKey, regions, 3600);
  return regions;
}

export async function getRegionBySlug(slug: string): Promise<Region | null> {
  const { rows } = await rawDb.query(
    `SELECT id, name, name_en, slug, center_lat, center_lng, zoom, radius_meters, color, polygon_coords, created_at
     FROM regions WHERE slug = $1 OR name = $1`,
    [slug]
  );
  if (!rows.length) return null;
  return rowToRegion(rows[0]);
}

export async function getRegionIdByName(name: string): Promise<number | null> {
  const { rows } = await rawDb.query(
    `SELECT id FROM regions WHERE name = $1 OR slug = $1 OR name_en ILIKE $1`,
    [name]
  );
  return rows.length ? (rows[0].id as number) : null;
}
