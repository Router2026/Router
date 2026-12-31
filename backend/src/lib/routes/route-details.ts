// The facts a creator can state about a route (migration 0036), and one spelling for the older ones.
// null always means "not said": nothing is filled in for the creator.

export const SEASONS = ["אביב", "קיץ", "סתיו", "חורף"] as const;

export interface PracticalDetails {
  best_seasons?: string[] | null;
  entry_cost?: "free" | "paid" | null;
  needs_booking?: boolean | null;
  is_circular?: boolean | null;
}

const GROUPS: Record<string, string> = { couple: "זוג", family: "משפחה", friends: "חברים", solo: "יחיד" };

const text = (v: unknown, max: number): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

/** "קל - משפחות" said who the route is for inside its difficulty, so a couple's easy route read "families". */
export function normalizeDifficulty(v: unknown): string | null {
  const s = text(v, 50);
  return s === "קל - משפחות" ? "קל" : s;
}

export function normalizeGroup(v: unknown): string | null {
  const s = text(v, 100);
  return s ? GROUPS[s] ?? s : null;
}

/** The columns to write for the details present in `data`; unknown values count as "not said". */
export function detailColumns(data: PracticalDetails): [column: string, value: unknown][] {
  const out: [string, unknown][] = [];
  const bool = (v: unknown) => (typeof v === "boolean" ? v : null);
  if (data.best_seasons !== undefined) {
    const list = Array.isArray(data.best_seasons) ? SEASONS.filter((s) => data.best_seasons!.includes(s)) : [];
    out.push(["best_seasons", list.length ? list : null]);
  }
  if (data.entry_cost !== undefined) out.push(["entry_cost", data.entry_cost === "free" || data.entry_cost === "paid" ? data.entry_cost : null]);
  if (data.needs_booking !== undefined) out.push(["needs_booking", bool(data.needs_booking)]);
  if (data.is_circular !== undefined) out.push(["is_circular", bool(data.is_circular)]);
  return out;
}
