// Hebrew wording for what the conditions (agent 3) and the planner (agent 4) report, shared by the
// smart build (bucket.ts) and the route planner form (wizard.ts).

import type { ConditionCode } from "./conditions-agent";

export const DROP_REASON_HE: Record<string, string> = {
  no_daylight: "לא נשאר מספיק אור יום למסלול הליכה",
  day_full: "לא נכנס ביום עד החשכה",
  too_many_stops: "יותר מדי עצירות ליום אחד",
  second_hard_hike: "מסלול מאתגר שני באותו יום",
  hiking_limit: "יותר מדי שעות הליכה ביום אחד",
  too_far: "רחוק מדי מהעצירה הקודמת",
  past_end_time: "לא נכנס עד שעת הסיום",
};

export const CONDITION_HE: Record<ConditionCode, string> = {
  flash_flood_risk: "סכנת שיטפונות בנחל מדברי",
  heavy_rain_streams: "גשם כבד בנחלים",
  extreme_heat_hard_hike: "חום כבד במסלול מאתגר",
  extreme_heat_exposed: "חום כבד במקום ללא צל",
  rain: "צפוי גשם",
  heat: "חם מאוד",
  strong_wind: "רוחות חזקות",
  rain_water_site: "גשם באתר מים — סכנת שיטפון והחלקה",
  wind_exposed: "רוח חזקה במקום חשוף",
  storm: "סופת רעמים",
  cold_water: "המים קרים בעונה הזאת, ביקור בלי להיכנס למים",
  after_dark: "הליכה אחרי השקיעה",
  no_forecast: "אין עדיין תחזית",
};

/** Codes that take a place out of the plan (severity "reject" in conditions-agent.ts). */
export const REJECT_CODES: ReadonlySet<string> = new Set<ConditionCode>([
  "flash_flood_risk", "heavy_rain_streams", "extreme_heat_hard_hike", "extreme_heat_exposed",
  "rain_water_site", "wind_exposed", "storm",
]);

export function conditionHe(code: string): string {
  return CONDITION_HE[code as ConditionCode] ?? code;
}
