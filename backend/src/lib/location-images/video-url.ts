// The site shows photos only. A link to a video file is refused where a photo link is expected.
const VIDEO_URL = /\.(mp4|webm|mov|avi|m4v)(\?|#|$)/i;

export function isVideoUrl(url: string): boolean {
  return VIDEO_URL.test(url);
}

/** True when a request that adds media by link asks for a video. */
export function isVideoSubmission(url: unknown, mediaType: unknown): boolean {
  return mediaType === "video" || (typeof url === "string" && isVideoUrl(url.trim()));
}

export const VIDEO_NOT_SUPPORTED = "Videos are not supported, only images";
