// The route's thumbnail for link previews: the same photo collage as the My Trips card
// (up to 3 stop photos: one big on the right, the others stacked on the left) on the card's
// green gradient. JPEG, 1200×630, so WhatsApp shows it (it skips heavy images).

import sharp from "sharp";

export const COLLAGE_W = 1200;
export const COLLAGE_H = 630;
const GAP = 4;
const FETCH_TIMEOUT_MS = 4000;
const MAX_PHOTO_BYTES = 8 * 1024 * 1024;

export interface Cell { x: number; y: number; w: number; h: number }

/** Where each photo goes. RTL like the card: the first photo is the big one on the right. */
export function collageCells(count: number): Cell[] {
  if (count <= 1) return [{ x: 0, y: 0, w: COLLAGE_W, h: COLLAGE_H }];
  const sideW = Math.round((COLLAGE_W - GAP) / 3);
  const bigW = COLLAGE_W - GAP - sideW;
  const big: Cell = { x: sideW + GAP, y: 0, w: bigW, h: COLLAGE_H };
  if (count === 2) return [big, { x: 0, y: 0, w: sideW, h: COLLAGE_H }];
  const halfH = Math.round((COLLAGE_H - GAP) / 2);
  return [
    big,
    { x: 0, y: 0, w: sideW, h: halfH },
    { x: 0, y: halfH + GAP, w: sideW, h: COLLAGE_H - GAP - halfH },
  ];
}

/**
 * Hosts our place photos come from. The server fetches these, so nothing else: a route's
 * owner can set its cover URL, and an open fetch would let them make us call internal addresses.
 */
const PHOTO_HOSTS = ["media.routeril.com", "upload.wikimedia.org", "thumb.wikimedia.org", "lh3.googleusercontent.com", "i.ytimg.com"];

export function isAllowedPhotoUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && !u.port && PHOTO_HOSTS.includes(u.hostname);
  } catch {
    return false;
  }
}

async function fetchPhoto(url: string): Promise<Buffer | null> {
  if (!isAllowedPhotoUrl(url)) return null;
  try {
    // No redirects: an allowed host must not bounce us somewhere else.
    const res = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), redirect: "error" });
    if (!res.ok || !(res.headers.get("content-type") ?? "").startsWith("image/")) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return buf.length > 0 && buf.length <= MAX_PHOTO_BYTES ? buf : null;
  } catch {
    return null;
  }
}

const GRADIENT = Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${COLLAGE_W}" height="${COLLAGE_H}">` +
  `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0d9e6e"/><stop offset="1" stop-color="#34d399"/></linearGradient></defs>` +
  `<rect width="100%" height="100%" fill="url(#g)"/></svg>`,
);

/** The collage as JPEG, or null when none of the photos could be loaded. */
export async function renderRouteCollage(photoUrls: string[]): Promise<Buffer | null> {
  const fetched = await Promise.all(photoUrls.slice(0, 3).map(fetchPhoto));
  // Keep only photos sharp can read, so the layout matches what is actually shown.
  const readable = (await Promise.all(fetched.map(async buf => {
    if (!buf) return null;
    try { await sharp(buf).metadata(); return buf; } catch { return null; }
  }))).filter((b): b is Buffer => !!b);
  if (!readable.length) return null;

  const cells = collageCells(readable.length);
  const tiles = await Promise.all(readable.map(async (buf, i) => {
    const c = cells[i];
    const input = await sharp(buf).rotate().resize(c.w, c.h, { fit: "cover", position: "attention" }).toBuffer();
    return { input, left: c.x, top: c.y };
  }));
  return sharp(GRADIENT).composite(tiles).jpeg({ quality: 80, mozjpeg: true }).toBuffer();
}
