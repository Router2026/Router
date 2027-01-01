// The trip day itself: what changed at a saved route's stops since it was planned. Reports of danger,
// closures or pollution, a stop that is closed at its hour, and weather that got worse. Only from our
// data and the forecast; a source that didn't answer is said, never filled in.

import { parseTime } from "@/lib/ai-route/sequence";
import { sanitizeForPrompt } from "@/lib/ai-route/text";
import { assessPlaceStrict, fetchOpenMeteo, MAX_FORECAST_DAYS_AHEAD, type WeatherFetcher } from "./conditions-agent";
import { conditionHe } from "./labels";
import { israelToday } from "./llm";
import { openDuring } from "./opening-hours";
import { fetchPlaceNotices, fetchSavedHours, type HoursFetcher, type NoticeFetcher } from "./plan-check";
import type { PoiCandidate } from "./types";

const TIMEOUT_MS = 8_000;

export interface DayAlert { locationId: number | null; name: string; kind: "report" | "closed" | "weather"; message: string }
export interface TripDayCheck { date: string; alerts: DayAlert[]; /** The forecast couldn't be read, or the day is too far for one. */ weatherChecked: boolean }

export interface SavedRoute {
  created_at?: string | Date | null;
  conditions?: { date?: string; warnings?: string[] } | null;
  stops: { location_id?: number | null; poi_name: string; arrival_time?: string | null; duration_minutes?: number | null; latitude?: number | null; longitude?: number | null; category?: string | null }[];
}
interface Facts { difficulty: string | null; has_water: boolean; has_shade: boolean; duration_minutes: number | null }
export interface TripDayDeps { notices?: NoticeFetcher; hours?: HoursFetcher; fetchWeather?: WeatherFetcher; facts?: (ids: number[]) => Promise<Map<number, Facts>>; now?: Date }

const fetchFacts = async (ids: number[]): Promise<Map<number, Facts>> => {
  const { rawDb } = await import("@/lib/db/raw-client");
  const { rows } = await rawDb.query<Facts & { id: number }>(`SELECT id, difficulty, has_water, has_shade, duration_minutes FROM locations WHERE id = ANY($1::int[])`, [ids]);
  return new Map(rows.map((r) => [r.id, r]));
};

async function soft<T>(what: string, p: Promise<T>): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([p, new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error("timed out")), TIMEOUT_MS); })]);
  } catch (err) {
    console.error(`[trip-day-check] ${what}`, err);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function checkTripDay(route: SavedRoute, date: string, deps: TripDayDeps = {}): Promise<TripDayCheck> {
  const ahead = Math.round((Date.parse(date) - Date.parse(israelToday(deps.now ?? new Date()).date)) / 86_400_000);
  const ids = [...new Set(route.stops.flatMap((s) => (s.location_id ? [Number(s.location_id)] : [])))];
  const placed = route.stops.filter((s) => s.latitude != null && s.longitude != null);
  const [notices, hours, facts, weather] = await Promise.all([
    ids.length ? soft("reports", (deps.notices ?? fetchPlaceNotices)(ids)) : [],
    ids.length ? soft("hours", (deps.hours ?? fetchSavedHours)(ids)) : null,
    ids.length ? soft("places", (deps.facts ?? fetchFacts)(ids)) : null,
    placed.length && ahead >= 0 && ahead <= MAX_FORECAST_DAYS_AHEAD
      ? soft("forecast", (deps.fetchWeather ?? fetchOpenMeteo)(placed.map((s) => ({ lat: Number(s.latitude), lng: Number(s.longitude) })), date)) : null,
  ]);

  const planned = route.created_at ? new Date(route.created_at).toISOString().slice(0, 10) : null;
  const sameDay = route.conditions?.date === date;
  const known = (name: string, label: string) => sameDay && !!route.conditions?.warnings?.some((w) => w.includes(name) && w.includes(label));
  const alerts: DayAlert[] = [];
  for (const s of route.stops) {
    const id = s.location_id ? Number(s.location_id) : null;
    const add = (kind: DayAlert["kind"], message: string) => alerts.push({ locationId: id, name: s.poi_name, kind, message });
    // Reports from before the planning were on the plan already.
    const report = id === null ? null : notices?.find((n) => n.locationId === id && n.danger !== false && (!planned || n.date >= planned));
    if (report) add("report", `מטייל דיווח ב-${report.date.split("-").reverse().join(".")} על "${s.poi_name}": "${sanitizeForPrompt(report.content, 160)}". הדיווח לא אומת.`);
    const from = s.arrival_time ? parseTime(s.arrival_time) : 12 * 60;
    const open = id === null ? null : openDuring(hours?.get(id), date, from, from + (s.duration_minutes || 60));
    if (open && !open.open && (s.arrival_time || !open.hours)) {
      add("closed", open.hours ? `"${s.poi_name}" לא פתוח בכל זמן הביקור. השעות באותו יום, לפי Google: ${open.hours}.` : `"${s.poi_name}" סגור באותו יום, לפי Google.`);
    }
    const day = weather?.[placed.indexOf(s)];
    if (day) {
      const f = id === null ? undefined : facts?.get(id);
      const place = { category: s.category ?? "", lat: Number(s.latitude), lng: Number(s.longitude), difficulty: f?.difficulty ?? null, hasWater: !!f?.has_water, hasShade: !!f?.has_shade, durationMinutes: f?.duration_minutes ?? null } as PoiCandidate;
      const labels = [...new Set(assessPlaceStrict(place, day).filter((n) => n.code !== "no_forecast").map((n) => conditionHe(n.code)))].filter((l) => !known(s.poi_name, l));
      if (labels.length) add("weather", `"${s.poi_name}": ${labels.join(", ")}, לפי התחזית העדכנית.`);
    }
  }
  return { date, alerts, weatherChecked: !placed.length || !!weather };
}
