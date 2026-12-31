const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? '';

// ── Size presets ──────────────────────────────────────────────────────────────
// width: longest edge in px. quality: 1-100 (WebP).
// Keep quality ≥ 75 for hero/lightbox — visible difference below that on OLED.

export type ImageSize = 'marker' | 'card' | 'hero' | 'lightbox' | 'thumb';

const SIZE_MAP: Record<ImageSize, { width: number; quality: number }> = {
    marker: { width: 80, quality: 60 },  // Leaflet photo markers
    thumb: { width: 120, quality: 65 },  // NearbyPlaces row thumbnails
    card: { width: 420, quality: 75 },   // Explore grid cards (~160px tall)
    hero: { width: 820, quality: 82 },   // POIDetail hero banner
    lightbox: { width: 1400, quality: 88 },  // Full-screen lightbox viewer
};

/**
 * Returns a resized, WebP-converted URL for a Supabase Storage image.
 *
 * @param src   Original image URL (from `main_image`, `image_url`, etc.)
 * @param size  One of the preset sizes above
 * @returns     Transform URL if src is a Supabase Storage URL; original src otherwise
 *
 * @example
 * <img src={getImageUrl(poi.main_image, 'card')} />
 * <img src={getImageUrl(marker.image, 'marker')} />
 */
export function getImageUrl(src: string | null | undefined, size: ImageSize): string {
    if (!src) return '';

    // Only transform URLs that belong to this Supabase project's storage bucket.
    // External CDN links, blob: URLs, data: URIs etc. are returned as-is.
    const storagePrefix = SUPABASE_URL
        ? `${SUPABASE_URL}/storage/v1/object/public/`
        : null;

    if (!storagePrefix || !src.startsWith(storagePrefix)) return src;

    // Extract: bucket name + file path
    const withoutPrefix = src.replace(storagePrefix, '');
    const slashIdx = withoutPrefix.indexOf('/');
    if (slashIdx === -1) return src; // malformed — return original

    const bucket = withoutPrefix.slice(0, slashIdx);
    const filePath = withoutPrefix.slice(slashIdx + 1);

    const { width, quality } = SIZE_MAP[size];

    // Supabase Image Transformation endpoint:
    // /storage/v1/render/image/public/{bucket}/{path}?width=N&quality=N&format=webp
    return (
        `${SUPABASE_URL}/storage/v1/render/image/public/${bucket}/${filePath}` +
        `?width=${width}&quality=${quality}&format=webp`
    );
}

/**
 * Generates a srcSet string for responsive images.
 * Use together with sizes= attribute for best results.
 *
 * @example
 * <img
 * src={getImageUrl(src, 'card')}
 * srcSet={getSrcSet(src, 'card')}
 * sizes="(max-width: 640px) 100vw, 420px"
 * />
 */
export function getSrcSet(src: string | null | undefined, size: ImageSize): string {
    if (!src) return '';
    const base = SIZE_MAP[size].width;
    const retina = Math.min(base * 2, 1600);
    return [
        `${getImageUrl(src, size)} ${base}w`,
        `${getImageUrl(src, size === 'card' ? 'hero' : 'lightbox')} ${retina}w`,
    ].join(', ');
}

// ── Fallback Logic (Req 3) ────────────────────────────────────────────────────

/**
 * Any object that can have a main image and a gallery array.
 * Covers both router.locations (images: string[]) and
 * router.community_pois (photos: string[]).
 */
export interface ImageSource {
  main_image?: string | null;
  images?: string[];    // locations table
  photos?: string[];    // community_pois table
}

/**
 * Returns the best available image URL for a place, in priority order:
 *
 * 1. main_image  (if the column has a non-empty string)
 * 2. images[0]   (first item in the gallery, for router.locations)
 * 3. photos[0]   (first item in the community gallery, for community_pois)
 * 4. ''          (empty string — callers should fall back to a logo/placeholder)
 *
 * @example
 * // In a card component:
 * <img src={resolveMainImage(poi) || RouterLogo} />
 */
