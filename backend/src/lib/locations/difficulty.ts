// The difficulty values a place may have (null = not rated). Same list as the admin and
// contribute forms in the frontend.
export const DIFFICULTIES = ["קל - משפחות", "קל", "בינוני", "מאתגר", "קשה", "אקסטרים"] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

export function isDifficulty(v: unknown): v is Difficulty {
  return typeof v === "string" && (DIFFICULTIES as readonly string[]).includes(v);
}
