// The conversation before the plan: what Router understood, said back in plain Hebrew, one short
// question at a time when something important is missing, and the problems the user has to decide about
// (a place that isn't in the catalogue, is closed, or isn't safe that day; hours that don't add up).
// Only then do the agents run. The state goes to the client and comes back with the next sentence; the
// facts about places are always read again from the DB.

import { createHash } from "node:crypto";
import { z } from "zod";
import { formatTime, parseTime } from "@/lib/ai-route/sequence";
import { sanitizeForPrompt } from "@/lib/ai-route/text";
import { getLocationById } from "@/lib/locations/location-service";
import { normalizeName } from "@/lib/locations/suggest";
import { attempt } from "./attempt";
import { assessPlaceStrict, fetchOpenMeteo, isDesert, MAX_FORECAST_DAYS_AHEAD, type DayWeather, type WeatherFetcher } from "./conditions-agent";
import { findPinConflicts, MAX_PINNED, type DayConstraints, type DayConflictError, type DayPoint, type MustStop, type PinnedStop } from "./day-constraints";
import { checkMustFits } from "./day-scheduler";
import { weatherAdvice } from "./day-weather";
import { MAX_STOPS, MIN_STOPS, validAnchor, type TripIntent } from "./intent-agent";
import { conditionHe } from "./labels";
import { israelToday } from "./llm";
import { openDuring } from "./opening-hours";
import { isAvoided, peopleText, suitPeople, type People } from "./people";
import { fetchPlaceNotices, fetchSavedHours, type HoursFetcher, type NoticeFetcher } from "./plan-check";
import { visitMinutes, type PlannerDeps } from "./planner-agent";
import { readRequest, ReadingSchema, type ReadDeps, type Reading } from "./reading";
import { geocode, resolvePlace, type FoundPlace, type PlaceSearch } from "./resolve-place";
import { placesAround } from "./search-agent";
import { sunTimes } from "./sun";
import { realisticStops, resolveTripDay } from "./trip-day";
import type { PoiCandidate } from "./types";

const DEFAULT_START = "08:00";
/** Stops in a day when the user didn't say how many. */
const MAX_OPEN_STOPS = 5;
const MAX_QUESTIONS = 2;
export const MAX_SAID = 20;
/** Ids of places that are on the map but not in `locations`. See also FOOD_ID_BASE and day-request.ts. */
const MAP_ID_BASE = -3001;
const SWAP_KM = 20;
const CHECK_TIMEOUT_MS = 8_000;

// ── State ───────────────────────────────────────────────────────────────────

const LatSchema = z.number().min(29.3).max(33.5);
const LngSchema = z.number().min(34).max(36);
export const PointSchema = z.object({ lat: LatSchema, lng: LngSchema, label: z.string().trim().min(1).max(100) });

const FoundSchema = z.object({
  name: z.string().max(120), lat: LatSchema, lng: LngSchema, locationId: z.number().int().positive().nullable(), category: z.string().max(40).nullable(), detail: z.string().max(120),
});
const KnownSchema = z.object({ /** As the user wrote it. */ said: z.string().max(60), found: FoundSchema.nullable(), others: z.array(FoundSchema).max(4) });

const RejectedSchema = z.object({ id: z.number().int().nullable(), name: z.string().max(120) });
export type Rejected = z.infer<typeof RejectedSchema>;

export const UnderstandingSchema = z.object({
  /** One conversation, for the log. */
  id: z.uuid(),
  said: z.array(z.string().max(500)).max(MAX_SAID),
  reading: ReadingSchema.extend({
    places: ReadingSchema.shape.places.max(12), search_query_he: z.string().max(300),
    regions: ReadingSchema.shape.regions.max(20), styles: ReadingSchema.shape.styles.max(20),
  }),
  readBy: z.enum(["model", "rules"]),
  known: z.array(KnownSchema).max(16),
  /** A point the user picked for the start, when it isn't a name to look up ("המיקום הנוכחי"). */
  start: PointSchema.nullable(),
  /** Problems the user saw and chose to live with. */
  accepted: z.array(z.string().max(80)).max(30),
  asked: z.array(z.enum(["area", "return", "start"])).max(3),
  /** Places the user refused, before the plan or after it. They never come back. */
  rejected: z.array(RejectedSchema).max(60),
});
export type Understanding = z.infer<typeof UnderstandingSchema>;

/** A button's value. `point`: for the start. */
export const AnswerSchema = z.object({ value: z.string().min(1).max(120), label: z.string().max(120).default(""), point: PointSchema.optional() });
export type Answer = z.infer<typeof AnswerSchema>;