export function resolveMainImage(source: ImageSource): string {
  // Priority 1: explicit main_image that is a non-empty string
  if (source.main_image && source.main_image.trim() !== '') {
    return source.main_image.trim();
  }

  // Priority 2: first item in the locations gallery array
  const firstGallery = source.images?.find(u => u && u.trim() !== '');
  if (firstGallery) return firstGallery.trim();

  // Priority 3: first item in the community photos array
  const firstPhoto = source.photos?.find(u => u && u.trim() !== '');
  if (firstPhoto) return firstPhoto.trim();

  // No image available
  return '';
}
// ── Category placeholder ──────────────────────────────────────────────────────

/** Colours per DB category, for places without a photo. */
const CATEGORY_TINT: Record<string, [string, string]> = {
  'מעיין': ['#0284c7', '#7dd3fc'], 'מים': ['#0284c7', '#7dd3fc'], 'נחל': ['#0891b2', '#67e8f9'],
  'חוף': ['#0ea5e9', '#bae6fd'], 'מצפה': ['#d97706', '#fcd34d'], 'נוף': ['#d97706', '#fcd34d'],
  'אתר היסטורי': ['#7c3aed', '#c4b5fd'], 'היסטוריה': ['#7c3aed', '#c4b5fd'], 'גיאולוגיה': ['#b45309', '#fdba74'],
  'יער': ['#15803d', '#86efac'], 'שמורת טבע': ['#16a34a', '#86efac'], 'טבע': ['#16a34a', '#86efac'],
  'מסלול': ['#0d9e6e', '#6ee7b7'],
};
const DEFAULT_TINT: [string, string] = ['#0d9e6e', '#a7f3d0'];
const placeholderCache = new Map<string, string>();

/**
 * Image for a place without a usable photo: a gradient in the category's colours with a landscape
 * line drawing and the category name. A data URI, so it never fails to load (safe in onError).
 */
export function categoryPlaceholder(category?: string | null): string {
  const key = category ?? '';
  const hit = placeholderCache.get(key);
  if (hit) return hit;
  const [dark, light] = CATEGORY_TINT[key] ?? DEFAULT_TINT;
  const label = key.replace(/[<>&"']/g, '');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice">`
    + `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${light}"/><stop offset="1" stop-color="${dark}"/></linearGradient></defs>`
    + `<rect width="400" height="300" fill="url(#g)"/>`
    // Drawing and name stay inside y≈88–212: "slice" crops top and bottom on wide boxes, and a
    // 160px-high card (about 2.25:1) shows only y≈61–239 (the name used to sit at 240 and was cut).
    + `<g fill="none" stroke="#fff" stroke-opacity=".75" stroke-width="8" stroke-linecap="round" stroke-linejoin="round">`
    + `<path d="M140 165l45-52 30 34 22-24 43 42"/><circle cx="250" cy="102" r="12"/></g>`
    + (label ? `<text x="200" y="206" text-anchor="middle" font-family="Heebo,Arial,sans-serif" font-size="24" font-weight="700" fill="#fff" fill-opacity=".9">${label}</text>` : '')
    + `</svg>`;
  const uri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  placeholderCache.set(key, uri);
  return uri;
}

/** onError handler: swap a broken photo for the category placeholder, once. */
export function fallbackToCategory(category?: string | null) {
  return (e: { currentTarget: HTMLImageElement }) => {
    e.currentTarget.onerror = null;
    e.currentTarget.src = categoryPlaceholder(category);
  };
}

/**
 * A picked photo, no longer than `maxEdge` px, as WebP. A profile picture is shown at 72px; a phone
 * photo is megabytes. Returns the file itself when the browser can't do it, or when it isn't smaller.
 */
export async function shrinkImage(file: File, maxEdge: number): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>(done => canvas.toBlob(done, 'image/webp', 0.82));
    return blob && blob.size < file.size ? blob : file;
  } catch { return file; }
}
