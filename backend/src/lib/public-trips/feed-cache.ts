// In-memory cache for the community feed (GET /api/trips/public).
// Every write that can change what the feed shows (publish, edit, delete)
// must call invalidatePublicTripsCache(), or the author won't see the change.

import { cacheGet, cacheSet, cacheDeletePrefix } from "@/lib/cache/mem-cache";

const PREFIX = "public-trips:";
const TTL_SECONDS = 30;

export function getCachedFeed<T>(key: string): T | null {
  return cacheGet<T>(PREFIX + key);
}

export function setCachedFeed<T>(key: string, value: T): void {
  cacheSet(PREFIX + key, value, TTL_SECONDS);
}

export function invalidatePublicTripsCache(): void {
  cacheDeletePrefix(PREFIX);
}
