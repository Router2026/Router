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
