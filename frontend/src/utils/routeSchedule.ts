// One schedule for the route review/save page, whether the trip agents planned the day (Smart
// Build / free-text planner: their real times, reasons and tips) or the user built it by hand
// (times estimated from straight-line distance, like the backend's estimate).

import type { POI } from '../api';

/** The agents' plan as the smart-build endpoint / AgentPlanner hand it to RouteGenerator. */
export interface PlannedStopMeta {
  location_id: string;
  poi_name: string;
  arrival_time: string;
  departure_time?: string;
  duration_minutes: number;
  smart_insight?: string;
  visit_type?: string;
  reason?: string;
  drive_minutes_from_prev?: number;
  distance_from_prev_km?: number;
}

export interface PlanMeta {
  route_title?: string;
  route_description?: string;
  overview?: string;
  why?: string;
  sunset?: string;
  total_drive_minutes?: number;
  /** Only from the AI planner: the server's record of the plan, sent back when saving. */
  ai_run_id?: string;
  stops: PlannedStopMeta[];
}

export interface ScheduledStop {
  poi: POI;
  arrival: string;
  departure: string;
  durationMinutes: number;
  driveMinutesFromPrev: number;
  /** Why this stop is here, at this time — only for agent-planned routes. */
  reason: string | null;
  tip: string | null;
  slotLabel: string | null;
}

export interface Schedule {
  stops: ScheduledStop[];
  /** When the user leaves. The first arrival is this plus the drive from the start point. */
  startTime: string;
  endTime: string;
  /** From leaving to the end of the last stop, also past midnight. */
  totalMinutes: number;
  /** null when a stop has no usable coordinates, so the drive can't be estimated. */
  driveMinutes: number | null;
  /** True when the times come from the agents, false when estimated here. */
  planned: boolean;
}

const ROAD_FACTOR = 1.3;
const AVG_KMH = 50;
export const DEFAULT_DAY_START = '09:00';

export function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371;
  const dLat = (b.lat - a.lat) * Math.PI / 180;
  const dLng = (b.lng - a.lng) * Math.PI / 180;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
}

/** Below this the two places are the same spot (no drive at all). */
const SAME_SPOT_KM = 0.1;

/**
 * Driving minutes from straight-line distance, rounded to 5. Any real move takes at least 5
 * minutes (parking, getting back in the car): two stops 500 m apart are not "0 min" away.
 */
export function estimateDriveMinutes(km: number): number {
  if (!Number.isFinite(km) || km < SAME_SPOT_KM) return 0;
  return Math.max(5, Math.round((km * ROAD_FACTOR / AVG_KMH) * 60 / 5) * 5);
}

/** A place with coordinates we can measure from (not missing, not the 0,0 placeholder). */
export function hasCoords(p: { lat?: number | null; lng?: number | null }): boolean {
  return Number.isFinite(p.lat) && Number.isFinite(p.lng) && !(p.lat === 0 && p.lng === 0);
}

/** Straight-line km along the route, from the start point when given; null if a stop has no coordinates. */
export function routeDistanceKm(pois: POI[], start: { lat: number; lng: number } | null): number | null {
  const pts = pois.map(point);
  if (!pts.every(hasCoords)) return null;
  const path = start && hasCoords(start) ? [start, ...pts] : pts;
  let km = 0;
  for (let i = 1; i < path.length; i++) km += haversineKm(path[i - 1], path[i]);
  return km;
}

export function toMinutes(t: string): number {
  const [h, m] = t.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function fromMinutes(min: number): string {
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/** When the agents' day leaves the start point: their first arrival less the drive to it. */
export function planDeparture(plan: PlanMeta | null | undefined): string | null {
  const first = plan?.stops[0];
  return first?.arrival_time ? fromMinutes(toMinutes(first.arrival_time) - (first.drive_minutes_from_prev ?? 0)) : null;
}

const minutesBetween = (from: string, to: string) => (toMinutes(to) - toMinutes(from) + 1440) % 1440;

const point = (p: POI) => ({ lat: p.latitude, lng: p.longitude });

export function buildSchedule(
  pois: POI[],
  plan: PlanMeta | null,
  start: { lat: number; lng: number } | null,
  dayStart: string = DEFAULT_DAY_START,
): Schedule {
  const byId = new Map((plan?.stops ?? []).map(s => [String(s.location_id), s]));
  // Use the agents' times only when they cover exactly these stops (the user didn't edit them).
  const planned = !!plan && pois.length > 0 && pois.length === plan.stops.length && pois.every(p => byId.has(String(p.id)));

  if (planned) {
    const stops = pois.map((poi): ScheduledStop => {
      const s = byId.get(String(poi.id))!;
      const departure = s.departure_time ?? fromMinutes(toMinutes(s.arrival_time) + s.duration_minutes);
      return {
        poi, arrival: s.arrival_time, departure, durationMinutes: s.duration_minutes,
        driveMinutesFromPrev: s.drive_minutes_from_prev ?? 0,
        reason: s.reason?.trim() || null, tip: s.smart_insight?.trim() || null, slotLabel: s.visit_type ?? null,
      };
    });
    const startTime = fromMinutes(toMinutes(stops[0].arrival) - stops[0].driveMinutesFromPrev);
    const endTime = stops.at(-1)!.departure;
    return {
      stops, startTime, endTime,
      totalMinutes: minutesBetween(startTime, endTime),
      driveMinutes: plan!.total_drive_minutes ?? stops.reduce((t, s) => t + s.driveMinutesFromPrev, 0),
      planned: true,
    };
  }

  let clock = toMinutes(dayStart);
  let prev: { lat: number; lng: number } | null = start && hasCoords(start) ? start : null;
  let driveTotal: number | null = 0;
  const stops = pois.map((poi): ScheduledStop => {
    const here = point(poi);
    if (!hasCoords(here)) driveTotal = null;
    const drive = prev && hasCoords(here) ? estimateDriveMinutes(haversineKm(prev, here)) : 0;
    if (driveTotal !== null) driveTotal += drive;
    clock += drive;
    // Estimates may use the stored guess; it is never shown as the place's fact.
    const duration = poi.duration_minutes || poi.raw_duration_minutes || 60;
    const arrival = fromMinutes(clock);
    clock += duration;
    prev = hasCoords(here) ? here : prev;
    return { poi, arrival, departure: fromMinutes(clock), durationMinutes: duration, driveMinutesFromPrev: drive, reason: null, tip: null, slotLabel: null };
  });
  return {
    stops,
    startTime: dayStart,
    endTime: stops.at(-1)?.departure ?? dayStart,
    totalMinutes: clock - toMinutes(dayStart),
    driveMinutes: driveTotal,
    planned: false,
  };
}

/** Google Maps directions through every stop (from the start point when known). */
export function googleMapsRouteUrl(points: { lat: number; lng: number }[], origin?: { lat: number; lng: number } | null): string | null {
  if (points.length === 0) return null;
  const fmt = (p: { lat: number; lng: number }) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;
  const dest = points.at(-1)!;
  // Google Maps URLs accept up to 9 waypoints.
  const waypoints = points.slice(0, -1).slice(0, 9);
  const qs = new URLSearchParams({ api: '1', destination: fmt(dest), travelmode: 'driving' });
  if (origin) qs.set('origin', fmt(origin));
  if (waypoints.length) qs.set('waypoints', waypoints.map(fmt).join('|'));
  return `https://www.google.com/maps/dir/?${qs.toString()}`;
}
