// The planner form's answers: their shape, what is kept between visits (tolerates older drafts and
// anything malformed), and the request they become.

import type { AiGroupType, AiRouteRequest } from '../api';

export interface NamedPoint { lat: number; lng: number; label: string }

/** A stop the user fixed: this place, at this time, for this long. The planner never moves it. */
export interface Pin {
  key: string;
  /** null: not one of the site's places (a free name with a position). */
  locationId: number | null;
  name: string;
  lat: number;
  lng: number;
  /** "HH:MM" */
  start: string;
  minutes: number;
}

/** Where the day ends: back where it started, at the last stop, or another place. */
export type DayEnd = 'start' | 'last' | NamedPoint;

export interface WizardAnswers {
  region: string;
  groupType: string;
  styles: string[];
  /** "YYYY-MM-DD" or '' (today). */
  date: string;
  startTime: string;
  endTime: string;
  start: NamedPoint | null;
  end: DayEnd;
  /** Stops in the day, pinned ones included. Equal = an exact number. */
  stopsMin: number;
  stopsMax: number;
  pins: Pin[];
}

export const emptyAnswers = (day: { date: string; startTime: string; endTime: string }): WizardAnswers => ({
  region: '', groupType: '', styles: [], ...day, start: null, end: 'start', stopsMin: 3, stopsMax: 5, pins: [],
});

export const WIZARD_STEPS = ['אזור ויום', 'יציאה', 'הרכב', 'סגנון', 'עצירות'];
export const LAST_STEP = WIZARD_STEPS.length - 1;

// Same limits as the server (backend lib/ai-route/http.ts, lib/trip-agents/day-constraints.ts).
export const MIN_STOPS = 2;
export const MAX_STOPS = 7;
export const MAX_PINS = 5;
export const MIN_PIN_MINUTES = 10;
export const MAX_PIN_MINUTES = 480;
export const MIN_DAY_MINUTES = 60;

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Israel and the Golan, generously. */
export const inIsrael = (p: { lat: number; lng: number }) => p.lat >= 29.3 && p.lat <= 33.5 && p.lng >= 34 && p.lng <= 36;

export const validPinMinutes = (n: number) => Number.isInteger(n) && n >= MIN_PIN_MINUTES && n <= MAX_PIN_MINUTES;

const minutesOf = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
export const dayLongEnough = (startTime: string, endTime: string) => minutesOf(endTime) - minutesOf(startTime) >= MIN_DAY_MINUTES;

type Loose = Record<string, unknown>;
const isObject = (v: unknown): v is Loose => typeof v === 'object' && v !== null;

function cleanPoint(v: unknown): NamedPoint | null {
  if (!isObject(v) || typeof v.lat !== 'number' || typeof v.lng !== 'number' || typeof v.label !== 'string' || !v.label.trim()) return null;
  return inIsrael({ lat: v.lat, lng: v.lng }) ? { lat: v.lat, lng: v.lng, label: v.label } : null;
}

function cleanPin(v: unknown): Pin | null {
  if (!isObject(v)) return null;
  const { key, name, lat, lng, start, minutes, locationId } = v;
  if (typeof key !== 'string' || typeof name !== 'string' || !name.trim() || typeof lat !== 'number' || typeof lng !== 'number') return null;
  if (typeof start !== 'string' || !TIME.test(start) || typeof minutes !== 'number' || !validPinMinutes(minutes) || !inIsrael({ lat, lng })) return null;
  return { key, name, lat, lng, start, minutes, locationId: typeof locationId === 'number' && locationId > 0 ? locationId : null };
}

const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= MIN_STOPS && v <= MAX_STOPS;

function cleanStops(d: Loose): { stopsMin: number; stopsMax: number } {
  if (isCount(d.stopsMin) && isCount(d.stopsMax) && d.stopsMin <= d.stopsMax) return { stopsMin: d.stopsMin, stopsMax: d.stopsMax };
  // Drafts from the previous form: one number, meant as a maximum.
  const max = Number(d.stops);
  return isCount(max) ? { stopsMin: Math.max(MIN_STOPS, max - 2), stopsMax: max } : { stopsMin: 3, stopsMax: 5 };
}

