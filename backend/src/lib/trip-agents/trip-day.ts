// Which day and hours a trip is really for, and how many stops fit them without rushing.

import type { ParsedRouteRequest } from "@/lib/ai-route/http";
import { formatTime, parseTime } from "@/lib/ai-route/sequence";
import { israelToday } from "./llm";

/** Visit, drive and a breather: planning more stops than this allows makes a rushed day. */
const REALISTIC_MINUTES_PER_STOP = 90;
export const realisticStops = (minutes: number) => Math.floor(minutes / REALISTIC_MINUTES_PER_STOP);

/** Minutes left in today's window below which the trip moves to tomorrow. */
export const MIN_TODAY_WINDOW_MINUTES = 120;

/** Current time in Israel in minutes since midnight. */
export function israelNowMinutes(now: Date): number {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Jerusalem", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return get("hour") * 60 + get("minute");
}

function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export interface TripDay {
  /** "YYYY-MM-DD" (Israel) the route is planned for. */
  date: string;
  dayStart: string;
  dayEnd: string;
  /** Hebrew line for the user when the day or start time differs from what the form asked. */
  notice: string | null;
}

/**
 * The day the route is really for. A trip "today" can't start in the past: the start moves to the
 * next quarter hour, and when less than two hours of the window are left the trip moves to tomorrow
 * with the hours the form asked for.
 */
export function resolveTripDay(req: Pick<ParsedRouteRequest, "date" | "dayStart" | "dayEnd">, now: Date = new Date()): TripDay {
  const date = tripDate(req.date, now);
  const today = israelToday(now).date;
  if (date !== today) return { date, dayStart: req.dayStart, dayEnd: req.dayEnd, notice: null };

  const nowMin = Math.ceil(israelNowMinutes(now) / 15) * 15;
  const start = parseTime(req.dayStart);
  const end = parseTime(req.dayEnd);
  if (nowMin <= start) return { date, dayStart: req.dayStart, dayEnd: req.dayEnd, notice: null };
  if (end - nowMin < MIN_TODAY_WINDOW_MINUTES) {
    return {
      date: addDays(today, 1), dayStart: req.dayStart, dayEnd: req.dayEnd,
      notice: `היום כבר מאוחר לטיול בשעות האלה, אז תכננו אותו למחר, ${req.dayStart}–${req.dayEnd}`,
    };
  }
  const dayStart = formatTime(nowMin);
  return { date, dayStart, dayEnd: req.dayEnd, notice: `השעה ${req.dayStart} כבר עברה, אז הטיול מתחיל ב-${dayStart}` };
}

/** The form's trip day, or today when it is missing, invalid or already past. */
export function tripDate(requested: string | null, now: Date = new Date()): string {
  const today = israelToday(now).date;
  if (!requested || Number.isNaN(Date.parse(`${requested}T00:00:00Z`))) return today;
  return requested < today ? today : requested;
}

/** A start this far in the past is still today (the user left the page open a while). */
const PAST_START_GRACE_MINUTES = 60;

/** The day of a trip that leaves at exactly this time: today, or tomorrow once the time has passed. */
export function dayForStart(start: string, now: Date = new Date()): { date: string; notice: string | null } {
  const today = israelToday(now).date;
  if (parseTime(start) >= israelNowMinutes(now) - PAST_START_GRACE_MINUTES) return { date: today, notice: null };
  return { date: addDays(today, 1), notice: `השעה ${start} כבר עברה היום, אז בדקנו את מזג האוויר למחר` };
}
