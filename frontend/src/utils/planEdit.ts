// Editing the agents' day plan on the result page: swap a stop for an alternative, or add a place
// that was left out. Times after an edit are estimated here (straight-line drive, like the
// review step's estimate); the day still starts when the agents started it.

import type { AgentAlternative, AgentPlan, AgentPlanStop } from '../api';
import { estimateDriveMinutes, fromMinutes, haversineKm, toMinutes } from './routeSchedule';

const round1 = (n: number) => Math.round(n * 10) / 10;

function slotAt(minutes: number): AgentPlanStop['slot'] {
  if (minutes < 11 * 60) return 'morning';
  if (minutes < 14 * 60) return 'midday';
  return 'afternoon';
}

/** An alternative as a stop (times are set by reschedule). */
export function altToStop(a: AgentAlternative): AgentPlanStop {
  return {
    id: a.id, name: a.name, category: a.category, region: a.region, lat: a.lat, lng: a.lng, image: a.image,
    difficulty: a.difficulty, hasWater: a.hasWater, hasShade: a.hasShade, accessible: a.accessible,
    arrival: '', departure: '', visitMinutes: a.visitMinutes, driveMinutesFromPrev: 0, distanceFromPrevKm: 0,
    waitMinutes: 0, slot: 'midday', tip: null, reason: '',
    // A place the weather ruled out keeps its warning on the stop.
    conditions: a.kind === 'rejected' ? a.codes : [],
  };
}

/** Where and when the day starts, when the user said where from. */
type Departure = AgentPlan['departure'];

/**
 * Times again from the first stop's arrival: drive estimated between stops, no waiting. A pinned
 * stop keeps its time whatever comes before it (check the result with `latePin`). A new first stop
 * starts after the drive from the departure point, when there is one.
 */
export function reschedule(stops: AgentPlanStop[], dayStart: string, departure?: Departure): AgentPlanStop[] {
  let clock = toMinutes((departure && stops[0]?.arrival) || dayStart);
  return stops.map((s, i) => {
    let drive = s.driveMinutesFromPrev;
    let km = s.distanceFromPrevKm;
    const newFirst = i === 0 && departure && !s.arrival ? departure : null;
    const from = i > 0 ? stops[i - 1] : newFirst;
    if (from) {
      const d = haversineKm(from, s);
      drive = estimateDriveMinutes(d);
      km = round1(d * 1.3);
      clock = (newFirst ? toMinutes(newFirst.time) : clock) + drive;
    }
    const arrival = s.pinnedKey ? toMinutes(s.arrival) : clock;
    const waitMinutes = Math.max(0, arrival - clock);
    clock = arrival + s.visitMinutes;
    return {
      ...s, driveMinutesFromPrev: drive, distanceFromPrevKm: km,
      waitMinutes, arrival: fromMinutes(arrival), departure: fromMinutes(clock),
      slot: s.reason ? s.slot : slotAt(arrival),
    };
  });
}

/** The first pinned stop the day can't reach on time, or null. */
export function latePin(stops: AgentPlanStop[]): AgentPlanStop | null {
  return stops.find((s, i) => i > 0 && s.pinnedKey && toMinutes(stops[i - 1].departure) + s.driveMinutesFromPrev > toMinutes(s.arrival)) ?? null;
}

/** Puts `alt` where `stopId` was. */
export function swapStop(stops: AgentPlanStop[], stopId: number, alt: AgentAlternative, dayStart: string, departure?: Departure): AgentPlanStop[] {
  return reschedule(stops.map(s => (s.id === stopId ? altToStop(alt) : s)), dayStart, departure);
}

/**
 * Adds `alt` where it adds the least driving (before the first stop, between two, or last), among
 * the places in the order that leave every pinned stop on time (if none does, see `latePin`).
 */
export function includeStop(stops: AgentPlanStop[], alt: AgentAlternative, dayStart: string, departure?: Departure): AgentPlanStop[] {
  const add = altToStop(alt);
  const options = Array.from({ length: stops.length + 1 }, (_, i) => {
    const prev = stops[i - 1];
    const next = stops[i];
    const cost = (prev ? haversineKm(prev, add) : 0) + (next ? haversineKm(add, next) : 0) - (prev && next ? haversineKm(prev, next) : 0);
    return { i, cost };
  }).sort((a, b) => a.cost - b.cost)
    .map(({ i }) => reschedule([...stops.slice(0, i), add, ...stops.slice(i)], dayStart, departure));
  return options.find(o => !latePin(o)) ?? options[0];
}

/** The drive after the last stop, estimated again for an edited day. */
export function arrivalAfter(stops: AgentPlanStop[], home: AgentPlan['arrivalHome']): AgentPlan['arrivalHome'] {
  const last = stops.at(-1);
  if (!home || !last) return home;
  const d = haversineKm(last, home);
  const driveMinutes = estimateDriveMinutes(d);
  return { ...home, driveMinutes, distanceKm: round1(d * 1.3), time: fromMinutes(toMinutes(last.departure) + driveMinutes) };
}

/** Alternatives for one stop: not already in the day, nearest to it first. */
export function alternativesFor(stop: AgentPlanStop, stops: AgentPlanStop[], alts: AgentAlternative[], max = 5): (AgentAlternative & { km: number })[] {
  const used = new Set(stops.map(s => s.id));
  return alts
    .filter(a => !used.has(a.id) && a.kind !== 'rejected')
    .map(a => ({ ...a, km: round1(haversineKm(stop, a)) }))
    .sort((a, b) => a.km - b.km)
    .slice(0, max);
}

/** The middle of the day's stops, for the "less driving" tweak. */
export function centroid(stops: { lat: number; lng: number }[]): { lat: number; lng: number } | null {
  if (!stops.length) return null;
  return { lat: stops.reduce((t, s) => t + s.lat, 0) / stops.length, lng: stops.reduce((t, s) => t + s.lng, 0) / stops.length };
}

/** Total drive between stops (and to the day's end point) and the distance, after edits. */
export function dayTotals(stops: AgentPlanStop[], home?: AgentPlan['arrivalHome']): { driveMinutes: number; km: number } {
  return {
    driveMinutes: stops.reduce((t, s) => t + s.driveMinutesFromPrev, home?.driveMinutes ?? 0),
    km: round1(stops.reduce((t, s) => t + s.distanceFromPrevKm, home?.distanceKm ?? 0)),
  };
}
