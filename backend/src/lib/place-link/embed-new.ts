import { rawDb } from "@/lib/db/raw-client";
import { getEmbeddingProvider, syncLocationEmbeddings } from "@/lib/embeddings";

/**
 * Embed just-created places so Explore's semantic search finds them.
 * Runs after the response; never throws. A place that fails here is picked up by the next
 * `npm run embed:sync`.
 */
export async function embedNewPlaces(ids: number[]): Promise<void> {
  try {
    const r = await syncLocationEmbeddings(rawDb, getEmbeddingProvider(), { ids });
    if (r.failed) console.warn(`[embed new places] ${r.failed} of ${ids.length} failed; embed:sync will retry`);
  } catch (err) {
    console.warn("[embed new places]", err instanceof Error ? err.message : err);
  }
}
