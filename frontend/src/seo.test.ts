import { describe, it, expect } from 'vitest';
import { PAGE_SEO, SITE_URL, applySeo, canonicalUrl } from './seo';
import app from './App.tsx?raw';
import vercelJson from '../vercel.json?raw';
import sitemap from '../public/sitemap.xml?raw';

const routes = [...app.matchAll(/<Route path="([^"]+)"/g)].map(m => m[1]).filter(p => p !== '*');
const pageNames = [...app.matchAll(/<Wrap name="([^"]+)"/g)].map(m => m[1]);
const vercel = JSON.parse(vercelJson) as { rewrites: { source: string; destination: string }[] };
const sitemapPaths = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => new URL(m[1]).pathname);

describe('routing config', () => {
  it('vercel.json serves the app for exactly the routes App.tsx knows (others get a real 404)', () => {
    const sources = vercel.rewrites.filter(r => r.destination === '/index.html').map(r => r.source);
    // Routes the server answers (the app route is only a fallback for an old service worker).
    const proxied = vercel.rewrites.filter(r => /^https:\/\//.test(r.destination)).map(r => r.source);
    expect(new Set(sources)).toEqual(new Set(routes.filter(r => !proxied.includes(r))));
  });

  it('sends the short share link to the backend (link-preview card)', () => {
    const r = vercel.rewrites.find(x => x.source === '/r/:id');
    expect(r?.destination).toMatch(/^https:\/\/[^/]+\/api\/share\/route\/:id$/);
    expect(routes).toContain('/r/:id');
  });

  it('never sends /api or files to the app shell', () => {
    for (const r of vercel.rewrites) expect(r.source).not.toMatch(/^\/api|\(\.\*\)|\.(xml|txt)$/);
  });
});

describe('PAGE_SEO', () => {
  it('has an entry for every page name in App.tsx', () => {
    expect(pageNames.filter(n => !PAGE_SEO[n])).toEqual([]);
  });

  it('sitemap lists only real, indexable routes', () => {
    const indexable = new Map<string, boolean>();
    for (const m of app.matchAll(/<Route path="([^"]+)"[^\n]*?<Wrap name="([^"]+)"/g)) indexable.set(m[1], !PAGE_SEO[m[2]].noindex);
    for (const p of sitemapPaths) {
      const route = p === '/' ? '/' : p;
      expect(routes, p).toContain(route);
      expect(indexable.get(route), p).toBe(true);
    }
  });
});

describe('applySeo', () => {
  it('sets title, description, canonical and absolute social image', () => {
    applySeo({ title: 'עין גדי', description: 'שמורת טבע', image: '/img/a.jpg' }, { pathname: '/POIDetail', search: '?id=12&tab=reviews' });
    expect(document.title).toBe('עין גדי | ראוטר');
    const meta = (sel: string) => document.head.querySelector<HTMLMetaElement>(sel)?.content;
    expect(meta('meta[name="description"]')).toBe('שמורת טבע');
    expect(meta('meta[name="robots"]')).toBe('index, follow');
    expect(document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href).toBe(`${SITE_URL}/POIDetail?id=12`);
    expect(meta('meta[property="og:image"]')).toBe(`${SITE_URL}/img/a.jpg`);
    expect(meta('meta[name="twitter:card"]')).toBe('summary_large_image');
  });

  it('marks private pages noindex and keeps a single tag per key', () => {
    applySeo(PAGE_SEO.Profile, { pathname: '/Profile', search: '' });
    applySeo(PAGE_SEO.NotFound, { pathname: '/Map', search: '' });
    expect(document.head.querySelectorAll('meta[name="robots"]')).toHaveLength(1);
    expect(document.head.querySelector<HTMLMetaElement>('meta[name="robots"]')?.content).toBe('noindex, nofollow');
  });

  it('canonical drops tracking params', () => {
    expect(canonicalUrl('/Explore', '?utm_source=x')).toBe(`${SITE_URL}/Explore`);
  });
});
