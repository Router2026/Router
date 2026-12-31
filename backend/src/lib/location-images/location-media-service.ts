// src/lib/location-images/location-media-service.ts
// Stores media in object storage (Cloudflare R2 or Supabase Storage, chosen by
// MEDIA_STORAGE) and saves the resulting public URL in the DB.
// Previously this stored raw base64 data URIs directly in the media_url column,
// which bloated the DB, broke Supabase image transforms, and caused CSP failures.

import { randomBytes } from "node:crypto";
import { rawDb } from "@/lib/db/raw-client";
import { supabaseAdmin } from "@/lib/db/supabase";
import {
  r2DeleteObject,
  r2KeyFromUrl,
  r2PublicUrlFor,
  r2PutObject,
} from "@/lib/storage/r2Client";
import { syncPhotoCredits } from "@/lib/ai-credits/contributions";
import { cacheDeletePrefix } from "@/lib/cache/mem-cache";

export const MAX_MEDIA_PER_USER_PER_LOCATION = 10;
export const MAX_MEDIA_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB for video
export const MAX_IMAGE_SIZE_BYTES = 8 * 1024 * 1024;  // 8 MB for images

/** Supabase Storage bucket name. Must be created in the Supabase dashboard. */
const MEDIA_BUCKET = process.env.SUPABASE_MEDIA_BUCKET ?? "location-media";

export type MediaStorageBackend = "r2" | "supabase";

/**
 * Where new uploads go. Defaults to Supabase so production switches to R2 only
 * when MEDIA_STORAGE=r2 is set explicitly. Read per call so a config change
 * takes effect without code changes.
 */
export function getMediaStorageBackend(): MediaStorageBackend {
  return process.env.MEDIA_STORAGE?.trim().toLowerCase() === "r2" ? "r2" : "supabase";
}

export type MediaType = "image" | "video";

export interface LocationMedia {
  id: number;
  location_id: number;
  user_id: number;
  media_type: MediaType;
  media_url: string;
  thumbnail_url: string | null;
  caption: string | null;
  is_approved: boolean;
  approved_by?: number;
  approved_at?: Date;
  created_at: Date;
  username?: string;
}

export interface SaveMediaResult {
  media: LocationMedia;
}

const ALLOWED_IMAGE_TYPES = new Set([
  "image/jpeg", "image/png", "image/webp", "image/gif",
  "image/heic", "image/heif", // iPhone default formats
]);

const ALLOWED_VIDEO_TYPES = new Set(["video/mp4", "video/webm", "video/quicktime", "video/x-msvideo"]);

const MIME_TO_EXT: Record<string, string> = {
  "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif",
  "image/heic": "heic", "image/heif": "heif",
  "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov", "video/x-msvideo": "avi",
};

export function getMediaType(mimeType: string): MediaType {
  if (ALLOWED_IMAGE_TYPES.has(mimeType)) return "image";
  if (ALLOWED_VIDEO_TYPES.has(mimeType)) return "video";
  throw Object.assign(
    new Error(`Unsupported file type: ${mimeType}. Supported: JPEG, PNG, WEBP, GIF, HEIC, MP4, WEBM, MOV`),
    { code: "VALIDATION_ERROR" }
  );
}

/**
 * Validate raw file size in bytes (accurate — no base64 estimation error).
 * Use this instead of validateMediaSize when you have the actual Buffer.
 */
export function validateMediaSizeBytes(byteLength: number, mimeType: string) {
  const limit = ALLOWED_VIDEO_TYPES.has(mimeType)
    ? MAX_MEDIA_SIZE_BYTES
    : MAX_IMAGE_SIZE_BYTES;
  if (byteLength > limit) {
    const mb = Math.round(limit / 1024 / 1024);
    throw Object.assign(
      new Error(`File too large (max ${mb} MB)`),
      { code: "VALIDATION_ERROR" }
    );
  }
}

/** @deprecated Use validateMediaSizeBytes — base64 length estimation is inaccurate */
export function validateMediaSize(base64Data: string, mimeType: string) {
  // base64: every 4 chars = 3 bytes, minus up to 2 padding chars
  const byteLength = Math.floor((base64Data.length * 3) / 4);
  validateMediaSizeBytes(byteLength, mimeType);
}

/**
 * Upload a Buffer to the active media storage and return its public URL.
 * Accepts raw binary Buffer — callers convert from FormData or base64 before calling.
 * Key layout is identical on both backends: {folder}/{timestamp}-{random}.{ext}
 */
