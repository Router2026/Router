// Spellings of the same category / difficulty that crept in from imports and community forms.
// Filters and the filter lists use the canonical value; scripts/data-integrity.ts --fix-aliases
// rewrites stored rows.

/** alias → canonical category */
export const CATEGORY_ALIASES: Readonly<Record<string, string>> = {
  "היסטוריה": "אתר היסטורי",
  "אתר היסטוריה": "אתר היסטורי",
  "מצפור": "מצפה",
  "תצפית": "מצפה",
};

/** alias → canonical difficulty */
export const DIFFICULTY_ALIASES: Readonly<Record<string, string>> = {
  "קל - משפחות": "קל",
  "קלה": "קל",
  "בינונית": "בינוני",
};

export const canonicalCategory = (c: string): string => CATEGORY_ALIASES[c] ?? c;
export const canonicalDifficulty = (d: string): string => DIFFICULTY_ALIASES[d] ?? d;

/** A filter value plus every alias of it, for `= ANY(...)` matches. */
export function withAliases(values: readonly string[], aliases: Readonly<Record<string, string>>): string[] {
  const out = new Set<string>();
  for (const v of values) {
    const canon = aliases[v] ?? v;
    out.add(canon);
    for (const [alias, target] of Object.entries(aliases)) if (target === canon) out.add(alias);
  }
  return [...out];
}
