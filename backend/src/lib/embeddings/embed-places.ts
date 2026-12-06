import { rawDb } from "@/lib/db/raw-client";
import { getEmbeddingProvider } from "./provider";
import { syncLocationEmbeddings } from "./sync";

// Keep Explore's semantic search in step with places added or edited from the app.
// Called through next/server after(), so it runs once the response is sent. It never throws:
// a place that fails here is picked up by the next `npm run embed:sync`.
// Unchanged text is skipped by hash, so calling it after an edit that touched only photos costs nothing.

/** Embed these locations if their text changed (or they have no embedding yet). */
export async function embedPlaces(ids: number[]): Promise<void> {
  if (!ids.length) return;
  try {
    const r = await syncLocationEmbeddings(rawDb, getEmbeddingProvider(), { ids });
    if (r.failed) console.warn(`[embed places] ${r.failed} of ${ids.length} failed; embed:sync will retry`);
  } catch (err) {
    console.warn("[embed places]", err instanceof Error ? err.message : err);
  }
}

/** The map place made from an approved community POI. */
export async function embedCommunityPlace(poiId: number): Promise<void> {
  try {
    const { rows } = await rawDb.query<{ id: number }>(
      `SELECT id FROM locations WHERE source = 'community' AND source_id = $1`, [String(poiId)]);
    await embedPlaces(rows.map(r => r.id));
  } catch (err) {
    console.warn("[embed places]", err instanceof Error ? err.message : err);
  }
}