export async function uploadToStorage(
  fileData: Buffer,
  mimeType: string,
  folder: string,
): Promise<string> {
  const ext = MIME_TO_EXT[mimeType] ?? "bin";
  const fileName = `${folder}/${Date.now()}-${randomBytes(8).toString("hex")}.${ext}`;

  if (getMediaStorageBackend() === "r2") {
    try {
      await r2PutObject(fileName, fileData, mimeType);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      throw Object.assign(
        new Error(`Storage upload failed: ${message}`),
        { code: "STORAGE_ERROR" }
      );
    }
    return r2PublicUrlFor(fileName);
  }

  const { error } = await supabaseAdmin.storage
    .from(MEDIA_BUCKET)
    .upload(fileName, fileData, {
      contentType: mimeType,
      upsert: false,
      cacheControl: "31536000",
    });

  if (error) {
    throw Object.assign(
      new Error(`Storage upload failed: ${error.message}`),
      { code: "STORAGE_ERROR" }
    );
  }

  const { data: { publicUrl } } = supabaseAdmin.storage
    .from(MEDIA_BUCKET)
    .getPublicUrl(fileName);

  return publicUrl;
}

/**
 * Every column that can hold the URL of an uploaded file. A file is deleted only when none of
 * these points at it (an admin may make a user photo the main image, a trip may reuse a photo).
 * Add a column here whenever a new place starts storing uploaded URLs.
 */
export const MEDIA_URL_COLUMNS: readonly { table: string; column: string; json?: boolean }[] = [
  { table: "router.location_media", column: "media_url" },
  { table: "router.location_media", column: "thumbnail_url" },
  { table: "router.locations", column: "main_image" },
  { table: "router.locations", column: "images", json: true },
  { table: "router.community_pois", column: "photos", json: true },
  { table: "router.routes", column: "image_url" },
  { table: "router.routes", column: "video_url" },
  { table: "router.location_images", column: "image_url" },
  { table: "router.route_images", column: "image_url" },
  { table: "router.route_community_media", column: "url" },
  { table: "public.route_community_media", column: "url" },
  { table: "public.users", column: "avatar_url" },
  { table: "public.users", column: "cover_image" },
];

/** True if any row still points at this URL (see MEDIA_URL_COLUMNS). */
async function isMediaUrlStillReferenced(url: string): Promise<boolean> {
  const checks = MEDIA_URL_COLUMNS.map(({ table, column, json }) =>
    `EXISTS (SELECT 1 FROM ${table} WHERE ${json ? `${column} ? $1` : `${column} = $1`})`);
  const { rows } = await rawDb.query<{ referenced: boolean }>(
    `SELECT (${checks.join("\n       OR ")}) AS referenced`,
    [url]
  );
  return rows[0]?.referenced ?? true;
}

/** Every URL any row points at (for the storage sweep in scripts/cleanup-media.ts). */
export async function allReferencedMediaUrls(): Promise<Set<string>> {
  const parts = MEDIA_URL_COLUMNS.map(({ table, column, json }) => json
    ? `SELECT jsonb_array_elements_text(${column}) FROM ${table} WHERE jsonb_typeof(${column}) = 'array'`
    : `SELECT ${column} FROM ${table} WHERE ${column} IS NOT NULL`);
  const { rows } = await rawDb.query<{ url: string }>(`SELECT DISTINCT u AS url FROM (${parts.join("\n UNION ALL ")}) AS t(u)`);
  return new Set(rows.map(r => r.url));
}

/**
 * Best-effort removal of a stored media file. Never throws.
 * Call only after the owning DB row is gone. Only R2 objects are deleted, and
 * only when no other row still references the URL. Legacy Supabase URLs are
 * logged and skipped on purpose: Supabase Storage is cleaned up separately
 * after the R2 migration is verified. data: URIs and external links have
 * nothing to delete.
 */
/** deleteStoredMediaFile for a list (duplicates and empty values skipped). Never throws. */
export async function deleteStoredMediaFiles(urls: readonly (string | null | undefined)[]): Promise<void> {
  const unique = [...new Set(urls.filter((u): u is string => !!u))];
  await Promise.all(unique.map(u => deleteStoredMediaFile(u)));
}

/**
 * Whether this environment may delete files from R2.
 * The bucket is shared, but the "still referenced" check only sees this environment's DB:
 * a dev backend on a local DB copy would delete files production still uses. So deletes are
 * on by default only in production (NODE_ENV=production, as on Vercel).
 * MEDIA_FILE_DELETES=on|off overrides the default.
 */
export function mediaFileDeletesEnabled(): boolean {
  const flag = process.env.MEDIA_FILE_DELETES?.trim().toLowerCase();
  if (flag === "on") return true;
  if (flag === "off") return false;
  return process.env.NODE_ENV === "production";
}

export async function deleteStoredMediaFile(url: string | null | undefined): Promise<void> {
  if (!url || url.startsWith("data:")) return;

  const key = r2KeyFromUrl(url);
  if (key) {
    if (!mediaFileDeletesEnabled()) {
      console.info("[media] file deletes are off in this environment, keeping R2 object", { key });
      return;
    }
    try {
      if (await isMediaUrlStillReferenced(url)) {
        console.info("[media] keeping R2 object still referenced elsewhere", { key });
        return;
      }
      await r2DeleteObject(key);
    } catch (err: unknown) {
      console.warn("[media] R2 delete failed, leaving orphan object", { key, err });
    }
    return;
  }

  if (url.includes(`/storage/v1/object/public/${MEDIA_BUCKET}/`)) {
    console.info("[media] skipping file delete for legacy Supabase URL", { url });
  }
}