export interface Option { value: string; label: string; point?: z.infer<typeof PointSchema>; /** The client asks the device where it is. */ locate?: boolean }
export interface Question { id: "area" | "return" | "start"; text: string; options: Option[] }
export interface Issue { id: string; message: string; /** The plan waits for the user's decision. */ blocking: boolean; options: Option[] }

export interface RecapItem { kind: "area" | "must" | "date" | "start" | "return" | "people" | "stops" | "wishes"; text: string; /** Not said by the user: our default. */ assumed?: boolean }
export interface UnderstandReply {
  understanding: Understanding;
  /** One or two sentences, as a person would say them. */
  recap: string;
  items: RecapItem[];
  weather: string | null;
  notice: string | null;
  question: Question | null;
  issues: Issue[];
  ready: boolean;
}

const bare = (name: string) => normalizeName(name).replace(/^ה(?=..)/, "");
const same = (a: string, b: string) => bare(a) === bare(b);
/** A stable key for a place the user named, whatever order the sentences are read in. */
export const mustKey = (name: string) => `m-${createHash("sha1").update(bare(name)).digest("hex").slice(0, 8)}`;

export function newUnderstanding(id: string): Omit<Understanding, "reading" | "readBy"> {
  return { id, said: [], known: [], start: null, accepted: [], asked: [], rejected: [] };
}

// ── Looking places up ───────────────────────────────────────────────────────

/** Whole areas and compass words: not a point on the map. */
const WHOLE_AREA = /^ה?(?:צפון|דרום|מרכז|גליל(?: ה?(?:עליון|תחתון|מערבי))?|גולן|רמת ה?גולן|נגב|ערבה|כרמל|שרון|שפלה|שומרון|ארץ|ישראל|מדבר|ים|חוף)$/;

export interface UnderstandDeps extends ReadDeps {
  resolve?: (name: string, region?: string) => Promise<PlaceSearch>;
  geocode?: (name: string) => Promise<FoundPlace | null>;
  load?: typeof getLocationById;
  fetchWeather?: WeatherFetcher;
  notices?: NoticeFetcher;
  hours?: HoursFetcher;
  around?: typeof placesAround;
  planner?: PlannerDeps;
  /** Where the user left from in their last saved trip. */
  lastStart?: () => Promise<DayPoint | null>;
}

async function lookUp(u: Understanding, deps: UnderstandDeps): Promise<Understanding> {
  const resolve = deps.resolve ?? ((name: string, region?: string) => resolvePlace(name, region));
  const onMap = deps.geocode ?? geocode;
  const region = u.reading.regions.length === 1 ? u.reading.regions[0] : undefined;
  const known = [...u.known];
  const missing = new Map<string, Reading["places"][number]>();
  for (const p of u.reading.places) {
    if (p.role === "avoid" || WHOLE_AREA.test(normalizeName(p.name)) || known.some((k) => same(k.said, p.name))) continue;
    // A place that is both the area and a stop is looked up as a stop.
    if (!missing.has(bare(p.name)) || p.role === "must") missing.set(bare(p.name), p);
  }
  const found = await Promise.all([...missing.values()].map(async (p) => {
    // People leave from towns; the catalogue has nature places with a town in their name.
    const town = p.role === "start" || p.role === "end" ? await onMap(p.name).catch(() => null) : null;
    const r: PlaceSearch = town ? { found: town, others: [] } : await resolve(p.name, region);
    return { said: p.name, found: r.found, others: r.others.slice(0, 3) };
  }));
  return { ...u, known: [...known, ...found].slice(-16) };
}

const clip = (f: FoundPlace): FoundPlace => ({ ...f, name: f.name.slice(0, 120), detail: f.detail.slice(0, 120), category: f.category?.slice(0, 40) ?? null });

async function toPlace(f: FoundPlace, index: number, load: typeof getLocationById): Promise<PoiCandidate> {
  const row = f.locationId ? await load(f.locationId) : null;
  if (row && Number.isFinite(Number(row.latitude)) && Number.isFinite(Number(row.longitude))) {
    return {
      id: row.id, name: row.name, category: row.category, regionName: row.region_name ?? null, lat: Number(row.latitude), lng: Number(row.longitude),
      durationMinutes: row.duration_minutes ?? null, difficulty: row.difficulty ?? null, hasWater: !!row.has_water, waterSeasonal: !!row.water_seasonal, hasShade: !!row.has_shade,
      accessible: !!row.accessible, rating: null, description: sanitizeForPrompt(row.description), mainImage: row.main_image ?? null, sources: [],
    };
  }
  return {
    id: MAP_ID_BASE - index, name: sanitizeForPrompt(f.name, 100), category: f.category ?? "עצירה אישית", regionName: null, lat: f.lat, lng: f.lng, durationMinutes: null,
    difficulty: null, hasWater: false, hasShade: false, accessible: false, rating: null, description: "", mainImage: null, sources: [],
  };
}

