/**
 * Link previews for shared places and trips.
 *
 * WhatsApp, Facebook, Telegram and the like read the page's meta tags without running JS, so
 * they only ever saw the generic tags in index.html. vercel.json sends those bots (by user agent)
 * to api/og.ts, which fills in the place or trip and returns index.html with these tags. People
 * never reach it: their requests take the normal rewrite to index.html.
 */

export interface OgInfo {
  title: string;
  description: string;
  url: string;
  image: string;
}

const MAX_DESCRIPTION = 200;

export function escapeAttr(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function shorten(text: string, max = MAX_DESCRIPTION): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).trim()}…`;
}

/** Absolute http(s) image URL, or null. Relative paths are taken from the site's origin. */
export function absoluteImage(src: unknown, origin: string): string | null {
  if (typeof src !== 'string' || !src.trim()) return null;
  const s = src.trim();
  if (/^https?:\/\//i.test(s)) return s;
  if (s.startsWith('/') && !s.startsWith('//')) return `${origin}${s}`;
  return null;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export function placeOg(p: any, origin: string, fallbackImage: string): OgInfo | null {
  if (!p || typeof p.name !== 'string' || !p.name.trim()) return null;
  const images = Array.isArray(p.images) ? p.images : [];
  const region = p.region_name || p.region;
  const description = typeof p.description === 'string' && p.description.trim()
    ? p.description
    : region ? `${p.name}, ${region}. פרטים, תמונות ודיווחים מהשטח בראוטר.` : 'פרטים, תמונות ודיווחים מהשטח בראוטר.';
  return {
    title: `${p.name.trim()} | ראוטר`,
    description: shorten(description),
    url: `${origin}/POIDetail?id=${encodeURIComponent(String(p.id))}`,
    image: absoluteImage(p.main_image, origin) ?? absoluteImage(images[0], origin) ?? fallbackImage,
  };
}

export function tripOg(t: any, origin: string, fallbackImage: string, key: string | null): OgInfo | null {
  if (!t || typeof t.name !== 'string' || !t.name.trim()) return null;
  const stops: any[] = Array.isArray(t.stops) ? t.stops : [];
  const region = t.region || t.region_name;
  const names = stops.map(s => s?.poi_name || s?.location_name).filter((n): n is string => typeof n === 'string' && !!n.trim());
  let description: string;
  if (typeof t.description === 'string' && t.description.trim()) {
    description = t.description;
  } else {
    const parts = [region ? `מסלול טיול ב${region}` : 'מסלול טיול'];
    if (names.length) parts.push(`${names.length} עצירות: ${names.slice(0, 4).join(', ')}${names.length > 4 ? '…' : ''}`);
    description = parts.join(' · ');
  }
  const qs = new URLSearchParams({ id: String(t.id) });
  if (key) qs.set('s', key);
  const image = stops.map(s => absoluteImage(s?.main_image, origin)).find(Boolean) ?? fallbackImage;
  return {
    title: `${t.name.trim()} | ראוטר`,
    description: shorten(description),
    url: `${origin}/TripDetail?${qs.toString()}`,
    image,
  };
}
export function userOg(u: any, origin: string, fallbackImage: string): OgInfo | null {
  const p = u?.profile;
  if (!p || typeof p.name !== 'string' || !p.name.trim() || typeof p.username !== 'string') return null;
  const trips = Array.isArray(u.trips) ? u.trips.length : 0;
  const bio = typeof p.bio === 'string' && p.bio.trim();
  return {
    title: `${p.name.trim()} | ראוטר`,
    description: shorten(bio || (trips ? `${trips} מסלולי טיול ודיווחים מהשטח בקהילת ראוטר` : 'מטייל בקהילת ראוטר')),
    url: `${origin}/u/${encodeURIComponent(p.username)}`,
    image: absoluteImage(p.avatar_url, origin) ?? fallbackImage,
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

const TAGS: Array<[attr: 'property' | 'name', key: string, field: keyof OgInfo]> = [
  ['name', 'description', 'description'],
  ['property', 'og:title', 'title'],
  ['property', 'og:description', 'description'],
  ['property', 'og:url', 'url'],
  ['property', 'og:image', 'image'],
  ['name', 'twitter:title', 'title'],
  ['name', 'twitter:description', 'description'],
  ['name', 'twitter:image', 'image'],
];

/** index.html with its title and social tags set to `og`. Tags missing from the page are added. */
export function injectOg(html: string, og: OgInfo): string {
  // Replacer functions throughout: a name with "$&" or "$'" must not be read as a pattern.
  let out = html.replace(/<title>[^<]*<\/title>/i, () => `<title>${escapeAttr(og.title)}</title>`);
  const added: string[] = [];
  for (const [attr, key, field] of TAGS) {
    const tag = `<meta ${attr}="${key}" content="${escapeAttr(og[field])}" />`;
    const re = new RegExp(`<meta\\s+${attr}="${key.replace(/[.:]/g, '\\$&')}"[^>]*>`, 'i');
    if (re.test(out)) out = out.replace(re, () => tag);
    else added.push(tag);
  }
  if (added.length) out = out.replace(/<\/head>/i, () => `    ${added.join('\n    ')}\n  </head>`);
  return out;
}

/** Bare page for when index.html itself can't be fetched: the tags plus a link for anyone who lands here. */
export function minimalHtml(og: OgInfo): string {
  return injectOg(
    `<!doctype html>\n<html lang="he" dir="rtl">\n  <head>\n    <meta charset="UTF-8" />\n    <title></title>\n  </head>\n  <body><a href="${escapeAttr(og.url)}">${escapeAttr(og.title)}</a></body>\n</html>\n`,
    og,
  );
}
