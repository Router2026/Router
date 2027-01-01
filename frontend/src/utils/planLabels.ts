// Hebrew labels for the trip agents' day plan (time slots, weather codes, why places were left
// out), and the plan's "left out" lines after the user's edits. Shared by the free-text planner
// and the route planner form.

import type { AgentAlternative, AgentPlan, AgentPlanStop, UnmetRequirement } from '../api';

export const SLOT_LABEL: Record<AgentPlanStop['slot'], string> = { morning: 'בוקר', midday: 'צהריים', afternoon: 'אחר הצהריים', sunset: 'שקיעה' };

export const CONDITION_LABEL: Record<string, string> = {
  flash_flood_risk: 'סכנת שיטפונות', heavy_rain_streams: 'גשם כבד', rain: 'צפוי גשם',
  extreme_heat_hard_hike: 'חום כבד', extreme_heat_exposed: 'חום כבד בלי צל', heat: 'יום חם',
  strong_wind: 'רוח חזקה', rain_water_site: 'גשם באתר מים', wind_exposed: 'רוח חזקה במקום חשוף', storm: 'סופת רעמים',
  cold_water: 'מים קרים, ביקור בלי להיכנס',
  after_dark: 'אחרי החשכה', no_forecast: 'אין עדיין תחזית',
};

export const DROP_LABEL: Record<string, string> = {
  no_daylight: 'לא נשאר אור יום', day_full: 'לא נכנס עד החשכה', too_many_stops: 'יותר מדי עצירות',
  second_hard_hike: 'מסלול מאתגר שני', hiking_limit: 'יותר מדי שעות הליכה',
  too_far: 'רחוק מדי מהעצירה הקודמת', past_end_time: 'לא נכנס עד שעת הסיום',
};

export const conditionsText = (codes: string[]) => codes.map((c) => CONDITION_LABEL[c] ?? c).join(', ');

/** The unmet requirements that still hold for the day on screen: a stop swapped away takes its own with it. */
export function openUnmet(plan: AgentPlan, stops: AgentPlanStop[]): UnmetRequirement[] {
  const inDay = new Set(stops.map((s) => s.id));
  return (plan.check?.unmet ?? []).filter((u) => {
    if (u.code === 'missing_water') return !stops.some((s) => s.hasWater);
    return u.placeIds.length === 0 || u.placeIds.some((id) => inDay.has(id));
  });
}

/** The same line the server saves (backend lib/trip-agents/unmet.ts). */
export const unmetLine = (u: UnmetRequirement) => [`${u.what}.`, u.why, u.suggestion].filter(Boolean).join(' ');

/** What was left out of the day, and what was added back despite the weather (saved with the trip). */
export function planWarnings(plan: AgentPlan, stops: AgentPlanStop[]): string[] {
  const inDay = new Set(stops.map((s) => s.id));
  const kind = new Map<number, AgentAlternative['kind']>((plan.alternatives ?? []).map((a) => [a.id, a.kind]));
  return [
    ...openUnmet(plan, stops).filter((u) => u.kind !== 'unchecked' || u.code === 'no_forecast').map(unmetLine),
    // Places added back anyway are in the day now: no "left out" line for them.
    ...plan.rejected.filter((r) => !inDay.has(r.id)).map((r) => `${r.name} לא נכלל: ${conditionsText(r.codes)}`),
    ...plan.dropped.filter((d) => !inDay.has(d.id)).map((d) => `${d.name} לא נכנס ליום: ${DROP_LABEL[d.reason] ?? d.reason}`),
    ...stops.filter((s) => kind.get(s.id) === 'rejected').map((s) => `${s.name} נוסף למרות מזג האוויר: ${conditionsText(s.conditions)}`),
  ];
}