// ── From the state to the day's rules ───────────────────────────────────────

interface Must { key: string; said: string; found: FoundPlace | null; others: FoundPlace[]; place: PoiCandidate | null; minutes: number | null; time: string | null }
export interface Settled {
  must: Must[];
  near: TripIntent["anchor"];
  areaName: string | null;
  date: string;
  depart: string;
  end: string;
  endKind: "time" | "dark" | "length" | "assumed";
  sunset: string;
  origin: DayPoint | null;
  destination: DayPoint | null;
  notice: string | null;
  stops: { min: number; max: number; asked: boolean };
  people: People;
}

const CENTER = { lat: 31.9, lng: 35.0 };

export async function settle(u: Understanding, deps: Pick<UnderstandDeps, "load" | "now"> = {}): Promise<Settled> {
  const r = u.reading;
  const now = deps.now ?? new Date();
  const lookup = (name: string) => u.known.find((k) => same(k.said, name));
  const point = (role: "start" | "end" | "area") => r.places.filter((p) => p.role === role).map((p) => lookup(p.name)?.found).filter((f): f is FoundPlace => !!f).at(-1) ?? null;
  const must = await Promise.all(r.places.filter((p) => p.role === "must").slice(0, MAX_PINNED).map(async (p, i): Promise<Must> => {
    const k = lookup(p.name);
    return { key: mustKey(p.name), said: p.name, found: k?.found ?? null, others: k?.others ?? [], place: k?.found ? await toPlace(k.found, i, deps.load ?? getLocationById) : null, minutes: p.minutes, time: p.time };
  }));

  const area = point("area");
  const first = must.find((m) => m.place)?.place ?? null;
  const near = validAnchor(area ?? first);
  const start = point("start");
  const origin: DayPoint | null = start ? { lat: start.lat, lng: start.lng, label: start.name } : u.start;
  const end = point("end");
  const at = near ?? origin ?? CENTER;

  // Hours: what was said, else until dark. The window decides if "today" still works.
  const wanted = r.date ?? israelToday(now).date;
  const ends = (date: string, from: string): string => {
    if (r.return_time) return r.return_time;
    if (r.day_hours) return formatTime(Math.min(23 * 60 + 45, parseTime(from) + Math.round(r.day_hours * 60)));
    return sunTimes(date, at).sunset;
  };
  const asked = r.start_time ?? DEFAULT_START;
  const day = resolveTripDay({ date: wanted, dayStart: asked, dayEnd: ends(wanted, asked) }, now);
  const dayEnd = ends(day.date, day.dayStart);

  const window = parseTime(dayEnd) - parseTime(day.dayStart);
  const least = must.length + (r.food ? 1 : 0);
  const fits = Math.max(MIN_STOPS, Math.min(MAX_OPEN_STOPS, realisticStops(window)));
  const max = Math.min(MAX_STOPS, Math.max(r.max_stops ?? fits, least));
  return {
    must, near, areaName: r.places.filter((p) => p.role === "area").at(-1)?.name ?? null,
    date: day.date, depart: day.dayStart, end: dayEnd,
    endKind: r.return_time ? "time" : r.day_hours ? "length" : r.until_dark ? "dark" : "assumed",
    sunset: sunTimes(day.date, at).sunset,
    origin, destination: end ? { lat: end.lat, lng: end.lng, label: end.name } : origin,
    // Only worth saying when it isn't what they asked for.
    notice: r.date ? day.notice : null,
    stops: { max, min: Math.min(max, Math.max(r.min_stops ?? Math.min(MIN_STOPS, fits), least)), asked: r.max_stops !== null },
    people: { group: r.group, small_kids: r.small_kids, stroller: r.stroller, elderly: r.elderly, wheelchair: r.wheelchair, dog: r.dog, kosher: r.kosher, budget: r.budget, cheap: r.cheap },
  };
}

const avoidOf = (u: Understanding): NonNullable<TripIntent["avoid"]> => ({
  ids: u.rejected.flatMap((x) => (x.id !== null && x.id > 0 ? [x.id] : [])),
  names: [...u.rejected.map((x) => x.name), ...u.reading.places.filter((p) => p.role === "avoid").map((p) => p.name)],
  categories: u.reading.avoid_categories,
});

