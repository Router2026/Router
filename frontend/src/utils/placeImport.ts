// Splitting pasted text into places to import, and spotting repeats inside the list.

/**
 * One entry per link. Text before a link (since the previous one) goes with it, because sharing
 * from the Google Maps app pastes "<name>\n<link>". With no links at all, each non-empty line is
 * a place name.
 */
export function splitEntries(text: string): string[] {
  const urls = [...text.matchAll(/https?:\/\/\S+/gi)];
  if (!urls.length) {
    return text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  }
  let from = 0;
  return urls.map(m => {
    const end = (m.index ?? 0) + m[0].length;
    const entry = text.slice(from, end).trim();
    from = end;
    return entry;
  });
}

interface Located { latitude: number; longitude: number; googlePlaceId: string | null }

/** Metres between two points (equirectangular: fine at these distances). */
function metres(a: Located, b: Located): number {
  const k = Math.PI / 180;
  const x = (b.longitude - a.longitude) * k * Math.cos(((a.latitude + b.latitude) / 2) * k);
  const y = (b.latitude - a.latitude) * k;
  return Math.sqrt(x * x + y * y) * 6_371_000;
}

/**
 * For each place, the index of an earlier one in the list that is the same place (same Google id,
 * or within 50 m), or -1. Unresolved entries are null.
 */
export function repeatsInList(places: ReadonlyArray<Located | null>, sameSpotM = 50): number[] {
  return places.map((p, i) => {
    if (!p) return -1;
    for (let j = 0; j < i; j++) {
      const q = places[j];
      if (!q) continue;
      if ((p.googlePlaceId && p.googlePlaceId === q.googlePlaceId) || metres(p, q) <= sameSpotM) return j;
    }
    return -1;
  });
}
