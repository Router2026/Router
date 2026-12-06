// Storage sweep logic (scripts/cleanup-media.ts): which stored files no row points at.
import type { R2Object } from "./r2Client";

/** Only folders this app uploads to (location media and the generic /api/media/upload). */
export const CLEANUP_PREFIXES = ["locations/", "pending/"] as const;

/**
 * Objects to delete: under a cleanup prefix, older than minAgeDays (an upload is stored before
 * the form that uses it is saved), and not referenced by any row.
 */
export function findOrphanObjects(
  objects: readonly R2Object[],
  referencedKeys: ReadonlySet<string>,
  now: Date,
  minAgeDays: number,
): R2Object[] {
  const cutoff = now.getTime() - minAgeDays * 24 * 60 * 60 * 1000;
  return objects.filter(o =>
    CLEANUP_PREFIXES.some(p => o.key.startsWith(p))
    && o.lastModified.getTime() < cutoff
    && !referencedKeys.has(o.key));
}

/**
 * True for a database on this machine (a local copy). The R2 bucket is shared with
 * production, so a sweep that judges "unused" by a local DB would delete files production uses.
 */
export function isLocalDatabaseUrl(databaseUrl: string | undefined): boolean {
  if (!databaseUrl) return false;
  let host: string;
  try {
    host = new URL(databaseUrl).hostname.toLowerCase();
  } catch {
    return false;
  }
  return host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]" || host === "host.docker.internal";
}