/** The same request for the agents. Places that weren't found aren't in it: the caller stops on those first. */
export function toIntent(u: Understanding, s: Settled, seen: number[] = []): TripIntent {
  const r = u.reading;
  const pinned = s.must.flatMap((m): PinnedStop[] => (m.place && m.time ? [{ key: m.key, place: m.place, start: m.time, minutes: m.minutes ?? visitMinutes(m.place) }] : []));
  const must = s.must.flatMap((m): MustStop[] => (m.place && !m.time ? [{ key: m.key, place: m.place, minutes: m.minutes }] : []));
  const constraints: DayConstraints = {
    pinned, must, countAsked: s.stops.asked, minStops: s.stops.min, maxStops: s.stops.max, destination: s.destination, originLabel: s.origin?.label ?? null,
  };
  return {
    // A named spot is the area; whole regions count only when there is none.
    regions: s.near ? [] : r.regions, anchor: s.near,
    styles: r.styles, difficulty: (r.small_kids || r.stroller || r.elderly) && r.difficulty === "any" ? "easy" : r.difficulty,
    needs_water: r.needs_water, needs_shade: r.needs_shade, needs_accessible: r.needs_accessible,
    date: s.date, start_time: s.depart, end_time: s.end, max_stops: s.stops.max, search_query_he: r.search_query_he, language: r.language,
    origin: s.origin ? { lat: s.origin.lat, lng: s.origin.lng } : null, constraints, people: s.people, avoid: avoidOf(u),
    ...(seen.length ? { seen } : {}), food: r.food, said: u.said,
    asked: { ...(r.max_stops ? { stops: r.max_stops } : {}), ...(s.notice ? { moved: s.notice } : {}) },
  };
}

// ── Saying it back ──────────────────────────────────────────────────────────

function dateText(date: string, now: Date): string {
  const today = israelToday(now).date;
  const ahead = Math.round((Date.parse(date) - Date.parse(today)) / 86_400_000);
  if (ahead === 0) return "היום";
  const d = new Date(`${date}T12:00:00Z`);
  const day = new Intl.DateTimeFormat("he-IL", { timeZone: "UTC", weekday: "long" }).format(d);
  return ahead === 1 ? `מחר (${day})` : `ב${day}, ${d.getUTCDate()}.${d.getUTCMonth() + 1}`;
}

const REGION_HE: Record<string, string> = {
  golan_hermon: "הגולן", galil_u: "הגליל העליון", galil_w: "הגליל המערבי", galil_t: "הגליל התחתון והכנרת", carmel_emek: "הכרמל", emek: "עמק יזרעאל והגלבוע", coast_sharon: "מישור החוף", shfela: "השפלה",
  shomron: "השומרון", yehuda: "גוש עציון והר חברון", jerusalem_gates: "הרי ירושלים", judean_desert: "מדבר יהודה וים המלח", negev_w: "הנגב המערבי", negev: "הנגב", paran_eilat: "אילת והערבה",
};
function regionText(slugs: string[]): string {
  const all = (...x: string[]) => x.every((s) => slugs.includes(s));
  if (all("golan_hermon", "galil_u", "galil_w", "galil_t")) return "הצפון";
  if (all("galil_u", "galil_w", "galil_t")) return "הגליל";
  if (all("negev", "negev_w", "paran_eilat")) return "הדרום";
  if (all("coast_sharon", "shfela") && slugs.length === 2) return "המרכז";
  const names = slugs.slice(0, 3).map((s) => REGION_HE[s] ?? s);
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} ו${names.at(-1)}` : names[0] ?? "";
}

const list = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} ו${xs.at(-1)}` : xs[0] ?? "");
const STYLE_HE: Record<string, string> = { water: "מים", nature: "טבע ונוף", hiking: "הליכה", photo: "תצפיות", beach: "חוף", history: "היסטוריה", geology: "גיאולוגיה", wine: "יין", village: "כפרים", family_activities: "מקומות לילדים" };

const AVOID_HE: Record<string, string> = { מצפה: "תצפיות", נוף: "תצפיות", חוף: "חופים", מעיין: "מעיינות", נחל: "נחלים", "אתר היסטורי": "אתרים היסטוריים" };

