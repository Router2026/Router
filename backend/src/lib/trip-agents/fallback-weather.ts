// Weather for the route planner's backup (the non-AI planner in lib/ai-route/generate.ts), which runs
// when the trip agents fail, time out or the daily AI budget is spent. It uses agent 3's rules, which
// are plain code: places the weather rules out (flash floods, heavy rain in streams, extreme heat)
// are removed before the planner picks stops, and the day's warnings are reported like the agents'.

import type { ApiRouteStop, RouteConditions } from "@/lib/ai-route/http";
import type { Candidate } from "@/lib/ai-route/types";
import { bucketIntent } from "./bucket";
import { runConditionsAgent, type ConditionNote, type WeatherFetcher } from "./conditions-agent";
import { conditionHe, REJECT_CODES } from "./labels";
import { SAFETY_FOOTER } from "./summary-agent";
import type { PoiCandidate } from "./types";

/** Every place in the region was ruled out by the weather on that day. */
export class WeatherBlockedError extends Error {
  constructor(readonly date: string) {
    super(`every candidate was ruled out by the weather on ${date}`);
    this.name = "WeatherBlockedError";
  }
}

export interface WeatherCheck {
  kept: Candidate[];
  date: string;
  forecastAvailable: boolean;
  rejected: { name: string; codes: string[] }[];
  /** Warning-level notes (rain, heat, wind) per kept place, by location id. */
  notes: Map<number, ConditionNote[]>;
  /** Water places left out because rain is expected there (see preferDryOnRain). */
  rainAvoided?: string[];
}

/** Places a rainy day spoils (wet, muddy or closed): swapped out on a rain warning when possible. */
const RAIN_SPOILED = new Set(["מעיין", "מים", "נחל", "חוף"]);

/**
 * On a rain warning, leave out water places (springs, streams, beaches) when at least `needed`
 * other places remain; otherwise keep them (the warnings still tell the traveler).
 */
export function preferDryOnRain(check: WeatherCheck, needed: number): WeatherCheck {
  const rainy = (c: Candidate) => RAIN_SPOILED.has(c.category) && (check.notes.get(c.locationId) ?? []).some((n) => n.code === "rain");
  const dry = check.kept.filter((c) => !rainy(c));
  if (dry.length === check.kept.length || dry.length < needed) return check;
  return { ...check, kept: dry, rainAvoided: check.kept.filter(rainy).map((c) => c.name) };
}

export function toPoi(c: Candidate): PoiCandidate {
  return {
    id: c.locationId, name: c.name, category: c.category, regionName: null, lat: c.lat, lng: c.lng,
    durationMinutes: c.durationMinutes, difficulty: c.difficulty, hasWater: c.hasWater,
    waterSeasonal: c.waterSeasonal, hasShade: c.hasShade, accessible: c.accessible, rating: c.rating,
    description: c.description, mainImage: c.mainImage, sources: ["postgis"],
  };
}

export async function checkCandidatesWeather(
  candidates: Candidate[],
  date: string,
  deps: { today: string; fetchWeather?: WeatherFetcher },
): Promise<WeatherCheck> {
  const report = await runConditionsAgent(bucketIntent(candidates.length, date), candidates.map(toPoi), [], deps);
  const approved = new Set(report.approved.map((a) => a.place.id));
  return {
    kept: candidates.filter((c) => approved.has(c.locationId)),
    date: report.date,
    forecastAvailable: report.forecastAvailable,
    rejected: report.rejected.map((r) => ({ name: r.place.name, codes: r.notes.filter((n) => REJECT_CODES.has(n.code)).map((n) => n.code) })),
    notes: new Map(report.approved.map((a) => [a.place.id, a.notes.filter((n) => n.severity === "warning" && n.code !== "no_forecast")])),
  };
}

/** The same shape the agents return, for the stops the backup planner chose. */
export function fallbackRouteConditions(check: WeatherCheck, stops: Pick<ApiRouteStop, "location_id" | "poi_name">[]): RouteConditions {
  const warnings = [
    ...check.rejected.map((r) => `${r.name} הוצא מהמסלול: ${r.codes.length ? r.codes.map(conditionHe).join(", ") : "תנאי מזג האוויר"}`),
    ...stops.flatMap((s) => {
      const notes = check.notes.get(s.location_id ?? 0) ?? [];
      return notes.length ? [`${s.poi_name}: ${notes.map((n) => conditionHe(n.code)).join(", ")}`] : [];
    }),
  ];
  if (check.rainAvoided?.length) {
    warnings.unshift(`צפוי גשם, אז העדפנו מקומות שלא תלויים במים ובנחלים (לא נכללו: ${check.rainAvoided.slice(0, 5).join(", ")}${check.rainAvoided.length > 5 ? " ועוד" : ""}).`);
  }
  if (!check.forecastAvailable) {
    warnings.unshift("עדיין אין תחזית לתאריך הזה (היא זמינה עד כשבועיים מראש), אז מזג האוויר לא נבדק. כדאי לבדוק שוב לפני היציאה.");
  }
  return { date: check.date, forecast_available: check.forecastAvailable, note: null, warnings, safety: SAFETY_FOOTER.he };
}
