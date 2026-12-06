// Deterministic stop selection used when the LLM fails, times out, or returns
// too few valid stops. Guarantees the user always gets a route built from DB data.

import { haversineMeters } from "./sequence";
import type { Candidate, LatLng, ValidatedStop } from "./types";

const FALLBACK_REASONING: Record<string, string> = {
  "מעיין": "עצירה מרעננת ליד המים, מתאימה למנוחה ולטבילה.",
  "נחל": "מסלול לאורך הנחל עם נוף ירוק ומים.",
  "מצפה": "נקודת תצפית עם נוף פתוח למרחקים.",
  "נוף": "נקודת תצפית עם נוף פתוח למרחקים.",
  "מים": "עצירה מרעננת ליד המים.",
  "היסטוריה": "אתר היסטורי מעניין עם סיפור מקומי.",
  "שמורת טבע": "שמורת טבע מומלצת באזור לטיול רגלי.",
  "יער": "פינה מוצלת ונעימה לפיקניק ולהליכה.",
  "מסלול": "מסלול הליכה מומלץ באזור.",
  "חוף": "חוף נעים למנוחה מול הים.",
  "אתר היסטורי": "אתר היסטורי מעניין עם סיפור מקומי.",
  "גיאולוגיה": "תופעה גיאולוגית מרשימה שכדאי לראות.",
};
const GENERIC_REASONING = "מקום מומלץ באזור שמתאים לסגנון הטיול.";

/** Distance multiplier for picking a category already in the route, to keep variety. */
const REPEAT_CATEGORY_PENALTY = 1.6;

export function fallbackReasoning(category: string): string {
  return FALLBACK_REASONING[category] ?? GENERIC_REASONING;
}

const INSIGHT_MAX_CHARS = 180;
const INSIGHT_MIN_CHARS = 25;

/**
 * A stop's line without a model: the opening of the place's own description (whole sentences up to
 * ~180 characters), so each stop reads differently. Falls back to the category line when the place
 * has no usable description.
 */
export function stopInsight(c: Pick<Candidate, "description" | "category">): string {
  const text = (c.description ?? "").replace(/\s+/g, " ").trim();
  if (text.length < INSIGHT_MIN_CHARS) return fallbackReasoning(c.category);
  const sentences = text.match(/[^.!?]+[.!?]+(?=\s|$)|[^.!?]+$/g) ?? [text];
  let out = "";
  for (const raw of sentences) {
    const sentence = raw.trim();
    if (out && out.length + 1 + sentence.length > INSIGHT_MAX_CHARS) break;
    out = out ? `${out} ${sentence}` : sentence;
  }
  if (out.length > INSIGHT_MAX_CHARS) {
    const cut = out.slice(0, INSIGHT_MAX_CHARS);
    out = `${cut.slice(0, Math.max(cut.lastIndexOf(" "), INSIGHT_MIN_CHARS)).replace(/[,;:\-–\s]+$/, "")}…`;
  }
  return out.length >= INSIGHT_MIN_CHARS ? out : fallbackReasoning(c.category);
}

function toStop(c: Candidate): ValidatedStop {
  return { candidate: c, reasoning: stopInsight(c), visitMinutes: c.durationMinutes };
}

/**
 * Greedy geographic cluster: start from the first candidate (already ranked
 * nearest-to-start / best by the DB query), then repeatedly add the nearest
 * unused candidate, penalizing repeated categories.
 */
export function selectFallbackStops(
  candidates: readonly Candidate[],
  count: number,
  exclude: ReadonlySet<number> = new Set(),
  anchor: LatLng | null = null,
): ValidatedStop[] {
  const pool = candidates.filter((c) => !exclude.has(c.locationId));
  if (pool.length === 0 || count <= 0) return [];

  const picked: Candidate[] = [];
  const usedCategories = new Set<string>();
  let current: LatLng | null = anchor;

  while (picked.length < count && pool.length > 0) {
    let bestIdx = 0;
    if (current) {
      let bestScore = Number.POSITIVE_INFINITY;
      for (let i = 0; i < pool.length; i++) {
        const c = pool[i];
        const penalty = usedCategories.has(c.category) ? REPEAT_CATEGORY_PENALTY : 1;
        const score = haversineMeters(current, { lat: c.lat, lng: c.lng }) * penalty;
        if (score < bestScore) {
          bestScore = score;
          bestIdx = i;
        }
      }
    }
    const [chosen] = pool.splice(bestIdx, 1);
    picked.push(chosen);
    usedCategories.add(chosen.category);
    current = { lat: chosen.lat, lng: chosen.lng };
  }
  return picked.map(toStop);
}