export function recapOf(u: Understanding, s: Settled, now: Date): { text: string; items: RecapItem[] } {
  const r = u.reading;
  const items: RecapItem[] = [];
  const area = s.areaName && !WHOLE_AREA.test(normalizeName(s.areaName)) ? s.areaName : regionText(r.regions);
  const musts = s.must.map((m) => `${m.place?.name ?? m.said}${m.time ? ` ב-${m.time}` : ""}${m.minutes ? ` (${m.minutes} דקות)` : ""}`);
  const when = dateText(s.date, now);
  const from = s.origin ? `מ${s.origin.label.replace(/^ה(?=מיקום)/, "ה")}` : "";
  const home = s.destination && s.origin && s.destination.label === s.origin.label ? "חזרה" : s.destination ? `הגעה ל${s.destination.label}` : "סיום";
  const until = { time: `עד ${s.end}`, dark: `עד החושך (בערך ${s.end})`, length: `עד ${s.end}`, assumed: `עד החושך (בערך ${s.end})` }[s.endKind];

  if (area) items.push({ kind: "area", text: `באזור ${area}` });
  if (musts.length) items.push({ kind: "must", text: `חייבים להיכנס ל${list(musts)}` });
  items.push({ kind: "date", text: when, assumed: !r.date });
  items.push({ kind: "start", text: `יציאה ${from ? `${from} ` : ""}ב-${s.depart}`, assumed: !r.start_time });
  items.push({ kind: "return", text: `${home} ${until}${s.destination ? ", כולל הנסיעה" : ""}`, assumed: s.endKind === "assumed" });
  const who = peopleText(s.people);
  if (who) items.push({ kind: "people", text: who });
  if (s.stops.asked) items.push({ kind: "stops", text: s.stops.min === s.stops.max ? `${s.stops.max} עצירות` : `${s.stops.min}–${s.stops.max} עצירות` });
  const wishes = [
    ...r.styles.filter((x) => x !== "family_activities" || !r.small_kids).map((x) => STYLE_HE[x]), r.needs_water && !r.styles.includes("water") ? "מים" : "", r.needs_shade ? "צל" : "",
    r.difficulty === "easy" ? "קל" : r.difficulty === "hard" ? "מאתגר" : "", r.needs_accessible && !r.stroller && !r.wheelchair ? "נגיש" : "",
    r.food ? (r.kosher ? "עצירת אוכל כשר" : "עצירה לאוכל או קפה") : r.kosher ? "כשר" : "",
    r.avoid_categories.length ? `בלי ${[...new Set(r.avoid_categories.map((c) => AVOID_HE[c] ?? c))].join(" ובלי ")}` : "",
    r.budget !== null ? `תקציב ${r.budget} ₪` : r.cheap ? "בזול" : "",
  ].filter(Boolean);
  if (wishes.length) items.push({ kind: "wishes", text: wishes.join(" · ") });

  const trip = [`טיול ${when}`, area ? `באזור ${area}` : "", musts.length ? `עם כניסה ל${list(musts)}` : "", who].filter(Boolean).join(" ");
  const tail = [s.stops.asked ? items.find((i) => i.kind === "stops")!.text : "", wishes.join(", ")].filter(Boolean).join(", ");
  const text = `${trip}. יוצאים ${from ? `${from} ` : ""}ב-${s.depart}, ו${s.destination && home === "חזרה" ? "חוזרים" : "מסיימים"} ${until}.${tail ? ` ${tail[0].toUpperCase()}${tail.slice(1)}.` : ""}`;
  return { text, items };
}

// ── What is missing ─────────────────────────────────────────────────────────

async function nextQuestion(u: Understanding, s: Settled, deps: UnderstandDeps): Promise<Question | null> {
  const r = u.reading;
  const open = (id: Question["id"]) => !u.asked.includes(id);
  const noArea = !s.near && !r.regions.length && !s.must.length;
  if (noArea) {
    return {
      id: "area", text: "לאיזה אזור בא לך?",
      options: [
        ...(s.origin ? [{ value: "area:near", label: `לא רחוק מ${s.origin.label}` }] : []),
        { value: "area:north", label: "צפון" }, { value: "area:center", label: "מרכז" }, { value: "area:jerusalem", label: "ירושלים והסביבה" }, { value: "area:south", label: "דרום" },
      ],
    };
  }
  if (u.asked.length >= MAX_QUESTIONS) return null;
  if (s.endKind === "assumed" && open("return")) {
    const late = parseTime(s.depart) + 180;
    return {
      id: "return", text: "עד מתי לחזור?",
      options: [...["16:00", "18:00"].filter((t) => parseTime(t) >= late).map((t) => ({ value: `return:${t}`, label: t })), { value: "return:dark", label: "עד החושך" }],
    };
  }
  if (!s.origin && open("start")) {
    const last = await deps.lastStart?.().catch(() => null);
    const point = last && PointSchema.safeParse(last);
    return {
      id: "start", text: "מאיפה יוצאים? ככה אחשב גם את הנסיעה הלוך וחזור.",
      options: [
        ...(point?.success ? [{ value: "start:point", label: point.data.label, point: point.data }] : []),
        { value: "start:point", label: "המיקום הנוכחי", locate: true }, { value: "start:any", label: "לא משנה" },
      ],
    };
  }
  return null;
}

