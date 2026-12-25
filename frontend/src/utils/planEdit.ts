// Editing the agents' day plan on the result page: swap, add, remove, move, and change a stop's time
// or length. Every edit is marked on its stop, so an update by the agent leaves it alone. New drives
// are estimated here (straight-line, like the review step's estimate).

import type { AgentAlternative, AgentPlan, AgentPlanStop, StopEdit } from '../api';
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

/** A stop at a time the user set: its own pinned stop, or a time chosen while editing. */
export const isFixed = (s: AgentPlanStop) => !!s.pinnedKey || !!s.edits?.includes('time');

const mark = (s: AgentPlanStop, ...edits: StopEdit[]): StopEdit[] => [...new Set([...(s.edits ?? []), ...edits])];

/**
 * Times again from the first stop's arrival, with no waiting. A stop at a fixed time keeps it
 * whatever comes before it (check the result with `lateStops`). `before` is the day before this
 * edit: drives between stops that still follow each other keep their real (road) times, the others
 * are estimated. A new first stop starts after the drive from the departure point, if there is one.
 */
export function reschedule(stops: AgentPlanStop[], dayStart: string, departure?: Departure, before?: AgentPlanStop[]): AgentPlanStop[] {
  const cameAfter = new Map(before?.map((s, i) => [s.id, before[i - 1]?.id ?? null]));
  const sunsetAt = new Map(before?.filter(s => s.slot === 'sunset').map(s => [s.id, toMinutes(s.arrival)]));
  let clock = toMinutes((departure && !before && stops[0]?.arrival) || (departure?.time ?? dayStart));
  return stops.map((s, i) => {
    const sameLeg = before ? cameAfter.get(s.id) === (stops[i - 1]?.id ?? null) : i === 0 && !!s.arrival;
    const from = i > 0 ? stops[i - 1] : departure;
    let drive = s.driveMinutesFromPrev;
    let km = s.distanceFromPrevKm;
    if (from && !sameLeg) {
      const d = haversineKm(from, s);
      drive = estimateDriveMinutes(d);
      km = round1(d * 1.3);
    }
    // Without `before`, a known first stop starts when it did; its drive is already in that time.
    if (i > 0 || (departure && (before || !s.arrival))) clock += drive;
    // A viewpoint planned for sunset still waits for it.
    const arrival = isFixed(s) ? toMinutes(s.arrival) : Math.max(clock, s.slot === 'sunset' ? sunsetAt.get(s.id) ?? 0 : 0);
    const waitMinutes = Math.max(0, arrival - clock);
    clock = arrival + s.visitMinutes;
    return {
      ...s, driveMinutesFromPrev: drive, distanceFromPrevKm: km,
      waitMinutes, arrival: fromMinutes(arrival), departure: fromMinutes(clock),
      slot: s.slot === 'sunset' && s.reason ? s.slot : slotAt(arrival),
      // The reason may talk about the drive from a stop that no longer comes before this one.
      ...(before && !sameLeg && !s.pinnedKey ? { reason: '' } : {}),
    };
  });
}

/** Stops at a fixed time the day can't reach on time. */
export function lateStops(stops: AgentPlanStop[], departure?: Departure): AgentPlanStop[] {
  return stops.filter((s, i) => {
    const freeAt = i > 0 ? stops[i - 1].departure : departure?.time;
    return isFixed(s) && !!freeAt && toMinutes(freeAt) + s.driveMinutesFromPrev > toMinutes(s.arrival);
  });
}

/** Puts `alt` where `stopId` was; a time the user set stays. */
export function swapStop(stops: AgentPlanStop[], stopId: number, alt: AgentAlternative, dayStart: string, departure?: Departure): AgentPlanStop[] {
  return reschedule(stops.map(s => (s.id === stopId ? inPlaceOf(s, altToStop(alt)) : s)), dayStart, departure, stops);
}

/** `next` instead of `old`, at the same fixed time if it had one. */
function inPlaceOf(old: AgentPlanStop, next: AgentPlanStop): AgentPlanStop {
  return {
    ...next, arrival: isFixed(old) ? old.arrival : '',
    edits: mark(next, 'replaced', ...(old.edits?.includes('time') ? ['time' as const] : [])),
    ...(old.pinnedKey ? { pinnedKey: old.pinnedKey } : {}),
  };
}

/**
 * Adds a stop where it adds the least driving (before the first stop, between two, or last), among
 * the places in the order that leave every fixed stop on time (if none does, see `lateStops`).
 */
function insertCheapest(stops: AgentPlanStop[], add: AgentPlanStop, dayStart: string, departure?: Departure): AgentPlanStop[] {
  const options = Array.from({ length: stops.length + 1 }, (_, i) => {
    const prev = stops[i - 1];
    const next = stops[i];
    const cost = (prev ? haversineKm(prev, add) : 0) + (next ? haversineKm(add, next) : 0) - (prev && next ? haversineKm(prev, next) : 0);
    return { i, cost };
  }).sort((a, b) => a.cost - b.cost)
    .map(({ i }) => reschedule([...stops.slice(0, i), add, ...stops.slice(i)], dayStart, departure, stops));
  return options.find(o => !lateStops(o, departure).length) ?? options[0];
}

export function includeStop(stops: AgentPlanStop[], alt: AgentAlternative, dayStart: string, departure?: Departure): AgentPlanStop[] {
  return insertCheapest(stops, { ...altToStop(alt), edits: ['added'] }, dayStart, departure);
}

// ── Editing by hand ─────────────────────────────────────────────────────────

/** Most stops an edited day can have (the server's limit for an update). */
export const MAX_DAY_STOPS = 10;

export interface EditedPlace {
  locationId: number | null; name: string; lat: number; lng: number;
  category?: string; region?: string; image?: string;
}

