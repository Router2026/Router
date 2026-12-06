import type { LocationMedia, POI } from '../api';

/**
 * Photos in a place's main gallery (the hero carousel), in order, without duplicates:
 * the main image, the place's own gallery, then community photos (as given: newest first).
 * Community videos stay in the community gallery only.
 */
export function placeGalleryUrls(
  poi: Pick<POI, 'main_image' | 'images'>,
  media: readonly Pick<LocationMedia, 'media_type' | 'media_url'>[],
): string[] {
  const community = media.filter(m => m.media_type === 'image').map(m => m.media_url);
  return [...new Set([poi.main_image, ...(poi.images ?? []), ...community])].filter(Boolean);
}

/**
 * Who took the photo shown in the gallery: the uploader for a community photo, the place's
 * photo_credit for the place's main photo, otherwise nobody (no credit is shown).
 */
export function galleryPhotoCredit(
  url: string | null | undefined,
  poi: Pick<POI, 'main_image' | 'images' | 'photo_credit'>,
  media: readonly Pick<LocationMedia, 'media_type' | 'media_url' | 'username'>[],
): string | undefined {
  if (!url) return undefined;
  const upload = media.find(m => m.media_type === 'image' && m.media_url === url);
  if (upload) return upload.username || 'משתמש מהקהילה';
  const placeMain = poi.main_image || poi.images?.[0];
  return url === placeMain ? poi.photo_credit || undefined : undefined;
}
