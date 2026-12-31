// The free-text planner's backup when the trip agents can't run (model down, timeout, daily AI
// budget spent, ROUTE_PLANNER=basic): the non-AI planner (lib/ai-route/backup.ts) for the region
// named in the text (read without a model), shaped like the agents' ClientPlan so the page shows
// it the same way.

import { rawDb } from "@/lib/db/raw-client";
import { detectRegions } from "@/lib/search/regions";
import type { TripStyle } from "@/lib/ai-route/categories";
import type { ApiRoute, ParsedRouteRequest } from "@/lib/ai-route/http";
import type { ClientPlan, ClientStop } from "./client";
import type { Slot } from "./planner-agent";

export interface BackupRegion { id: number; name: string; slug: string }

/** Style words the backup can read from the text without a model. */
const STYLE_WORDS: [RegExp, TripStyle][] = [
  [/מים|מעיין|נחל|בריכ|מפל|water|spring/i, "water"],
  [/נוף|תצפית|שקיעה|view|sunset/i, "nature"],
  [/היסטורי|עתיק|ארכאולוג|history/i, "history"],
  [/חוף|ים\b|beach/i, "beach"],
  [/ילדים|משפחה|kids/i, "family_activities"],
  [/הליכה|הייק|hike|hiking/i, "hiking"],
];

export function stylesFromText(query: string): TripStyle[] {
  return [...new Set(STYLE_WORDS.filter(([re]) => re.test(query)).map(([, s]) => s))];
}

/** The region named in the text ("בצפון" picks its first region), or null. */
export async function resolveBackupRegion(query: string): Promise<BackupRegion | null> {
  const slug = detectRegions(query).slugs[0];
  if (!slug) return null;
  const { rows } = await rawDb.query<BackupRegion>(`SELECT id, name, slug FROM regions WHERE slug = $1 LIMIT 1`, [slug]);
  return rows[0] ?? null;
}

/** The backup planner's request from the text and the pinned trip day. */
export function backupRequest(query: string, region: BackupRegion, day: { date: string; start: string; end: string }): ParsedRouteRequest {
  return {
    region: region.name,
    groupType: /ילדים|משפחה|kids|family/i.test(query) ? "family" : "friends",
    styles: stylesFromText(query),
    dayStart: day.start,
    dayEnd: day.end,
    start: null,
    maxStops: null,
    date: day.date,
  };
}

function slotFor(arrival: string): Slot {
  const h = Number(arrival.slice(0, 2));
  if (h < 11) return "morning";
  return h < 14 ? "midday" : "afternoon";
}

/** The backup route in the agents' ClientPlan shape (plus `source: "backup"` for the page). */
export function backupToClientPlan(route: ApiRoute, date: string): ClientPlan & { source: "backup" } {
  const c = route.conditions;
  const stops: ClientStop[] = route.stops.map((s) => ({
    id: s.location_id ?? 0, // this planner only uses places from the DB
    name: s.poi_name,
    category: s.category,
    region: route.region,
    lat: s.latitude,
    lng: s.longitude,
    image: s.main_image,
    difficulty: null,
    hasWater: false,
    hasShade: false,
    accessible: false,
    arrival: s.arrival_time,
    departure: s.departure_time,
    visitMinutes: s.duration_minutes,
    driveMinutesFromPrev: s.drive_minutes_from_prev,
    distanceFromPrevKm: s.distance_from_prev_km,
    waitMinutes: 0,
    slot: slotFor(s.arrival_time),
    tip: s.smart_insight || null,
    reason: s.reason ?? "",
    conditions: [],
  }));
  const notes = [route.notice, c?.note, ...(c?.warnings ?? [])].filter((w): w is string => !!w);
  return {
    source: "backup",
    title: route.name,
    overview: route.description,
    why: "",
    conditionsNote: notes.length ? notes.join(" ") : null,
    safetyFooter: c?.safety ?? "בדקו את מצב המסלולים והתחזית לפני היציאה, וקחו מספיק מים.",
    date: route.trip_date ?? date,
    startTime: route.start_time,
    endTime: route.end_time,
    sunset: route.sunset ?? "",
    forecastAvailable: c?.forecast_available ?? false,
    totalDriveMinutes: route.total_drive_minutes,
    totalDistanceKm: route.total_distance_km,
    stops,
    dropped: [],
    rejected: [],
    alternatives: [],
    ...(route.check ? { check: route.check } : {}),
  };
}
