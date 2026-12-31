// Completing a place's name while it is typed. Names from the DB only: no embeddings, no
// translation and no Google calls, so it is cheap enough to run on every pause in typing.

import { rawDb } from "@/lib/db/raw-client";
import { LIST_COLUMNS, rowToLocationSlim } from "./location-service";

export const SUGGEST_MIN_CHARS = 2;
/** The longest name in the catalogue is under 40 characters: a longer text is a free search. */
export const SUGGEST_MAX_CHARS = 60;
export const SUGGEST_MAX = 10;
const MAX_WORDS = 6;

// Quotes and vowel points vanish (סמ"ר = סמר), any other punctuation is a space (בר-לב = בר לב).
// Must stay the same as NAME_SQL. The maqaf (05BE) sits among the vowel points but separates words.
const DROPPED = "'\"`’‘“”׳״\\u0591-\\u05BD\\u05BF-\\u05C7";
const NAME_SQL = `btrim(regexp_replace(regexp_replace(lower(l.name), $1, '', 'g'), '[^א-תa-z0-9]+', ' ', 'g'))`;

export function normalizeName(text: string): string {
  return text.toLowerCase().replace(new RegExp(`[${DROPPED}]`, "g"), "").replace(/[^א-תa-z0-9]+/g, " ").trim();
}

/**
 * Best first: the exact name; then places of `region`; then names that start with the text, that
 * have it at the start of a word, and that have all its words. A word may carry the article
 * ("תנור" finds "התנור"), but the middle of a word never counts ("רמון" is not "חרמון").
 */
export function buildSuggestSql(q: string, opts: { region?: string; limit: number }): { sql: string; params: unknown[] } | null {
  const text = normalizeName(q);
  if (q.length > SUGGEST_MAX_CHARS || text.length < SUGGEST_MIN_CHARS) return null;
  // Letters, digits and spaces only from here on: safe in LIKE and in a regex.
  const words = [...new Set(text.split(" "))].slice(0, MAX_WORDS).map((w) => `(^| )ה?${w}`);
  return {
    sql: `
WITH named AS (SELECT l.id, ${NAME_SQL} AS name FROM locations l WHERE NOT (l.latitude = 0 AND l.longitude = 0)),
matched AS (
  SELECT id, length(name) AS len,
         CASE WHEN name = $2 THEN 4 WHEN name LIKE $2 || '%' THEN 3 WHEN name ~ $3 THEN 2 ELSE 1 END AS tier
  FROM named WHERE name ~ ALL($4::text[])
)
SELECT ${LIST_COLUMNS}
FROM matched m
JOIN locations l ON l.id = m.id
LEFT JOIN regions r ON r.id = l.region_id
ORDER BY (m.tier = 4) DESC, COALESCE(r.name = $5 OR r.slug = $5, false) DESC, m.tier DESC,
         l.is_featured DESC NULLS LAST, l.average_rating DESC NULLS LAST, m.len, l.id
LIMIT $6`,
    params: [`[${DROPPED}]`, text, `(^| )ה?${text}`, words, opts.region ?? null, opts.limit],
  };
}

export async function suggestLocations(q: string, opts: { region?: string; limit: number }) {
  const query = buildSuggestSql(q, opts);
  if (!query) return [];
  const { rows } = await rawDb.query(query.sql, query.params);
  return rows.map((row) => rowToLocationSlim(row));
}
