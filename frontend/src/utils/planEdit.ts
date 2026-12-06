// Editing the agents' day plan on the result page: swap a stop for an alternative, or add a place
// that was left out. Times after an edit are estimated here (straight-line drive, like the
// review step's estimate); the day still starts when the agents started it.

import type { AgentAlternative, AgentPlanStop } from '../api';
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

/** Times again from the first stop's arrival: drive estimated between stops, no waiting. */
export function reschedule(stops: AgentPlanStop[], dayStart: string): AgentPlanStop[] {
  let clock = toMinutes(dayStart);
  return stops.map((s, i) => {
    let drive = s.driveMinutesFromPrev;
    let km = s.distanceFromPrevKm;
    if (i > 0) {
      const d = haversineKm(stops[i - 1], s);
      drive = estimateDriveMinutes(d);
      km = round1(d * 1.3);
      clock += drive;
    }
    const arrival = clock;
    clock += s.visitMinutes;
    return {
      ...s, driveMinutesFromPrev: i === 0 ? s.driveMinutesFromPrev : drive, distanceFromPrevKm: i === 0 ? s.distanceFromPrevKm : km,
      waitMinutes: 0, arrival: fromMinutes(arrival), departure: fromMinutes(clock),
      slot: s.reason ? s.slot : slotAt(arrival),
    };
  });
}

/** Puts `alt` where `stopId` was. */
export function swapStop(stops: AgentPlanStop[], stopId: number, alt: AgentAlternative, dayStart: string): AgentPlanStop[] {
  return reschedule(stops.map(s => (s.id === stopId ? altToStop(alt) : s)), dayStart);
}

/** Adds `alt` where it adds the least driving (before the first stop, between two, or last). */
export function includeStop(stops: AgentPlanStop[], alt: AgentAlternative, dayStart: string): AgentPlanStop[] {
  const add = altToStop(alt);
  let best = stops.length;
  let bestCost = Infinity;
  for (let i = 0; i <= stops.length; i++) {
    const prev = stops[i - 1];
    const next = stops[i];
    const cost = (prev ? haversineKm(prev, add) : 0) + (next ? haversineKm(add, next) : 0) - (prev && next ? haversineKm(prev, next) : 0);
    if (cost < bestCost) { bestCost = cost; best = i; }
  }
  return reschedule([...stops.slice(0, best), add, ...stops.slice(best)], dayStart);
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

/** Total drive between stops and the distance, after edits. */
export function dayTotals(stops: AgentPlanStop[]): { driveMinutes: number; km: number } {
  return {
    driveMinutes: stops.reduce((t, s) => t + s.driveMinutesFromPrev, 0),
    km: round1(stops.reduce((t, s) => t + s.distanceFromPrevKm, 0)),
  };
}
