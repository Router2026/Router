import { describe, it, expect, vi, afterEach } from 'vitest';
import { absoluteImage, escapeAttr, injectOg, minimalHtml, placeOg, shorten, tripOg } from './og';
import { GET } from '../og';

const ORIGIN = 'https://router.example';
const FALLBACK = `${ORIGIN}/pwa-icon.jpg`;

const PAGE = `<!doctype html><html><head>
<title>ראוטר | טיולים בטבע ישראל</title>
<meta name="description" content="generic" />
<meta property="og:title" content="generic" />
<meta property="og:description" content="generic" />
<meta property="og:url" content="https://router.example/" />
<meta property="og:image" content="https://router.example/pwa-icon.jpg" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="generic" />
<meta name="twitter:description" content="generic" />
<meta name="twitter:image" content="https://router.example/pwa-icon.jpg" />
</head><body><div id="root"></div></body></html>`;

describe('helpers', () => {
  it('escapes attribute text', () => {
    expect(escapeAttr(`"a" <b> & c`)).toBe('&quot;a&quot; &lt;b&gt; &amp; c');
  });

  it('shortens long text at a word', () => {
    const out = shorten('מילה '.repeat(100), 50);
    expect(out.length).toBeLessThanOrEqual(50);
    expect(out.endsWith('…')).toBe(true);
    expect(shorten('  קצר\n מאוד ')).toBe('קצר מאוד');
  });

  it('keeps only usable image URLs', () => {
    expect(absoluteImage('https://cdn/x.jpg', ORIGIN)).toBe('https://cdn/x.jpg');
    expect(absoluteImage('/img/x.jpg', ORIGIN)).toBe(`${ORIGIN}/img/x.jpg`);
    expect(absoluteImage('//evil/x.jpg', ORIGIN)).toBeNull();
    expect(absoluteImage('javascript:alert(1)', ORIGIN)).toBeNull();
    expect(absoluteImage('', ORIGIN)).toBeNull();
    expect(absoluteImage(null, ORIGIN)).toBeNull();
  });
});

describe('placeOg', () => {
  it('uses the place name, description and main image', () => {
    const og = placeOg({ id: 12, name: 'עין גדי', description: 'שמורת טבע', main_image: 'https://cdn/eg.jpg' }, ORIGIN, FALLBACK);
    expect(og).toEqual({
      title: 'עין גדי | ראוטר',
      description: 'שמורת טבע',
      url: `${ORIGIN}/POIDetail?id=12`,
      image: 'https://cdn/eg.jpg',
    });
  });

  it('falls back to the first image, then the site icon, and writes a description', () => {
    expect(placeOg({ id: 1, name: 'א', images: ['https://cdn/1.jpg'] }, ORIGIN, FALLBACK)?.image).toBe('https://cdn/1.jpg');
    const og = placeOg({ id: 1, name: 'א', region_name: 'גליל' }, ORIGIN, FALLBACK);
    expect(og?.image).toBe(FALLBACK);
    expect(og?.description).toContain('גליל');
  });

  it('returns null without a name', () => {
    expect(placeOg(null, ORIGIN, FALLBACK)).toBeNull();
    expect(placeOg({ id: 1 }, ORIGIN, FALLBACK)).toBeNull();
  });
});

describe('tripOg', () => {
  it('lists the stops and keeps the key in the URL', () => {
    const og = tripOg({
      id: 5, name: 'יום בגליל', region: 'הגליל',
      stops: [{ poi_name: 'א' }, { poi_name: 'ב', main_image: 'https://cdn/b.jpg' }],
    }, ORIGIN, FALLBACK, 'KEY_abc');
    expect(og?.title).toBe('יום בגליל | ראוטר');
    expect(og?.description).toBe('מסלול טיול בהגליל · 2 עצירות: א, ב');
    expect(og?.url).toBe(`${ORIGIN}/TripDetail?id=5&s=KEY_abc`);
    expect(og?.image).toBe('https://cdn/b.jpg');
  });

  it('prefers the trip description and drops a missing key', () => {
    const og = tripOg({ id: 5, name: 'ט', description: 'תיאור', stops: [] }, ORIGIN, FALLBACK, null);
    expect(og?.description).toBe('תיאור');
    expect(og?.url).toBe(`${ORIGIN}/TripDetail?id=5`);
    expect(og?.image).toBe(FALLBACK);
  });
});

