// Simple in-memory cache with TTL. Resets on serverless cold start.
// Mirrors the Router app's cache.ts behavior (no Redis dependency).

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

// On globalThis, not module scope: Next.js bundles each route separately, so a module-level Map
// was a different cache per route and cacheDeletePrefix from one route (e.g. rating a place)
// never reached the entries another route had cached (the place page).
const g = globalThis as typeof globalThis & { __routerMemCache?: Map<string, CacheEntry<unknown>> };
const store = (g.__routerMemCache ??= new Map<string, CacheEntry<unknown>>());

export function cacheGet<T>(key: string): T | null {
  const entry = store.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    store.delete(key);
    return null;
  }
  return entry.value as T;
}

export function cacheSet<T>(key: string, value: T, ttlSeconds: number): void {
  store.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
}

/** Drop every entry whose key starts with `prefix` (e.g. after a write). */
export function cacheDeletePrefix(prefix: string): void {
  for (const key of store.keys()) {
    if (key.startsWith(prefix)) store.delete(key);
  }
}