/** Asks the sources about the places the user wants, and says what they have to decide. */
async function findIssues(u: Understanding, s: Settled, deps: UnderstandDeps): Promise<{ issues: Issue[]; weather: string | null }> {
  const now = deps.now ?? new Date();
  const issues: Issue[] = [];
  const places = s.must.flatMap((m) => (m.place ? [m.place] : []));
  const ids = places.map((p) => p.id).filter((id) => id > 0);
  const soft = async <T,>(what: string, p: Promise<T>): Promise<T | null> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try { return await Promise.race([p, new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error("timed out")), CHECK_TIMEOUT_MS); })]); }
    catch (err) { console.error(`[trip-agents:understand] ${what}`, err); return null; }
    finally { clearTimeout(timer); }
  };
  const ahead = Math.round((Date.parse(s.date) - Date.parse(israelToday(now).date)) / 86_400_000);
  const forecast = async (points: { lat: number; lng: number }[]): Promise<(DayWeather | null)[] | null> =>
    points.length && ahead >= 0 && ahead <= MAX_FORECAST_DAYS_AHEAD ? soft("forecast", attempt("forecast", 3_500, () => (deps.fetchWeather ?? fetchOpenMeteo)(points.map(({ lat, lng }) => ({ lat, lng })), s.date))) : null;

  const at = s.near ?? places[0] ?? null;
  const [days, notices, hours, conflict] = await Promise.all([
    forecast([...(at ? [at] : []), ...places]),
    ids.length ? soft("reports", (deps.notices ?? fetchPlaceNotices)(ids)) : null,
    ids.length ? soft("hours", (deps.hours ?? fetchSavedHours)(ids)) : null,
    soft("the hours together", hoursConflict(u, s, deps)),
  ]);
  const area = days?.[0];
  const weather = at && area && area.tempMaxC !== null
    ? `${Math.round(area.tempMaxC)}°${area.precipProb ? `, ${area.precipProb}% סיכוי לגשם` : ""}. ${weatherAdvice(area, isDesert(at.lat, at.lng))}`
    : ahead > MAX_FORECAST_DAYS_AHEAD ? "עדיין אין תחזית לתאריך הזה. כדאי לבדוק שוב קרוב לטיול." : null;

  /** Two places nearby that can really be visited that day. */
  const swaps = async (m: Must): Promise<Option[]> => {
    const from = m.place ?? s.near;
    if (!from) return [];
    const found = await soft("places nearby", (deps.around ?? placesAround)(from, { km: SWAP_KM, limit: 12 }));
    const fit = suitPeople((found ?? []).filter((p) => !places.some((x) => x.id === p.id)), toIntent(u, s), 2).slice(0, 6);
    const w = await forecast(fit);
    return fit.filter((p, i) => !assessPlaceStrict(p, w?.[i] ?? null).some((n) => n.severity === "reject")).slice(0, 2)
      .map((p) => ({ value: `swap:${m.key}:${p.id}`, label: `${p.name} במקום` }));
  };
  const drop = (m: Must): Option => ({ value: `drop:${m.key}`, label: "לוותר עליו" });
  const keep = (id: string): Option => ({ value: `keep:${id}`, label: "להיכנס בכל זאת" });
  const open = (id: string) => !u.accepted.includes(id);

  for (const m of s.must) {
    if (!m.place) {
      issues.push({
        id: `missing:${m.key}`, blocking: true, message: `לא מצאתי מקום בשם "${m.said}", לא במאגר שלנו ולא במפה. אפשר לכתוב אותו אחרת, או לבחור:`,
        options: [...(await swaps(m)), drop(m)],
      });
      continue;
    }
    const name = m.place.name;
    const i = places.indexOf(m.place);
    const which = `which:${m.key}`;
    if (m.others.length && !same(name, m.said) && open(which)) {
      issues.push({
        id: which, blocking: false, message: `יש כמה מקומות בשם "${m.said}". לקחתי את "${name}"${m.found?.detail ? ` (${m.found.detail})` : ""}. התכוונת לאחר?`,
        options: [...m.others.slice(0, 3).flatMap((o) => (o.locationId ? [{ value: `swap:${m.key}:${o.locationId}`, label: `${o.name}${o.detail ? ` (${o.detail})` : ""}` }] : [])), { value: `keep:${which}`, label: "זה המקום" }],
      });
    }
    if (m.place.id < 0 && open(`map:${m.key}`)) {
      issues.push({
        id: `map:${m.key}`, blocking: false,
        message: `"${name}" נמצא במפה${m.found?.detail ? ` (${m.found.detail})` : ""} אבל לא במאגר שלנו, אז אין לי עליו שעות פתיחה או דיווחים מהשטח. הוא ייכנס למסלול, וכדאי לבדוק לפני שיוצאים.`,
        options: [{ value: `keep:map:${m.key}`, label: "מעולה" }, ...(await swaps(m)).slice(0, 1)],
      });
    }
    const opening = openDuring(hours?.get(m.place.id), s.date, m.time ? parseTime(m.time) : 12 * 60, (m.time ? parseTime(m.time) : 12 * 60) + 1);
    const closed = opening && (opening.hours === "" || (m.time && !opening.open));
    const danger = notices?.find((n) => n.locationId === m.place!.id && n.danger !== false);
    const risky = assessPlaceStrict(m.place, days?.[i + (at ? 1 : 0)] ?? null).filter((n) => n.severity === "reject");
    const problem: [string, string] | null = closed ? [`closed:${m.key}`, `"${name}" סגור ${m.time ? `ב-${m.time}` : "ביום הזה"}, לפי שעות הפתיחה של Google${opening.hours ? ` (${opening.hours})` : ""}.`]
      : danger ? [`danger:${m.key}`, `מטייל דיווח על "${name}" ב-${danger.date.split("-").reverse().join(".")}: "${sanitizeForPrompt(danger.content, 120)}". הדיווח לא אומת.`]
      : risky.length ? [`weather:${m.key}:${s.date}`, `"${name}" עלול להיות מסוכן ביום הזה: ${risky.map((n) => conditionHe(n.code)).join(", ")}.`] : null;
    if (problem && open(problem[0])) issues.push({ id: problem[0], blocking: true, message: `${problem[1]} מה לעשות?`, options: [...(await swaps(m)), keep(problem[0]), drop(m)] });
  }
  if (conflict) issues.push(conflict);
  return { issues, weather };
}

