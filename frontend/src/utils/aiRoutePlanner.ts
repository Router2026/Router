// Pure helpers for the AI trip planner page: error messages and the
// draft that survives the login redirect.

import { ApiError } from '../api';
import { cleanAnswers, cleanStep, type WizardAnswers } from './tripWizard';

export type RouteErrorKind = 'auth' | 'rate_limit' | 'no_locations' | 'weather' | 'pins' | 'input' | 'network' | 'server';

export interface RouteErrorInfo {
  kind: RouteErrorKind;
  message: string;
  /** Whether a "try again" button makes sense. */
  canRetry: boolean;
}

/** True when the request was cancelled by the user (AbortController). */
export function isAbortError(err: unknown): boolean {
  return err instanceof DOMException
    ? err.name === 'AbortError'
    : (err as { name?: string } | null)?.name === 'AbortError';
}

function minutesText(seconds: number): string {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  return minutes === 1 ? 'דקה' : `${minutes} דקות`;
}

/** Maps any error from generating/saving a route to a friendly Hebrew message. */
export function describeRouteError(err: unknown): RouteErrorInfo {
  if (err instanceof ApiError) {
    if (err.status === 401) {
      return { kind: 'auth', message: 'פג תוקף ההתחברות. יש להתחבר מחדש כדי לתכנן מסלול', canRetry: false };
    }
    // The month's quota, the day's AI budget or an unverified account: the server's message says what to do.
    if (err.code === 'AI_QUOTA' || err.code === 'AI_PAUSED' || err.code === 'UNVERIFIED') {
      return { kind: 'rate_limit', message: err.message, canRetry: false };
    }
    if (err.status === 429) {
      const wait = err.retryAfterSec ? ` בעוד ${minutesText(err.retryAfterSec)}` : ' מאוחר יותר';
      return { kind: 'rate_limit', message: `הגעת למכסת המסלולים לשעה. אפשר לנסות שוב${wait}`, canRetry: false };
    }
    // By code, not status: errors sent on the progress stream arrive with status 500.
    if (err.code === 'NO_LOCATIONS') {
      return { kind: 'no_locations', message: 'לא מצאנו מספיק מקומות באזור הזה. נסו אזור או סגנון אחר', canRetry: false };
    }
    if (err.code === 'WEATHER_BLOCKED') {
      return {
        kind: 'weather',
        message: err.message || 'בתאריך הזה מזג האוויר לא מאפשר לטייל בבטחה באזור. נסו תאריך אחר או אזור אחר',
        canRetry: false,
      };
    }
    if (err.code === 'PIN_CONFLICT') {
      return { kind: 'pins', message: err.message || 'העצירות הנעוצות לא מסתדרות יחד. צריך לשנות שעה או משך של אחת מהן', canRetry: false };
    }
    if (err.status === 400) {
      // The backend already returns a short Hebrew message for validation errors.
      return { kind: 'input', message: err.message || 'חלק מהפרטים לא תקינים', canRetry: false };
    }
    return { kind: 'server', message: 'משהו השתבש ביצירת המסלול. נסו שוב בעוד רגע', canRetry: true };
  }
  if (err instanceof TypeError) {
    return { kind: 'network', message: 'אין חיבור לאינטרנט. בדקו את החיבור ונסו שוב', canRetry: true };
  }
  return { kind: 'server', message: 'משהו השתבש ביצירת המסלול. נסו שוב בעוד רגע', canRetry: true };
}

/** Same for an update of an existing day: the server's own texts say what clashes and what to change. */
export function describeReviseError(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 401) return describeRouteError(err).message;
    const own = ['PIN_CONFLICT', 'EDIT_CONFLICT', 'DUPLICATE_STOP', 'HOURLY_QUOTA', 'VALIDATION_ERROR'];
    if (own.includes(err.code ?? '') && err.message) return err.message;
    return 'עדכון המסלול נכשל. המסלול שלך לא השתנה, ואפשר לנסות שוב.';
  }
  return err instanceof TypeError ? describeRouteError(err).message : 'עדכון המסלול נכשל. המסלול שלך לא השתנה, ואפשר לנסות שוב.';
}

// ── Draft persistence across the login redirect ─────────────────────────────

export const DRAFT_KEY = 'router.tripPlannerDraft';
/** Drafts older than this are ignored (the user probably moved on). */
const DRAFT_MAX_AGE_MS = 30 * 60 * 1000;

export type PlannerDraft = WizardAnswers & { step: number };

export function saveDraft(draft: PlannerDraft, storage: Storage | null = safeSession()): void {
  try {
    storage?.setItem(DRAFT_KEY, JSON.stringify({ ...draft, savedAt: Date.now() }));
  } catch { /* storage may be blocked (private mode); the draft is a convenience only */ }
}

/** Reads and removes the draft. Returns null when missing, stale or malformed. */
export function takeDraft(storage: Storage | null = safeSession(), now = Date.now()): PlannerDraft | null {
  try {
    const raw = storage?.getItem(DRAFT_KEY);
    storage?.removeItem(DRAFT_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as { savedAt?: number };
    if (typeof d.savedAt !== 'number' || now - d.savedAt > DRAFT_MAX_AGE_MS) return null;
    const answers = cleanAnswers(d);
    return answers && { ...answers, step: cleanStep(d) };
  } catch {
    return null;
  }
}

function safeSession(): Storage | null {
  try {
    return globalThis.sessionStorage ?? null;
  } catch {
    return null;
  }
}

/** Minutes left in today's window below which the form suggests tomorrow (same rule as the server). */
const MIN_TODAY_WINDOW_MINUTES = 120;

function israelClock(now: Date): { date: string; minutes: number } {
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(now);
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const get = (t: string) => Number(parts.find(p => p.type === t)?.value ?? 0);
  return { date, minutes: get('hour') * 60 + get('minute') };
}

const toHhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const toMin = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };

/**
 * The form's opening date and start time: later today when the usual start has passed, tomorrow
 * when too little of the day is left. `date` '' means today.
 */
export function defaultTripSchedule(
  now: Date = new Date(),
  usual: { startTime: string; endTime: string } = { startTime: '09:00', endTime: '16:00' },
): { date: string; startTime: string; endTime: string } {
  const { date: today, minutes } = israelClock(now);
  const next = Math.ceil(minutes / 15) * 15;
  if (next <= toMin(usual.startTime)) return { date: '', ...usual };
  if (toMin(usual.endTime) - next < MIN_TODAY_WINDOW_MINUTES) {
    const d = new Date(`${today}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 1);
    return { date: d.toISOString().slice(0, 10), ...usual };
  }
  return { date: '', startTime: toHhmm(next), endTime: usual.endTime };
}
