// A planned day as it is saved, and the texts for where a saved day starts and ends.

import type { AgentPlan, AgentPlanStop, DayFrame, TripStop } from '../api';

interface Point { lat?: number; lng?: number }
export const samePoint = (a?: Point | null, b?: Point | null) => a?.lat !== undefined && a.lat === b?.lat && a.lng === b?.lng;

export function stopsToSave(stops: AgentPlanStop[]): TripStop[] {
  return stops.map((s, i) => ({
    // A stop that isn't one of the site's places is saved with its own position.
    ...(s.id > 0 ? { location_id: s.id } : { latitude: s.lat, longitude: s.lng }),
    // Fixed at an hour, or asked for by name: either way, the last thing to give up on the day.
    ...(s.pinnedKey || s.mustKey ? { is_pinned: true } : {}),
    poi_name: s.name, arrival_time: s.arrival, duration_minutes: s.visitMinutes, smart_insight: s.tip ?? '', reason: s.reason || null, order_index: i,
  }));
}

/** null when the user didn't say where the day starts or ends. */
export function frameToSave(departure: AgentPlan['departure'], home: AgentPlan['arrivalHome']): DayFrame | null {
  if (!departure && !home) return null;
  return {
    departure: departure ? { label: departure.label, lat: departure.lat, lng: departure.lng, time: departure.time } : null,
    arrival: home ? { label: home.label, lat: home.lat, lng: home.lng, time: home.time, drive_minutes: home.driveMinutes, distance_km: home.distanceKm } : null,
  };
}

/** What a saved day's first and last rows say; without the place for everyone but the owner. */
export function frameTexts({ departure, arrival }: DayFrame): { departure: string; arrival: string; returns: boolean } {
  const returns = samePoint(departure, arrival);
  const arrivalText = returns ? `חזרה ל${arrival?.label}` : `סיום ב${arrival?.label}`;
  return {
    departure: departure?.label ? `יציאה מ${departure.label}` : 'יציאה לדרך',
    arrival: arrival?.label ? arrivalText : 'סוף היום',
    returns,
  };
}
