// The route planner form's result (POST /api/ai/generate-route) on the plan result page
// (AgentPlanView): the agents' full plan when they built the day, or the backup route shaped as one.
// And what to save after the user's edits.

import type { AgentPlan, AgentPlanStop, AiRoute, RouteConditions } from '../api';
import { conditionsText, openUnmet, unmetLine } from './planLabels';

function slotAt(time: string): AgentPlanStop['slot'] {
  const h = Number.parseInt(time, 10);
  if (h < 11) return 'morning';
  if (h < 14) return 'midday';
  return 'afternoon';
}

/** The plan to show: the agents' own, or the backup route as a plan (nothing to swap in). */
export function routeToPlan(route: AiRoute): AgentPlan {
  if (route.plan) return route.plan;
  return {
    title: route.name, overview: route.description, why: route.why ?? '',
    conditionsNote: route.conditions?.note ?? null, safetyFooter: route.conditions?.safety ?? '',
    date: route.trip_date ?? route.conditions?.date ?? '', startTime: route.start_time, endTime: route.end_time,
    sunset: route.sunset ?? '', forecastAvailable: route.conditions?.forecast_available ?? true,
    totalDriveMinutes: route.total_drive_minutes, totalDistanceKm: route.total_distance_km,
    stops: route.stops.map((s, i) => ({
      id: s.location_id ?? -(i + 1), name: s.poi_name, category: s.category, region: route.region,
      lat: s.latitude, lng: s.longitude, image: s.main_image, difficulty: null,
      hasWater: false, hasShade: false, accessible: false,
      arrival: s.arrival_time, departure: s.departure_time, visitMinutes: s.duration_minutes,
      driveMinutesFromPrev: s.drive_minutes_from_prev, distanceFromPrevKm: s.distance_from_prev_km, waitMinutes: 0,
      slot: slotAt(s.arrival_time), tip: s.smart_insight || null, reason: s.reason ?? '', conditions: [],
      ...(s.pinned_key ? { pinnedKey: s.pinned_key } : {}),
    })),
    dropped: [], rejected: [], alternatives: [],
    source: route.source === 'fallback' ? 'backup' : undefined,
    ...(route.check ? { check: route.check } : {}),
  };
}

/**
 * The saved trip's weather and left-out lines after the user's edits: a place added back is no
 * longer "left out", a stop swapped away has no note any more, and a place added despite the
 * weather says so.
 */
export function editedConditions(conditions: RouteConditions | null | undefined, plan: AgentPlan, stops: AgentPlanStop[]): RouteConditions | null {
  if (!conditions) return null;
  const inDay = new Set(stops.map((s) => s.id));
  const nowIn = [...plan.rejected, ...plan.dropped].filter((p) => inDay.has(p.id)).map((p) => `${p.name} `);
  const gone = plan.stops.filter((s) => !inDay.has(s.id)).map((s) => `${s.name}:`);
  const open = new Set(openUnmet(plan, stops));
  const solved = new Set((plan.check?.unmet ?? []).filter((u) => !open.has(u)).map(unmetLine));
  const kind = new Map((plan.alternatives ?? []).map((a) => [a.id, a.kind]));
  return {
    ...conditions,
    warnings: [
      ...conditions.warnings.filter((w) => !solved.has(w) && !nowIn.some((p) => w.startsWith(p)) && !gone.some((p) => w.startsWith(p))),
      ...stops.filter((s) => kind.get(s.id) === 'rejected').map((s) => `${s.name} נוסף למרות מזג האוויר: ${conditionsText(s.conditions)}`),
    ],
  };
}
