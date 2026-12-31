/**
 * GET /api/og?page=poi|trip&id=..[&s=..], ?page=user&u=<username>: index.html with the place's or trip's title,
 * description and photo in its meta tags. Only link-preview bots reach it (vercel.json); see
 * api/_lib/og.ts. A trip shows only when the link's key opens it (the backend checks the key),
 * so a preview never shows more than the link itself would.
 * Anything that fails falls back to the generic page, never an error.
 */
import { injectOg, minimalHtml, placeOg, tripOg, userOg, type OgInfo } from './_lib/og.js';

// Generous: a backend cold start can take a few seconds, and preview bots wait longer than that.
const API_TIMEOUT_MS = 5000;

function apiBase(origin: string): string {
  const env = (process.env.OG_API_URL || process.env.VITE_API_URL || '').replace(/\/$/, '');
  return `${env || origin}/api`;
}

async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url, { signal: AbortSignal.timeout(API_TIMEOUT_MS), headers: { accept: 'application/json' } });
  if (!res.ok) return null;
  const body = (await res.json()) as { data?: unknown } | null;
  return body && typeof body === 'object' && 'data' in body ? body.data : body;
}

async function findOg(params: URLSearchParams, origin: string, fallbackImage: string): Promise<OgInfo | null> {
  const page = params.get('page');
  if (page === 'user') {
    const name = params.get('u') ?? '';
    if (!name || name.length > 100) return null;
    return userOg(await getJson(`${apiBase(origin)}/users/by-name/${encodeURIComponent(name)}`), origin, fallbackImage);
  }
  const id = params.get('id') ?? '';
  if (!/^\d{1,12}$/.test(id)) return null;
  const base = apiBase(origin);
  if (page === 'poi') {
    return placeOg(await getJson(`${base}/locations/${id}`), origin, fallbackImage);
  }
  if (page === 'trip') {
    const raw = params.get('s');
    const key = raw && /^[A-Za-z0-9_-]{1,64}$/.test(raw) ? raw : null;
    const qs = key ? `?s=${encodeURIComponent(key)}` : '';
    return tripOg(await getJson(`${base}/routes/${id}${qs}`), origin, fallbackImage, key);
  }
  return null;
}

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const origin = url.origin;
  const fallbackImage = `${origin}/pwa-icon.jpg`;

  const [og, page] = await Promise.all([
    findOg(url.searchParams, origin, fallbackImage).catch(() => null),
    fetch(`${origin}/index.html`, { signal: AbortSignal.timeout(API_TIMEOUT_MS) })
      .then(r => (r.ok ? r.text() : null))
      .catch(() => null),
  ]);

  let html: string;
  if (og && page) html = injectOg(page, og);
  else if (page) html = page;
  else if (og) html = minimalHtml(og);
  else return Response.redirect(`${origin}/`, 302);

  return new Response(html, {
    status: 200,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      // Previews may be cached briefly; a trip that stops being shared drops out within minutes.
      'cache-control': og ? 'public, max-age=0, s-maxage=300' : 'no-store',
      'x-robots-tag': url.searchParams.get('page') === 'trip' ? 'noindex' : 'all',
    },
  });
}

export function HEAD(request: Request): Promise<Response> {
  return GET(request).then(r => new Response(null, { status: r.status, headers: r.headers }));
}