export function conflictIssue(e: DayConflictError): Issue {
  return {
    id: "hours", blocking: true, message: `${e.reason} מה עדיף?`,
    options: e.options.map((o): Option => (o.kind === "end" ? { value: `end:${o.time}`, label: `לחזור ב-${o.time}` }
      : o.kind === "minutes" ? { value: `minutes:${o.key}:${o.minutes}`, label: `לקצר את ${o.name} ל-${o.minutes} דקות` }
      : { value: `drop:${o.key}`, label: `לוותר על ${o.name}` })),
  };
}

async function hoursConflict(u: Understanding, s: Settled, deps: UnderstandDeps): Promise<Issue | null> {
  const intent = toIntent(u, s);
  const c = intent.constraints!;
  const pins = findPinConflicts(c, { dayStart: s.depart, dayEnd: s.end, origin: s.origin });
  if (pins.length) {
    const keys = [...new Set(pins.flatMap((p) => p.keys))];
    return {
      id: "hours", blocking: true, message: pins.map((p) => p.message).join(" "),
      options: s.must.filter((m) => keys.includes(m.key)).map((m) => ({ value: `drop:${m.key}`, label: `לוותר על ${m.place?.name ?? m.said}` })),
    };
  }
  const e = await checkMustFits(intent, c, s.sunset, deps.planner);
  return e && conflictIssue(e);
}

// ── The conversation ────────────────────────────────────────────────────────

const AREAS: Record<string, [string, Reading["regions"]]> = {
  north: ["בצפון", ["golan_hermon", "galil_u", "galil_w", "galil_t"]], center: ["במרכז", ["coast_sharon", "shfela"]],
  jerusalem: ["בירושלים והסביבה", ["jerusalem_gates"]], south: ["בדרום", ["negev", "negev_w", "paran_eilat"]],
};

