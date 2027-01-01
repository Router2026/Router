// The user's hard rules for the day: pinned stops (fixed place, time and length), how many stops,
// where the day starts and where it ends. Plain data and plain checks: the model never sees these
// as something it may change, and every plan is verified against them before it is shown.

import { estimateDriveMinutes, haversineMeters, parseTime, formatTime } from "@/lib/ai-route/sequence";
import type { PoiCandidate } from "./types";

export const MAX_PINNED = 5;
export const MIN_PIN_MINUTES = 10;
export const MAX_PIN_MINUTES = 480;

export interface DayPoint { lat: number; lng: number; label: string }

export interface PinnedStop {
  /** The client's id for this pin; comes back on the stop and on problems. */
  key: string;
  /** Negative id when the place is not in `locations` (free name + position). */
  place: PoiCandidate;
  start: string; // "HH:MM"
  minutes: number;
}

/** A place the user said they must get to, at no fixed hour: it has to be in the day, the planner finds when. */
export interface MustStop {
  key: string;
  place: PoiCandidate;
  /** null: the usual visit there. */
  minutes: number | null;
}

export interface DayConstraints {
  pinned: PinnedStop[];
  must?: MustStop[];
  /** false: the number of stops is our own choice, not something the user asked for. */
  countAsked?: boolean;
  /** Stops in the day, pinned ones included. */
  minStops: number;
  maxStops: number;
  /** Where the day ends (the start point, or another place). null = at the last stop. */
  destination: DayPoint | null;
  originLabel: string | null;
}

export interface PinConflict {
  code: "outside_day" | "overlap" | "no_travel_time" | "too_far_from_start" | "too_late_to_return" | "too_many_pinned" | "duplicate";
  keys: string[];
  /** Hebrew, says what clashes and what would solve it. */
  message: string;
}

export type DriveFn = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => number;
export const estimatedDrive: DriveFn = (a, b) => estimateDriveMinutes(haversineMeters(a, b));

export const byStart = (a: PinnedStop, b: PinnedStop) => parseTime(a.start) - parseTime(b.start);

export interface DayFrame {
  dayStart: string;
  dayEnd: string;
  origin: { lat: number; lng: number } | null;
}

/** Everything that makes the pinned stops impossible together. Empty = a day can be built around them. */
export function findPinConflicts(c: DayConstraints, day: DayFrame, drive: DriveFn = estimatedDrive): PinConflict[] {
  const pins = [...c.pinned].sort(byStart);
  const out: PinConflict[] = [];
  const start = parseTime(day.dayStart);
  const end = parseTime(day.dayEnd);
  const from = (p: PinnedStop) => parseTime(p.start);
  const to = (p: PinnedStop) => parseTime(p.start) + p.minutes;

  if (pins.length > c.maxStops) {
    out.push({
      code: "too_many_pinned", keys: pins.map((p) => p.key),
      message: `נעצת ${pins.length} עצירות, אבל ביקשת לכל היותר ${c.maxStops} ביום. אפשר להגדיל את כמות העצירות או להסיר עצירה נעוצה.`,
    });
  }
  const seen = new Map<number, PinnedStop>();
  for (const p of pins) {
    if (seen.has(p.place.id)) out.push({ code: "duplicate", keys: [seen.get(p.place.id)!.key, p.key], message: `"${p.place.name}" נעוץ פעמיים. צריך להסיר אחת מהעצירות.` });
    seen.set(p.place.id, p);
    if (from(p) < start || to(p) > end) {
      out.push({
        code: "outside_day", keys: [p.key],
        message: `"${p.place.name}" (${p.start}–${formatTime(to(p))}) לא נכנס בשעות הטיול ${day.dayStart}–${day.dayEnd}. אפשר לשנות את שעת העצירה או את שעות הטיול.`,
      });
    }
  }
  const first = pins[0];
  if (first && day.origin && from(first) >= start) {
    const d = drive(day.origin, first.place);
    if (start + d > from(first)) {
      out.push({
        code: "too_far_from_start", keys: [first.key],
        message: `אי אפשר להגיע ל"${first.place.name}" עד ${first.start}: הנסיעה מנקודת היציאה אורכת כ-${d} דק' והיציאה ב-${day.dayStart}. אפשר לצאת עד ${formatTime(Math.max(0, from(first) - d))} או לדחות את העצירה.`,
      });
    }
  }
  for (let i = 1; i < pins.length; i++) {
    const [a, b] = [pins[i - 1], pins[i]];
    if (from(b) < to(a)) {
      out.push({
        code: "overlap", keys: [a.key, b.key],
        message: `"${a.place.name}" (${a.start}–${formatTime(to(a))}) חופפת ל"${b.place.name}" שמתחילה ב-${b.start}. צריך לשנות שעה או משך של אחת מהן.`,
      });
      continue;
    }
    const d = drive(a.place, b.place);
    if (to(a) + d > from(b)) {
      out.push({
        code: "no_travel_time", keys: [a.key, b.key],
        message: `אין מספיק זמן נסיעה בין "${a.place.name}" (עד ${formatTime(to(a))}) ל"${b.place.name}" (${b.start}): צריך כ-${d} דק' ויש ${from(b) - to(a)}.`,
      });
    }
  }
  const last = pins.at(-1);
  if (last && c.destination && to(last) <= end) {
    const d = drive(last.place, c.destination);
    if (to(last) + d > end) {
      out.push({
        code: "too_late_to_return", keys: [last.key],
        message: `אחרי "${last.place.name}" (עד ${formatTime(to(last))}) יש כ-${d} דק' נסיעה ל${c.destination.label}, אז הסיום יהיה ב-${formatTime(to(last) + d)} ולא עד ${day.dayEnd}. אפשר להאריך את היום או להקדים את העצירה.`,
      });
    }
  }
  return out;
}

