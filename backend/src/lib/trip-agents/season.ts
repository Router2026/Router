// Springs, pools and wet streams are for getting into the water, and in winter it is too cold for that.
// So from November to March they aren't picked unless the user asked for water or for the place itself;
// one that is in the day anyway is a visit beside the water, and no text suggests going in.

import type { PoiCandidate } from "./types";

type Place = Pick<PoiCandidate, "name" | "category"> & { hasWater?: boolean };

export function isColdSeason(date: string): boolean {
  const month = Number(date.slice(5, 7));
  return month >= 11 || (month >= 1 && month <= 3);
}

/** Hot springs are at their best in winter. */
const HOT_SPRING = /(?<![א-ת])(?:חמי|חמת|מעיינות חמים)(?![א-ת])/;

export const isHotSpring = (p: Place) => HOT_SPRING.test(p.name);

const isBathing = (p: Place) =>
  (p.category === "מעיין" || p.category === "מים" || (p.category === "נחל" && !!p.hasWater)) && !isHotSpring(p);

/** A place whose point is the water, on a day too cold for it. A beach isn't one: a winter walk there is fine. */
export const isColdWater = (p: Place, date: string): boolean => isColdSeason(date) && isBathing(p);

/** Here the traveller should hear "don't go in": the places above, and beaches. */
export const needsColdNote = (p: Place, date: string): boolean => isColdWater(p, date) || (isColdSeason(date) && p.category === "חוף");

/** "מסלול מים" / needs_water: the user asked for water. */
export function wantsWater(intent: { needs_water?: boolean; styles?: readonly string[] }): boolean {
  return !!intent.needs_water || !!intent.styles?.includes("water");
}

/** Leaves cold-water places out. With `needed`, only when at least that many others remain. */
export function withoutColdWater<T extends Place>(places: T[], intent: { date: string; needs_water?: boolean; styles?: readonly string[] }, needed = 0): T[] {
  if (wantsWater(intent)) return places;
  const dry = places.filter((p) => !isColdWater(p, intent.date));
  return dry.length >= needed ? dry : places;
}

const BATHING = new RegExp([
  "נעלי[- ]ה?מים", "בגדי?[- ]ים", "מגב(?:ת|ות)(?![א-ת])",
  // Any person or tense: "לטבול", "נטבול", "תשכשכו", "הטבילה".
  "(?<![א-ת])[ולבהשמנתיאכ]*(?:טבול|טבלו|טביל|טובל|שחות|שחי?יה|שוחים|שכשוך|שכשכ|שכשך|שתכשכ|שתכשך|רחצה|תרחצ|תרחץ|תרענן|תרעננ)",
  "(?:יכנס|יכנסו|כניסה|קפוץ|קפצו) (?:ל|אל ה)מים(?![א-ת])", "(?:משחקי?ם?|שחק|שחקו) (?:ב|ליד ה)מים(?![א-ת])",
  "water shoes", "\\bswim", "\\btowel", "\\b(?:dip|wad(?:e|ing)|paddl(?:e|ing))\\b",
].join("|"), "i");
const WARNS = /(?<![א-ת])[ושכ]?(?:(?:לא|בלי|אין|אסור)(?![א-ת])|במקום (?=ל))|(?<![a-z])(?:not|no|don't|without|avoid|too cold)(?![a-z])/i;

/** In winter a sentence that suggests getting into the water goes out; one that warns against it stays. */
export function withoutBathing(text: string, plan: { stops: { place: Place }[] }, date: string): string {
  if (!isColdSeason(date) || !BATHING.test(text) || plan.stops.some((s) => isHotSpring(s.place))) return text;
  return text.split(/(?<=[.!?])\s+/).filter((x) => !BATHING.test(x) || WARNS.test(x)).join(" ");
}

export const COLD_WATER_TIP = {
  he: "המים קרים בעונה הזאת, אז נהנים מהמקום מבחוץ. כדאי לבוא בנעליים סגורות ובבגדים חמים.",
  en: "The water is cold this season, so enjoy the spot from beside it. Wear closed shoes and warm clothes.",
};