/** A button, applied by code: no model, no waiting. It is also said in words, for the next time the sentences are read. */
export async function applyAnswer(u: Understanding, a: Answer, deps: Pick<UnderstandDeps, "load"> = {}): Promise<Understanding> {
  const [kind, ...rest] = a.value.split(":");
  const arg = rest.join(":");
  const say = (text: string) => [...u.said, text].slice(-MAX_SAID);
  const nameOf = (key: string) => u.reading.places.find((p) => p.role === "must" && mustKey(p.name) === key)?.name;
  const reading = (change: Partial<Reading>): Reading => ({ ...u.reading, ...change });
  const ends = (time: string) => ({ return_time: time, until_dark: false, day_hours: null });

  switch (kind) {
    case "area": {
      if (arg === "near") {
        const from = u.reading.places.find((p) => p.role === "start")?.name;
        if (from) return { ...u, said: say(`באזור ${from}`), reading: reading({ places: [...u.reading.places, { name: from, role: "area", minutes: null, time: null }] }) };
        // The start is a point without a name to look up: the area gets the same point.
        if (!u.start) return u;
        return { ...u, said: say("באזור נקודת היציאה"), known: [...u.known, { said: "נקודת היציאה", found: { name: u.start.label, lat: u.start.lat, lng: u.start.lng, locationId: null, category: null, detail: "" }, others: [] }],
          reading: reading({ places: [...u.reading.places, { name: "נקודת היציאה", role: "area", minutes: null, time: null }] }) };
      }
      const area = AREAS[arg];
      return area ? { ...u, said: say(area[0]), reading: reading({ regions: area[1] }) } : u;
    }
    case "return":
    case "end":
      if (arg === "dark") return { ...u, said: say("לחזור עד החושך"), reading: reading({ return_time: null, until_dark: true, day_hours: null }) };
      return /^([01]\d|2[0-3]):[0-5]\d$/.test(arg) ? { ...u, said: say(`לחזור עד ${arg}`), reading: reading(ends(arg)) } : u;
    case "start":
      return arg === "point" && a.point ? { ...u, start: a.point } : u;
    case "keep":
      return { ...u, accepted: [...new Set([...u.accepted, arg.slice(0, 80)])].slice(-30) };
    case "drop": {
      const name = nameOf(arg);
      if (!name) return u;
      const found = u.known.find((k) => same(k.said, name))?.found;
      return { ...u, said: say(`לוותר על ${name}`), rejected: [...u.rejected, { id: found?.locationId ?? null, name: found?.name ?? name }].slice(-60),
        reading: reading({ places: u.reading.places.map((p) => (p.role === "must" && same(p.name, name) ? { ...p, role: "avoid" as const } : p)) }) };
    }
    case "minutes": {
      const [key, n] = [rest[0], Number(rest[1])];
      const name = nameOf(key);
      if (!name || !Number.isInteger(n) || n < 10 || n > 480) return u;
      return { ...u, said: say(`להיות ב${name} ${n} דקות`), reading: reading({ places: u.reading.places.map((p) => (p.role === "must" && same(p.name, name) ? { ...p, minutes: n } : p)) }) };
    }
    case "swap": {
      const name = nameOf(rest[0]);
      const row = name && Number(rest[1]) > 0 ? await (deps.load ?? getLocationById)(Number(rest[1])) : null;
      if (!name || !row) return u;
      const label = sanitizeForPrompt(row.name, 60);
      const found: FoundPlace = clip({ name: row.name, lat: Number(row.latitude), lng: Number(row.longitude), locationId: row.id, category: row.category, detail: row.region_name ?? "" });
      return { ...u, said: say(`לוותר על ${name}. להיכנס ל${label}`), known: [...u.known.filter((k) => !same(k.said, label)), { said: label, found, others: [] }].slice(-16),
        accepted: [...u.accepted, `which:${mustKey(label)}`].slice(-30),
        reading: reading({ places: u.reading.places.map((p) => (p.role === "must" && same(p.name, name) ? { ...p, name: label } : p)) }) };
    }
    default: return u;
  }
}

export interface Turn { message?: string; answer?: Answer }

/** One turn: a sentence or a button, and what Router understands now. */
export async function understand(current: Understanding | null, turn: Turn, id: string, deps: UnderstandDeps = {}): Promise<UnderstandReply> {
  let u: Understanding;
  if (turn.message) {
    const before = current ?? { ...newUnderstanding(id), reading: null as never, readBy: "model" as const };
    const said = [...before.said, sanitizeForPrompt(turn.message, 500)].slice(-MAX_SAID);
    const { reading, by } = await readRequest(said, current?.reading ?? null, deps);
    // "Near the start" and other places that came from a button aren't words to find in the sentences.
    const named = reading.places.some((p) => p.role === "area") || reading.regions.length;
    const kept = named ? [] : before.reading?.places.filter((p) => p.name === "נקודת היציאה") ?? [];
    u = { ...before, said, reading: { ...reading, places: [...reading.places, ...kept] }, readBy: by };
    // A start said in words replaces a point picked before.
    if (reading.places.some((p) => p.role === "start")) u = { ...u, start: null };
  } else {
    if (!current) throw new Error("nothing was said");
    u = turn.answer ? await applyAnswer(current, turn.answer, deps) : current;
  }
  u = await lookUp(u, deps);
  u = { ...u, known: u.known.map((k) => ({ ...k, said: k.said.slice(0, 60), found: k.found && clip(k.found), others: k.others.map(clip) })) };
  return describeUnderstanding(u, deps);
}

export async function describeUnderstanding(u: Understanding, deps: UnderstandDeps = {}): Promise<UnderstandReply> {
  const now = deps.now ?? new Date();
  const s = await settle(u, deps);
  const [{ issues, weather }, question] = await Promise.all([findIssues(u, s, deps), nextQuestion(u, s, deps)]);
  const blocked = issues.some((i) => i.blocking);
  // One thing at a time: a decision about a place comes before a question.
  const ask = blocked ? null : question;
  const { text, items } = recapOf(u, s, now);
  return {
    understanding: ask && !u.asked.includes(ask.id) ? { ...u, asked: [...u.asked, ask.id] } : u,
    recap: text, items, weather, notice: s.notice, question: ask, issues, ready: !blocked && ask?.id !== "area",
  };
}

/** Is this place one the user said no to in this conversation? */
export const wasRejected = (u: Understanding, p: Pick<PoiCandidate, "id" | "name">) => isAvoided(p, avoidOf(u));
