// Live trip mode: where the day stands against the plan, from the clock and what the user
// marked (arrived / done / skipped). Pure functions, so it runs offline and is easy to test.

import type { TripStop } from '../api';
import { toMinutes } from './routeSchedule';

export interface LiveStop {
  key: string;
  name: string;
  lat: number | null;
  lng: number | null;
  /** Planned arrival, minutes after midnight; null when the trip has no schedule. */
  arrival: number | null;
  duration: number;
  /** The user fixed it, so it is the last thing to give up. */
  pinned?: boolean;
}

export interface LiveProgress {
  /** Local date (YYYY-MM-DD) the progress belongs to; a new day starts clean. */
  date: string;
  /** Stop key → minute of the day the user arrived. */
  arrived: Record<string, number>;
  done: string[];
  skipped: string[];
}

export type LivePhase = 'enroute' | 'at' | 'finished';

export interface LiveState {
  phase: LivePhase;
  current: LiveStop | null;
  /** Index of `current` in the full stop list. */
  currentIndex: number;
  remaining: LiveStop[];
  /**
   * Minutes behind the plan (negative = ahead). Null without a schedule.
   * En route: how late we already are for the planned arrival (never negative — arriving
   * early is unknown until it happens). At a stop: projected departure minus planned departure.
   */
  delay: number | null;
  /** At a stop: minutes left of the planned visit (can go negative = overstaying). */
  minutesLeftHere: number | null;
  /** Projected end of the day if the current delay carries through. */
  projectedEnd: number | null;
}

export function toLiveStops(stops: TripStop[]): LiveStop[] {
  return stops.map((s, i) => ({
    key: s.location_id != null ? String(s.location_id) : `i${i}`,
    name: s.poi_name,
    lat: s.latitude != null ? Number(s.latitude) : null,
    lng: s.longitude != null ? Number(s.longitude) : null,
    arrival: s.arrival_time ? toMinutes(s.arrival_time) : null,
    duration: s.duration_minutes || 60,
    ...(s.is_pinned ? { pinned: true } : {}),
  }));
}

export function emptyProgress(date: string): LiveProgress {
  return { date, arrived: {}, done: [], skipped: [] };
}

export function computeLiveState(stops: LiveStop[], progress: LiveProgress, now: number): LiveState {
  const closed = new Set([...progress.done, ...progress.skipped]);
  const remaining = stops.filter(s => !closed.has(s.key));
  const current = remaining[0] ?? null;
  if (!current) {
    return { phase: 'finished', current: null, currentIndex: -1, remaining: [], delay: null, minutesLeftHere: null, projectedEnd: null };
  }

  const currentIndex = stops.indexOf(current);
  const arrivedAt = progress.arrived[current.key];
  const phase: LivePhase = arrivedAt != null ? 'at' : 'enroute';
  const scheduled = current.arrival != null;

  let delay: number | null = null;
  let minutesLeftHere: number | null = null;
  if (phase === 'at') {
    const leaveBy = arrivedAt + current.duration;
    minutesLeftHere = leaveBy - now;
    if (scheduled) delay = Math.max(leaveBy, now) - (current.arrival! + current.duration);
  } else if (scheduled) {
    delay = Math.max(0, now - current.arrival!);
  }

  const last = remaining.at(-1)!;
  const projectedEnd = delay != null && last.arrival != null ? last.arrival + last.duration + delay : null;

  return { phase, current, currentIndex, remaining, delay, minutesLeftHere, projectedEnd };
}

/** Later than this against the plan, it is worth saying what could give. */
export const LATE_MINUTES = 15;
/** Later than this, they aren't late: they are not on this trip right now. */
const NOT_TODAY_MINUTES = 240;

export interface LateAdvice {
  /** When the day really ends at this pace, and when it was planned to: back home when that is known. */
  projected: number; planned: number;
  /** One stop that gives back the lost time, when skipping one can. The one they are at never is. */
  skip: LiveStop | null;
  /** Or: this many minutes less at each stop left. */
  shorten: number | null;
}

/** null while the day is on time. `home`: the planned time back at the end point. */
export function lateAdvice(state: LiveState, home: number | null): LateAdvice | null {
  const last = state.remaining.at(-1);
  if (!last || state.delay === null || state.delay < LATE_MINUTES || state.delay > NOT_TODAY_MINUTES || state.projectedEnd === null) return null;
  const planned = home ?? state.projectedEnd - state.delay;
  const open = state.remaining.slice(1).filter(s => !s.pinned);
  // The shortest stop that is enough; if none is, the longest.
  const enough = open.filter(s => s.duration >= state.delay!).sort((a, b) => a.duration - b.duration)[0];
  const skip = enough ?? [...open].sort((a, b) => b.duration - a.duration)[0] ?? null;
  const flexible = state.remaining.filter(s => !s.pinned);
  const each = flexible.length ? Math.ceil(state.delay / flexible.length / 5) * 5 : 0;
  const shorten = each > 0 && flexible.every(s => s.duration - each >= 20) ? each : null;
  return { projected: planned + state.delay, planned, skip, shorten };
}

// ── Progress actions (immutable) ────────────────────────────────────────────

export const markArrived = (p: LiveProgress, key: string, now: number): LiveProgress =>
  ({ ...p, arrived: { ...p.arrived, [key]: now } });