describe('injectOg', () => {
  const og = { title: 'עין "גדי" | ראוטר', description: 'תיאור <b>', url: `${ORIGIN}/POIDetail?id=1&x=2`, image: 'https://cdn/a.jpg' };

  it('replaces the title and every social tag, escaped', () => {
    const out = injectOg(PAGE, og);
    expect(out).toContain('<title>עין &quot;גדי&quot; | ראוטר</title>');
    expect(out).toContain('<meta property="og:title" content="עין &quot;גדי&quot; | ראוטר" />');
    expect(out).toContain('<meta name="twitter:description" content="תיאור &lt;b&gt;" />');
    expect(out).toContain(`<meta property="og:url" content="${ORIGIN}/POIDetail?id=1&amp;x=2" />`);
    expect(out).toContain('<meta property="og:image" content="https://cdn/a.jpg" />');
    expect(out).not.toContain('content="generic"');
    expect(out).toContain('<meta name="twitter:card" content="summary_large_image" />');
    expect(out).toContain('<div id="root"></div>');
  });

  it('adds tags the page lacks, and builds a bare page', () => {
    const out = injectOg('<html><head><title>x</title></head></html>', og);
    expect(out).toContain('<meta property="og:image" content="https://cdn/a.jpg" />');
    expect(minimalHtml(og)).toContain(`<a href="${ORIGIN}/POIDetail?id=1&amp;x=2">`);
  });

  it('is not confused by $ patterns in the content', () => {
    const out = injectOg(PAGE, { ...og, title: "a $& b $' c" });
    expect(out).toContain('<title>a $&amp; b $\' c</title>');
  });
});

describe('GET /api/og', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  function stubFetch(routes: Record<string, { status?: number; body: unknown }>) {
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (u: string) => {
      calls.push(u);
      const hit = routes[u];
      if (!hit) return new Response('nope', { status: 404 });
      const text = typeof hit.body === 'string' ? hit.body : JSON.stringify(hit.body);
      return new Response(text, { status: hit.status ?? 200 });
    }));
    return calls;
  }

  it('serves index.html with the place filled in', async () => {
    vi.stubEnv('VITE_API_URL', 'https://api.example');
    stubFetch({
      [`${ORIGIN}/index.html`]: { body: PAGE },
      'https://api.example/api/locations/12': { body: { data: { id: 12, name: 'עין גדי', main_image: 'https://cdn/eg.jpg' }, error: null } },
    });
    const res = await GET(new Request(`${ORIGIN}/api/og?page=poi&id=12`));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    const html = await res.text();
    expect(html).toContain('<meta property="og:title" content="עין גדי | ראוטר" />');
    expect(html).toContain('<div id="root"></div>');
  });

  it('passes the trip key on to the backend', async () => {
    vi.stubEnv('VITE_API_URL', 'https://api.example');
    const calls = stubFetch({
      [`${ORIGIN}/index.html`]: { body: PAGE },
      'https://api.example/api/routes/5?s=KEY_abc': { body: { data: { id: 5, name: 'יום בגליל', stops: [] } } },
    });
    const html = await (await GET(new Request(`${ORIGIN}/api/og?page=trip&id=5&s=KEY_abc`))).text();
    expect(calls).toContain('https://api.example/api/routes/5?s=KEY_abc');
    expect(html).toContain('יום בגליל | ראוטר');
  });

  it('shows the generic page when the trip is not open to the link', async () => {
    vi.stubEnv('VITE_API_URL', 'https://api.example');
    stubFetch({ [`${ORIGIN}/index.html`]: { body: PAGE } });
    const res = await GET(new Request(`${ORIGIN}/api/og?page=trip&id=5`));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.text()).toBe(PAGE);
  });

  it('names the user on a shared profile', async () => {
    vi.stubEnv('VITE_API_URL', 'https://api.example');
    stubFetch({
      [`${ORIGIN}/index.html`]: { body: PAGE },
      'https://api.example/api/users/by-name/hasayir': { body: { data: { profile: { name: 'הסייר', username: 'hasayir', avatar_url: 'data:image/png;base64,x' }, trips: [{}, {}] } } },
    });
    const html = await (await GET(new Request(`${ORIGIN}/api/og?page=user&u=hasayir`))).text();
    expect(html).toContain('<meta property="og:title" content="הסייר | ראוטר" />');
    expect(html).toContain(`<meta property="og:url" content="${ORIGIN}/u/hasayir" />`);
    expect(html).toContain('2 מסלולי טיול');
    expect(html).toContain(`<meta property="og:image" content="${FALLBACK}" />`); // an inline picture can't be a preview
  });

  it('ignores a bad id without calling the backend', async () => {
    const calls = stubFetch({ [`${ORIGIN}/index.html`]: { body: PAGE } });
    const res = await GET(new Request(`${ORIGIN}/api/og?page=poi&id=1;drop`));
    expect(await res.text()).toBe(PAGE);
    expect(calls).toEqual([`${ORIGIN}/index.html`]);
  });

  it('redirects home when nothing can be fetched', async () => {
    stubFetch({});
    const res = await GET(new Request(`${ORIGIN}/api/og?page=poi&id=12`));
    expect(res.status).toBe(302);
  });
});
