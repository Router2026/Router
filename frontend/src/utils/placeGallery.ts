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
