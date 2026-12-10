// The page behind a route's short share link (/r/:id on the site, proxied to
// /api/share/route/:id). Link previews in WhatsApp, Facebook and Telegram don't run JS, so
// they need the route's title, summary and photo in the HTML. People are sent on to the route:
// the community page for a published route, the route page otherwise.
// Only routes anyone may view (see canViewRoute) get their details in the card; anything else
// gets the site's generic card, so a private route's name never leaks.

export const PUBLIC_SITE_URL = (process.env.PUBLIC_SITE_URL || "https://routeril.com").replace(/\/$/, "");
const SITE_NAME = "ראוטר";
const DEFAULT_DESCRIPTION = "גלו אתרי טבע בישראל, תכננו מסלולים ושתפו חוויות מהשטח.";
const DEFAULT_IMAGE = `${PUBLIC_SITE_URL}/pwa-icon.jpg`;

export interface SharedRoute {
  id: number;
  name: string;
  region?: string | null;
  description?: string | null;
  user_description?: string | null;
  image_url?: string | null;
  is_public?: boolean | null;
  total_duration_hours?: number | null;
  stops?: { poi_name?: string | null; main_image?: string | null }[];
}

export interface SharePage {
  /** Where people go: a path on the site. */
  target: string;
  title: string;
  description: string;
  image: string;
  url: string;
}

/** Link-preview crawlers get the HTML card; everyone else is redirected straight away. */
const PREVIEW_BOT = /bot|crawl|spider|facebookexternalhit|facebookcatalog|whatsapp|telegram|slack|discord|linkedin|pinterest|skypeuripreview|vkshare|embedly|quora link preview|outbrain|google-inspectiontool|iframely|bitlybot|redditbot|applebot|mastodon/i;

export function isPreviewBot(userAgent: string | null): boolean {
  return !userAgent || PREVIEW_BOT.test(userAgent);
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function clean(s: string, max: number): string {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`;
}

function summary(route: SharedRoute): string {
  const stops = (route.stops ?? []).map(s => s.poi_name?.trim()).filter((n): n is string => !!n);
  const h = Number(route.total_duration_hours);
  const facts = [
    route.region || null,
    stops.length === 1 ? "עצירה אחת" : stops.length > 1 ? `${stops.length} עצירות` : null,
    Number.isFinite(h) && h > 0 ? `כ-${Math.round(h * 2) / 2} שעות` : null,
  ].filter(Boolean).join(" · ");
  const names = stops.slice(0, 4).join(", ") + (stops.length > 4 ? " ועוד" : "");
  return [facts, names].filter(Boolean).join(" — ");
}

/** The thumbnail's photos, as on the My Trips card: the first 3 different stop photos (else the cover). */
export function routePhotos(route: SharedRoute): string[] {
  const stops = [...new Set((route.stops ?? []).map(s => s.main_image).filter((x): x is string => !!x))].slice(0, 3);
  return stops.length ? stops : route.image_url ? [route.image_url] : [];
}

/** Changes when the photos do, so apps that cached the old thumbnail fetch the new one. */
function photosVersion(photos: string[]): string {
  let h = 5381;
  for (const ch of photos.join("|")) h = ((h * 33) ^ ch.charCodeAt(0)) >>> 0;
  return h.toString(36);
}

/**
 * What the card shows for this route; `route` null = missing or private (generic card).
 * The thumbnail is the photo collage at /r/:id/image on the site (proxied like /r/:id).
 */
export function buildSharePage(id: number, route: SharedRoute | null): SharePage {
  const url = `${PUBLIC_SITE_URL}/r/${id}`;
  if (!route) {
    return { target: `/TripDetail?id=${id}`, title: `מסלול טיול | ${SITE_NAME}`, description: DEFAULT_DESCRIPTION, image: DEFAULT_IMAGE, url };
  }
  const own = (route.user_description || route.description || "").trim();
  const facts = summary(route);
  const description = clean(own ? `${facts ? `${facts}. ` : ""}${own}` : facts || DEFAULT_DESCRIPTION, 200);
  const photos = routePhotos(route);
  const image = photos.length ? `${PUBLIC_SITE_URL}/r/${id}/image?v=${photosVersion(photos)}` : DEFAULT_IMAGE;
  return {
    target: route.is_public ? `/trips/${id}` : `/TripDetail?id=${id}`,
    title: `${clean(route.name || "מסלול טיול", 90)} | ${SITE_NAME}`,
    description,
    image,
    url,
  };
}

export function renderSharePage(page: SharePage): string {
  const t = escapeHtml(page.title);
  const d = escapeHtml(page.description);
  const img = escapeHtml(page.image);
  const url = escapeHtml(page.url);
  const target = escapeHtml(page.target);
  return `<!DOCTYPE html>
<html lang="he" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${t}</title>
<meta name="description" content="${d}">
<meta name="robots" content="noindex">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${SITE_NAME}">
<meta property="og:locale" content="he_IL">
<meta property="og:title" content="${t}">
<meta property="og:description" content="${d}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${img}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${t}">
<meta name="twitter:description" content="${d}">
<meta name="twitter:image" content="${img}">
<script>location.replace(${JSON.stringify(page.target).replace(/</g, "\\u003c")});</script>
</head>
<body style="font-family:Heebo,Arial,sans-serif;text-align:center;padding:48px 16px;color:#1a2e2a">
<p>${t}</p>
<p><a href="${target}" style="color:#0d9e6e;font-weight:700">לפתיחת המסלול</a></p>
</body>
</html>`;
}