/** Kept answers made safe to use, or null when they aren't answers at all. */
export function cleanAnswers(raw: unknown): WizardAnswers | null {
  if (!isObject(raw) || typeof raw.region !== 'string' || typeof raw.groupType !== 'string' || !Array.isArray(raw.styles)) return null;
  const time = (v: unknown, fallback: string) => (typeof v === 'string' && TIME.test(v) ? v : fallback);
  return {
    region: raw.region,
    groupType: raw.groupType,
    // "photo" was merged into the landscape chip.
    styles: [...new Set(raw.styles.filter((s): s is string => typeof s === 'string').map(s => (s === 'photo' ? 'nature' : s)))],
    date: typeof raw.date === 'string' && DATE.test(raw.date) ? raw.date : '',
    startTime: time(raw.startTime, '09:00'),
    endTime: time(raw.endTime, '16:00'),
    start: cleanPoint(raw.start),
    end: raw.end === 'last' ? 'last' : cleanPoint(raw.end) ?? 'start',
    ...cleanStops(raw),
    pins: Array.isArray(raw.pins) ? raw.pins.map(cleanPin).filter((p): p is Pin => p !== null).slice(0, MAX_PINS) : [],
  };
}

/** The previous form had 4 questions (region, group, style, details): the same question here. */
const OLD_STEPS = [0, 2, 3, 4];

export function cleanStep(raw: unknown): number {
  if (!isObject(raw)) return 0;
  const n = Math.max(0, Math.trunc(Number(raw.step)) || 0);
  // Only the previous form's drafts have `stops`.
  return 'stops' in raw ? OLD_STEPS[Math.min(n, OLD_STEPS.length - 1)] : Math.min(n, LAST_STEP);
}

// ── The draft on this device ────────────────────────────────────────────────

/**
 * The questions in progress, kept so a refresh or a closed tab doesn't lose them. A day old at
 * most; cleared once the day is saved, by "start over", and on sign-out (it can hold an address).
 */
export const WIZARD_KEY = 'router:tripPlanner.wizard';
const WIZARD_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export function readWizard(now = Date.now()): (WizardAnswers & { step: number }) | null {
  try {
    const raw = JSON.parse(localStorage.getItem(WIZARD_KEY) ?? 'null') as Loose | null;
    if (!raw || typeof raw.savedAt !== 'number' || now - raw.savedAt > WIZARD_MAX_AGE_MS) return null;
    const answers = cleanAnswers(raw);
    return answers && { ...answers, step: cleanStep(raw) };
  } catch { return null; }
}

export function writeWizard(d: (WizardAnswers & { step: number }) | null): void {
  try {
    if (d) localStorage.setItem(WIZARD_KEY, JSON.stringify({ ...d, savedAt: Date.now() }));
    else localStorage.removeItem(WIZARD_KEY);
  } catch { /* not kept; the wizard still works */ }
}

// ── The request ─────────────────────────────────────────────────────────────

/** Styles as the server knows them: the merged landscape chip stands for nature + photo. */
const requestStyles = (chosen: string[]) => [...new Set(chosen.flatMap(s => (s === 'nature' ? ['nature', 'photo'] : [s])))];

/** The server takes names of up to 100 characters. */
const short = (label: string) => label.trim().slice(0, 100);

export function buildRequest(a: WizardAnswers, regionName: string): AiRouteRequest {
  let endPoint: AiRouteRequest['endPoint'] = null;
  if (typeof a.end === 'object') endPoint = { ...a.end, label: short(a.end.label) };
  else if (a.end === 'start' && a.start) endPoint = 'start';
  return {
    region: regionName,
    groupType: a.groupType as AiGroupType,
    styles: requestStyles(a.styles),
    startTime: a.startTime,
    endTime: a.endTime,
    date: a.date || null,
    userLocation: a.start && { lat: a.start.lat, lng: a.start.lng },
    startLabel: a.start && short(a.start.label),
    endPoint,
    stopsRange: { min: a.stopsMin, max: a.stopsMax },
    pinned: a.pins.map(p => ({ ...p, name: short(p.name) })),
  };
}

/**
 * The body for the check that runs while the form is filled in. Group and styles don't matter to it
 * (and may not be answered yet), so they are fixed: changing them doesn't check again.
 */
export const checkRequest = (a: WizardAnswers, regionName: string): AiRouteRequest | null =>
  regionName && dayLongEnough(a.startTime, a.endTime) ? { ...buildRequest(a, regionName), groupType: 'couple', styles: [] } : null;