/**
 * Save a media item (image or video) for a location. It shows at once; `filled_gap` records that the place
 * had no picture until this one, which earns credits once an admin has looked at it (ai-credits/contributions.ts).
 * mediaUrl must already be a public storage URL (R2 or Supabase), not a data URI.
 */
export async function saveLocationMedia(
  userId: number,
  locationId: number,
  mediaUrl: string,
  mediaType: MediaType,
  thumbnailUrl?: string,
  caption?: string,
): Promise<SaveMediaResult> {
  const { rows } = await rawDb.query<LocationMedia>(
    `INSERT INTO location_media (user_id, location_id, media_type, media_url, thumbnail_url, caption, is_approved, approved_at, filled_gap)
     SELECT $1, $2, $3, $4, $5, $6, TRUE, NOW(),
            $3 = 'image'
            AND EXISTS (SELECT 1 FROM locations l WHERE l.id = $2 AND COALESCE(l.main_image, '') = '' AND jsonb_array_length(l.images) = 0)
            AND NOT EXISTS (SELECT 1 FROM location_media m WHERE m.location_id = $2 AND m.media_type = 'image')
     WHERE (
       SELECT COUNT(*) FROM location_media
       WHERE user_id = $1 AND location_id = $2
     ) < $7
     RETURNING *`,
    [userId, locationId, mediaType, mediaUrl, thumbnailUrl ?? null, caption ?? null, MAX_MEDIA_PER_USER_PER_LOCATION]
  );

  if (!rows.length) {
    throw Object.assign(
      new Error(`הגעת למגבלת ${MAX_MEDIA_PER_USER_PER_LOCATION} פריטי מדיה עבור מיקום זה`),
      { code: "LIMIT_REACHED" }
    );
  }

  cacheDeletePrefix("locations:"); // card image may now be this photo
  return { media: rows[0] };
}

/**
 * List all media for a location, with uploader username.
 */
export async function getLocationMedia(
  locationId: number,
  approvedOnly = false,
): Promise<LocationMedia[]> {
  const { rows } = await rawDb.query<LocationMedia>(
    `SELECT
       m.id, m.location_id, m.user_id, m.media_type, m.media_url,
       m.thumbnail_url, m.caption,
       COALESCE(m.is_approved, FALSE) AS is_approved,
       m.approved_by, m.approved_at, m.created_at,
       u.username
     FROM location_media m
     LEFT JOIN users u ON u.id = m.user_id
     WHERE m.location_id = $1
       ${approvedOnly ? "AND m.is_approved = TRUE" : ""}
     ORDER BY m.created_at DESC`,
    [locationId]
  );
  return rows;
}

export async function approveMedia(mediaId: number, adminId: number): Promise<LocationMedia> {
  const { rows } = await rawDb.query<LocationMedia>(
    `UPDATE location_media
     SET is_approved = TRUE, approved_by = $2, approved_at = NOW(), reviewed_by = $2, reviewed_at = NOW()
     WHERE id = $1
     RETURNING *`,
    [mediaId, adminId]
  );
  if (!rows.length) throw Object.assign(new Error("Media not found"), { code: "NOT_FOUND" });
  await syncPhotoCredits(rows[0].user_id);
  return rows[0];
}

/**
 * Delete a community media item (the uploader or an admin).
 * In the same statement, the URL is also taken off the place itself: an admin may have
 * made the photo the main image or put it in the place gallery, and a deleted photo must
 * not stay on the page. When it was the main image, the next gallery image takes its place
 * (or none, and cards fall back to the newest community photo).
 */
export async function deleteMedia(mediaId: number, userId: number, isAdmin: boolean): Promise<void> {
  const { rows } = await rawDb.query<Pick<LocationMedia, "media_url" | "thumbnail_url" | "user_id">>(
    `WITH d AS (
       DELETE FROM location_media
       WHERE id = $1 ${isAdmin ? "" : "AND user_id = $2"}
       RETURNING location_id, media_url, thumbnail_url, user_id
     ), place AS (
       UPDATE locations l
       SET    images     = l.images - d.media_url,
              main_image = CASE WHEN l.main_image = d.media_url
                                THEN (l.images - d.media_url) ->> 0
                                ELSE l.main_image END,
              updated_at = NOW()
       FROM   d
       WHERE  l.id = d.location_id
         AND  (l.main_image = d.media_url OR l.images ? d.media_url)
     )
     SELECT media_url, thumbnail_url, user_id FROM d`,
    isAdmin ? [mediaId] : [mediaId, userId]
  );
  if (!rows.length) throw Object.assign(new Error("Media not found or not authorized"), { code: "NOT_FOUND" });
  cacheDeletePrefix("locations:"); // the place's main image / card image may have changed

  await syncPhotoCredits(rows[0].user_id); // a credit given for it goes back

  // The DB row is already gone; file cleanup must never fail the request.
  const { media_url, thumbnail_url } = rows[0];
  await Promise.all([
    deleteStoredMediaFile(media_url),
    deleteStoredMediaFile(thumbnail_url),
  ]);
}