export const markDone = (p: LiveProgress, key: string): LiveProgress =>
  ({ ...p, done: [...p.done.filter(k => k !== key), key] });

export const markSkipped = (p: LiveProgress, key: string): LiveProgress =>
  ({ ...p, skipped: [...p.skipped.filter(k => k !== key), key] });

/** Undo the last done/skip so a mis-tap isn't permanent. */
export function undoLast(p: LiveProgress, stops: LiveStop[]): LiveProgress {
  const closed = new Set([...p.done, ...p.skipped]);
  const lastClosed = [...stops].reverse().find(s => closed.has(s.key));
  if (!lastClosed) return p;
  return { ...p, done: p.done.filter(k => k !== lastClosed.key), skipped: p.skipped.filter(k => k !== lastClosed.key) };
}

// ── Persistence (per trip, per day) ─────────────────────────────────────────

const PROGRESS_KEY = 'router_live_progress';

export function localDate(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function readAll(): Record<string, LiveProgress> {
  try {
    return JSON.parse(localStorage.getItem(PROGRESS_KEY) || '{}') as Record<string, LiveProgress>;
  } catch {
    return {};
  }
}

export function loadProgress(tripId: string, today = localDate()): LiveProgress {
  const p = readAll()[tripId];
  return p && p.date === today ? p : emptyProgress(today);
}

export function saveProgress(tripId: string, p: LiveProgress) {
  const all = readAll();
  // Keep only today's entries so the map doesn't grow forever.
  for (const id of Object.keys(all)) if (all[id]?.date !== p.date) delete all[id];
  all[tripId] = p;
  try { localStorage.setItem(PROGRESS_KEY, JSON.stringify(all)); } catch { /* storage blocked */ }
}

// ── Sunset (NOAA sunrise equation; ±2 min is plenty for a warning) ──────────

const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

/** Sunset for the given date and place, or null in polar day/night. */
export function sunsetAt(date: Date, lat: number, lng: number): Date | null {
  const noonUtc = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate(), 12);
  const jd = noonUtc / 86400000 + 2440587.5;
  const n = Math.round(jd - 2451545 + 0.0008);
  const jStar = n - lng / 360;
  const M = (357.5291 + 0.98560028 * jStar) % 360;
  const C = 1.9148 * Math.sin(rad(M)) + 0.02 * Math.sin(rad(2 * M)) + 0.0003 * Math.sin(rad(3 * M));
  const lambda = (M + C + 180 + 102.9372) % 360;
  const jTransit = 2451545 + jStar + 0.0053 * Math.sin(rad(M)) - 0.0069 * Math.sin(rad(2 * lambda));
  const sinDec = Math.sin(rad(lambda)) * Math.sin(rad(23.4397));
  const cosDec = Math.cos(Math.asin(sinDec));
  const cosW = (Math.sin(rad(-0.833)) - Math.sin(rad(lat)) * sinDec) / (Math.cos(rad(lat)) * cosDec);
  if (cosW < -1 || cosW > 1) return null;
  const jSet = jTransit + deg(Math.acos(cosW)) / 360;
  return new Date((jSet - 2440587.5) * 86400000);
}

export const minuteOfDay = (d: Date) => d.getHours() * 60 + d.getMinutes();

/** Straight-line distance in meters. */
export function distanceM(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371000;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Within this distance of the next stop we mark it as arrived on our own. */
export const ARRIVE_RADIUS_M = 300;

// ── "How was it?" — trips waiting for a recap ───────────────────────────────
// Kept apart from live progress (which only keeps today) so the reminder survives to the next
// days, until the user writes the recap or dismisses it.

const RECAP_KEY = 'router_pending_recaps';
/** Older than this, a reminder is just noise. */
const RECAP_MAX_AGE_DAYS = 7;

export interface PendingRecap { tripId: string; name: string; date: string; done: string[]; finished: boolean }

function readRecaps(): Record<string, PendingRecap> {
  try { return JSON.parse(localStorage.getItem(RECAP_KEY) || '{}') as Record<string, PendingRecap>; } catch { return {}; }
}

function writeRecaps(all: Record<string, PendingRecap>) {
  try { localStorage.setItem(RECAP_KEY, JSON.stringify(all)); } catch { /* storage blocked */ }
}

/** Called as stops are marked done; nothing is recorded until at least one stop is done. */
export function recordPendingRecap(r: PendingRecap) {
  if (r.done.length === 0) return;
  writeRecaps({ ...readRecaps(), [r.tripId]: r });
}

export function getPendingRecap(tripId: string): PendingRecap | null {
  return readRecaps()[tripId] ?? null;
}

export function clearPendingRecap(tripId: string) {
  const all = readRecaps();
  delete all[tripId];
  writeRecaps(all);
}

const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

/** Recaps to remind about: a finished day, or any day before today; newest first. */
export function listDueRecaps(today = localDate()): PendingRecap[] {
  return Object.values(readRecaps())
    .filter(r => daysBetween(r.date, today) <= RECAP_MAX_AGE_DAYS && (r.finished || r.date < today))
    .sort((a, b) => b.date.localeCompare(a.date));
}

/** Places where it's worth asking "was there water?" — a quick, valuable data point. */
export const WATER_CATEGORIES = ['מעיין', 'נחל', 'מים'];
