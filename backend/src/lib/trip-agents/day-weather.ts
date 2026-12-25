// The day's weather for the planner form: a short forecast for the area with one line of advice, and
// which pinned stops it makes risky. Same source and rules as agent 3 (Open-Meteo, free, no key).
// No forecast (too far ahead, or the source failed) is said as such; nothing is made up.

import {
  DESERT_FLOOD_MM, DESERT_FLOOD_PROB, HEAT_WARN_C, isDesert, MAX_FORECAST_DAYS_AHEAD, STREAM_WARN_MM, THUNDERSTORM_CODE, WIND_WARN_KMH,
  assessPlaceStrict, fetchOpenMeteo, type ConditionNote, type DayWeather, type WeatherFetcher,
} from "./conditions-agent";
import type { PinnedStop } from "./day-constraints";
import { conditionHe } from "./labels";

export interface PinRisk { key: string; name: string; codes: string[]; message: string }

/** Pinned stops the weather rules would have taken out. They stay in the day: the user decides. */
export function pinRisks(pins: { key: string; name: string; notes: ConditionNote[] }[]): PinRisk[] {
  return pins.flatMap(({ key, name, notes }) => {
    const codes = notes.filter((n) => n.severity === "reject").map((n) => n.code);
    if (!codes.length) return [];
    return [{ key, name, codes, message: `"${name}" עלול להיות מסוכן ביום הזה: ${codes.map(conditionHe).join(", ")}. העצירה נשארת במסלול, וכדאי לשקול להזיז או להחליף אותה.` }];
  });
}

export interface AreaWeather {
  available: boolean;
  /** Why there is no forecast. */
  reason?: "too_far" | "failed";
  tempMinC: number | null;
  tempMaxC: number | null;
  rainMm: number | null;
  rainProb: number | null;
  gustsKmh: number | null;
  storm: boolean;
  /** Hebrew, one short line. */
  advice: string;
}

export function weatherAdvice(w: DayWeather, desert: boolean): string {
  const rain = w.precipMm ?? 0;
  const prob = w.precipProb ?? 0;
  if ((w.weatherCode ?? 0) >= THUNDERSTORM_CODE) return "צפויה סופת רעמים. נעדיף אתרים מוגנים ונימנע מנחלים, חופים ותצפיות.";
  if (desert && (Math.max(rain, w.prevPrecipMm ?? 0) >= DESERT_FLOOD_MM || prob >= DESERT_FLOOD_PROB)) return "סכנת שיטפונות באזור מדברי. נימנע מנחלים ומערוצים.";
  if (Math.max(rain, w.prevPrecipMm ?? 0) >= STREAM_WARN_MM || prob >= 60) return "גשום. נוותר על מעיינות ונחלים ונעדיף אתרים היסטוריים ומקומות בטוחים.";
  if ((w.gustsKmh ?? 0) >= WIND_WARN_KMH) return "רוחות חזקות. נוותר על תצפיות חשופות וחופים.";
  if ((w.tempMaxC ?? 0) >= HEAT_WARN_C) return "חם. נעדיף מים וצל, והליכות רק מוקדם בבוקר.";
  if (prob >= 30) return "ייתכן גשם קל. כדאי לקחת מעיל.";
  if ((w.tempMaxC ?? 99) <= 14) return "קריר. כדאי להתלבש חם.";
  return "מזג אוויר נוח לטיול.";
}

const none = (reason: "too_far" | "failed"): AreaWeather => ({
  available: false, reason, tempMinC: null, tempMaxC: null, rainMm: null, rainProb: null, gustsKmh: null, storm: false,
  advice: reason === "too_far"
    ? "עדיין אין תחזית לתאריך הזה (היא זמינה עד כשבועיים מראש). ממשיכים בלי תחזית, וכדאי לבדוק שוב לפני היציאה."
    : "לא הצלחנו לקבל תחזית כרגע. אפשר להמשיך בלעדיה, וכדאי לבדוק שוב לפני היציאה.",
});

/** One forecast request for the area and the pinned places together. */
export async function checkDayWeather(
  area: { lat: number; lng: number }, date: string, pinned: PinnedStop[],
  deps: { today: string; fetchWeather?: WeatherFetcher },
): Promise<{ weather: AreaWeather; pinRisks: PinRisk[] }> {
  const ahead = Math.round((Date.parse(date) - Date.parse(deps.today)) / 86_400_000);
  if (ahead < 0 || ahead > MAX_FORECAST_DAYS_AHEAD) return { weather: none("too_far"), pinRisks: [] };
  let days: (DayWeather | null)[];
  try {
    days = await (deps.fetchWeather ?? fetchOpenMeteo)([area, ...pinned.map((p) => p.place)].map(({ lat, lng }) => ({ lat, lng })), date);
  } catch (err) {
    console.error("[day-weather] forecast failed", err);
    return { weather: none("failed"), pinRisks: [] };
  }
  const w = days[0];
  return {
    weather: !w || w.tempMaxC === null ? none("failed") : {
      available: true, tempMinC: w.tempMinC ?? null, tempMaxC: w.tempMaxC, rainMm: w.precipMm, rainProb: w.precipProb, gustsKmh: w.gustsKmh,
      storm: (w.weatherCode ?? 0) >= THUNDERSTORM_CODE, advice: weatherAdvice(w, isDesert(area.lat, area.lng)),
    },
    pinRisks: pinRisks(pinned.map((p, i) => ({ key: p.key, name: p.place.name, notes: assessPlaceStrict(p.place, days[i + 1] ?? null) }))),
  };
}
