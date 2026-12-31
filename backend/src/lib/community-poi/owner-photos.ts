import { isVideoUrl } from "@/lib/location-images/video-url";

// The place's own photos (its gallery), set by the owner of a community place.
// Photos other users add are community media (location_media), not part of this list.
export const MAX_OWNER_PHOTOS = 10;

/** null when valid (or not given), else the error message. */
export function validateOwnerPhotos(photos: unknown): string | null {
  if (photos === undefined) return null;
  if (!Array.isArray(photos) || photos.some(p => typeof p !== "string" || !/^https?:\/\//.test(p) || isVideoUrl(p))) {
    return "photos must be a list of image URLs";
  }
  if (photos.length > MAX_OWNER_PHOTOS) return `Up to ${MAX_OWNER_PHOTOS} photos`;
  return null;
}

/** The submitted links that can be the place's photos (its gallery and main image). */
export function submittedPhotos(urls: readonly unknown[]): string[] {
  return urls.filter((u): u is string => typeof u === "string" && /^https?:\/\//.test(u) && !isVideoUrl(u));
}
