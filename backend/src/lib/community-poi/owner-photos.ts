// The place's own photos (its gallery), set by the owner of a community place.
// Photos other users add are community media (location_media), not part of this list.
export const MAX_OWNER_PHOTOS = 10;

/** null when valid (or not given), else the error message. */
export function validateOwnerPhotos(photos: unknown): string | null {
  if (photos === undefined) return null;
  if (!Array.isArray(photos) || photos.some(p => typeof p !== "string" || !/^https?:\/\//.test(p))) {
    return "photos must be a list of image URLs";
  }
  if (photos.length > MAX_OWNER_PHOTOS) return `Up to ${MAX_OWNER_PHOTOS} photos`;
  return null;
}

const VIDEO_URL = /\.(mp4|webm|mov|avi|m4v)(\?|#|$)/i;

/**
 * Split submitted media into the place's photos and its videos. Photos become the place's
 * gallery (and main image); a video cannot be a main image, so videos go to community media.
 */
export function splitSubmittedMedia(urls: readonly unknown[]): { photos: string[]; videos: string[] } {
  const valid = urls.filter((u): u is string => typeof u === "string" && /^https?:\/\//.test(u));
  return {
    photos: valid.filter(u => !VIDEO_URL.test(u)),
    videos: valid.filter(u => VIDEO_URL.test(u)),
  };
}