/** What the stop form gives back. `start` null = whenever it fits. */
export interface StopValues { place: EditedPlace; start: string | null; minutes: number }

/** A place of the user's own has no page: a negative id no other stop has. */
const freeId = (stops: AgentPlanStop[]) => Math.min(0, ...stops.map(s => s.id)) - 1;

const placeToStop = (p: EditedPlace, minutes: number, stops: AgentPlanStop[]): AgentPlanStop => ({
  id: p.locationId ?? freeId(stops), name: p.name, category: p.category || 'עצירה אישית', region: p.region || null, lat: p.lat, lng: p.lng,
  image: p.image || null, difficulty: null, hasWater: false, hasShade: false, accessible: false, arrival: '', departure: '', visitMinutes: minutes,
  driveMinutesFromPrev: 0, distanceFromPrevKm: 0, waitMinutes: 0, slot: 'midday', tip: null, reason: '', conditions: [],
});

/** A stop at a set time goes where that time is in the day. */
function insertAtTime(stops: AgentPlanStop[], add: AgentPlanStop): AgentPlanStop[] {
  const at = toMinutes(add.arrival);
  const i = stops.findIndex(s => toMinutes(s.arrival) >= at);
  return i < 0 ? [...stops, add] : [...stops.slice(0, i), add, ...stops.slice(i)];
}

export function addStop(stops: AgentPlanStop[], v: StopValues, dayStart: string, departure?: Departure): AgentPlanStop[] {
  const add = placeToStop(v.place, v.minutes, stops);
  if (v.start === null) return insertCheapest(stops, { ...add, edits: ['added'] }, dayStart, departure);
  return reschedule(insertAtTime(stops, { ...add, arrival: v.start, edits: ['added', 'time'] }), dayStart, departure, stops);
}

/** One stop after its form was saved: only what really changed is marked as the user's. */
export function editStop(stops: AgentPlanStop[], id: number, v: StopValues, dayStart: string, departure?: Departure): AgentPlanStop[] {
  const old = stops.find(s => s.id === id);
  if (!old) return stops;
  const samePlace = v.place.locationId ? v.place.locationId === id : id < 0 && v.place.lat === old.lat && v.place.lng === old.lng;
  let next = samePlace ? { ...old, name: v.place.name } : inPlaceOf(old, placeToStop(v.place, v.minutes, stops));
  if (v.minutes !== old.visitMinutes) next = { ...next, visitMinutes: v.minutes, edits: mark(next, 'duration') };

  const newTime = v.start !== null && (v.start !== old.arrival || !isFixed(old));
  if (v.start === null) next = { ...next, edits: next.edits?.filter(e => e !== 'time') };
  else if (newTime) next = { ...next, arrival: v.start, ...(next.pinnedKey ? {} : { edits: mark(next, 'time') }) };

  const order = newTime && v.start !== old.arrival
    ? insertAtTime(stops.filter(s => s.id !== id), next)
    : stops.map(s => (s.id === id ? next : s));
  return reschedule(order, dayStart, departure, stops);
}

/** Moves the stop at `from` so it ends up at `to`. */
export function moveStop(stops: AgentPlanStop[], from: number, to: number, dayStart: string, departure?: Departure): AgentPlanStop[] {
  if (from === to || !stops[from] || to < 0 || to >= stops.length) return stops;
  const rest = stops.filter((_, i) => i !== from);
  // Moved by hand: it no longer waits for the sunset.
  const moved: AgentPlanStop = { ...stops[from], slot: 'midday', edits: mark(stops[from], 'moved') };
  return reschedule([...rest.slice(0, to), moved, ...rest.slice(to)], dayStart, departure, stops);
}

export const removeStop = (stops: AgentPlanStop[], id: number, dayStart: string, departure?: Departure): AgentPlanStop[] =>
  reschedule(stops.filter(s => s.id !== id), dayStart, departure, stops);

/**
 * What is wrong with an edited day: `blocking` can't happen as written (a fixed time that can't be
 * reached), `notes` go against what the user asked for but are theirs to accept.
 */
export function dayProblems(
  stops: AgentPlanStop[], day: { departure?: Departure; home?: AgentPlan['arrivalHome']; dayEnd: string; minStops: number },
): { blocking: string[]; notes: string[] } {
  const blocking = lateStops(stops, day.departure).map(s => {
    const prev = stops[stops.indexOf(s) - 1];
    const from = prev ? `"${prev.name}" מסתיימת ב-${prev.departure}` : `היציאה ב-${day.departure!.time}`;
    return `אי אפשר להגיע ל"${s.name}" עד ${s.arrival}: ${from} והנסיעה כ-${s.driveMinutesFromPrev} דק׳. אפשר לשנות שעה, סדר או משך.`;
  });
  const last = stops.at(-1);
  const end = day.home?.time ?? last?.departure;
  const pastMidnight = stops.some((s, i) => toMinutes(s.departure) < toMinutes(s.arrival)
    || (i > 0 && !isFixed(s) && toMinutes(s.arrival) < toMinutes(stops[i - 1].departure)))
    || (!!last && !!end && toMinutes(end) < toMinutes(last.departure));
  const notes: string[] = [];
  if (pastMidnight) blocking.push('היום נמשך אחרי חצות. צריך לקצר או להסיר עצירה.');
  else if (end && toMinutes(end) > toMinutes(day.dayEnd)) notes.push(`היום מסתיים ב-${end}, אחרי ${day.dayEnd} שביקשת.`);
  if (stops.length < day.minStops) notes.push(`יש ${stops.length === 1 ? 'עצירה אחת' : `${stops.length} עצירות`}, וביקשת לפחות ${day.minStops}. עדכון עם הסוכן ימצא עוד מקום אם יש זמן.`);
  return { blocking, notes };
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