export class PinConflictError extends Error {
  constructor(readonly conflicts: PinConflict[]) {
    super(`pinned stops can't be combined: ${conflicts.map((c) => c.code).join(", ")}`);
    this.name = "PinConflictError";
  }
}

export class ConstraintViolationError extends Error {
  constructor(readonly problems: string[]) {
    super(`the plan breaks the user's constraints: ${problems.join("; ")}`);
    this.name = "ConstraintViolationError";
  }
}

/** The places the user insisted on don't fit in the hours they gave. They choose what gives. */
export class DayConflictError extends Error {
  constructor(readonly reason: string, readonly options: DayOption[]) {
    super(reason);
    this.name = "DayConflictError";
  }
}
/** One way out, already checked to work. */
export type DayOption =
  | { kind: "end"; time: string }
  | { kind: "minutes"; key: string; name: string; minutes: number }
  | { kind: "drop"; key: string; name: string };

export interface CheckedStop { id: number; arrival: string; departure: string; minutes: number; drive: number }

/**
 * Independent check of a finished day, whoever built it: every pinned stop is there once, at its
 * exact time and length; no stop starts before the drive to it is over; never more stops than
 * asked. (Fewer than asked is allowed only when the plan says so; the caller passes `shortfall`.)
 */
export function constraintProblems(stops: CheckedStop[], c: DayConstraints, shortfallExplained: boolean): string[] {
  const out: string[] = [];
  for (const p of c.pinned) {
    const found = stops.filter((s) => s.id === p.place.id);
    if (found.length !== 1) { out.push(`pinned ${p.key} appears ${found.length} times`); continue; }
    const s = found[0];
    if (s.arrival !== p.start || s.minutes !== p.minutes || parseTime(s.departure) !== parseTime(p.start) + p.minutes) {
      out.push(`pinned ${p.key} is at ${s.arrival} for ${s.minutes} min, not ${p.start} for ${p.minutes}`);
    }
  }
  for (const m of c.must ?? []) {
    const found = stops.filter((s) => s.id === m.place.id);
    if (found.length !== 1) out.push(`required ${m.key} appears ${found.length} times`);
    else if (m.minutes !== null && found[0].minutes !== m.minutes) out.push(`required ${m.key} is ${found[0].minutes} min, not ${m.minutes}`);
  }
  for (let i = 1; i < stops.length; i++) {
    if (parseTime(stops[i - 1].departure) + stops[i].drive > parseTime(stops[i].arrival)) out.push(`no time to drive to stop ${i + 1}`);
  }
  if (stops.length > c.maxStops) out.push(`${stops.length} stops, at most ${c.maxStops} asked`);
  if (stops.length < c.minStops && !shortfallExplained) out.push(`${stops.length} stops, at least ${c.minStops} asked`);
  return out;
}
