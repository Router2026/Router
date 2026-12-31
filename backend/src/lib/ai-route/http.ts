// Request parsing and response mapping for POST /api/ai/generate-route.
// Kept separate from the route handler so it can be unit-tested without Next.js.

import { z } from "zod";
import { isTripStyle, type TripStyle } from "./categories";
import { stopInsight } from "./fallback";
import type { PlannedRoute } from "./generate";
import { GROUP_TYPES, MAX_STOPS, MIN_STOPS, type RoutePreferences } from "./plan-input";
import { parseTime } from "./sequence";
import type { Tweak } from "@/lib/trip-agents/tweaks";
import type { ClientPlan } from "@/lib/trip-agents/client";
import type { PlanCheck } from "@/lib/trip-agents/unmet";
import { MAX_PINNED, MAX_PIN_MINUTES, MIN_PIN_MINUTES, type DayConstraints, type DayPoint } from "@/lib/trip-agents/day-constraints";

/** Shortest day window we accept, in minutes. */
export const MIN_WINDOW_MINUTES = 60;

export const TimeSchema = z.string().regex(/^([01]?\d|2[0-3]):[0-5]\d$/);

/** Israel and the Golan, generously. */
const PointSchema = z.object({ lat: z.number().min(29.3).max(33.5), lng: z.number().min(34).max(36) });
const LabelSchema = z.string().trim().min(1).max(100);

/** A stop with a fixed place, start and length. */
export const PinnedSchema = PointSchema.extend({
  key: z.string().min(1).max(40),
  /** A place from `locations`; absent for a free name with a position. */
  locationId: z.number().int().positive().nullable().optional(),
  name: LabelSchema,
  start: TimeSchema,
  minutes: z.number().int().min(MIN_PIN_MINUTES).max(MAX_PIN_MINUTES),
});

const RequestSchema = z.object({
  region: z.string().trim().min(1).max(100),
  groupType: z.enum(GROUP_TYPES),
  styles: z.array(z.string().max(40)).max(12).default([]),
  startTime: TimeSchema.default("09:00"),
  endTime: TimeSchema.default("16:00"),
  userLocation: z
    .object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) })
    .nullable()
    .optional(),
  maxStops: z.number().int().min(MIN_STOPS).max(MAX_STOPS).nullable().optional(),
  /** Trip day, "YYYY-MM-DD" (Israel). Missing or past → today. Drives the weather check. */
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  // Accepted for backward compatibility; food/coffee are not part of the nature planner.
  includeFood: z.boolean().optional(),
  includeCoffee: z.boolean().optional(),
  /** "Tweak the plan" on the result: the same request with one change (lib/trip-agents/tweaks.ts). */
  tweak: z.enum(["less_driving", "easier", "more_water", "shorter"]).optional(),
  /** The previous plan's middle, for the "less driving" tweak. */
  near: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }).nullable().optional(),
  // The user's hard rules (lib/trip-agents/day-constraints.ts). Any of them turns on the strict day.
  /** Stops in the day, pinned ones included. */
  stopsRange: z.object({ min: z.number().int().min(MIN_STOPS).max(MAX_STOPS), max: z.number().int().min(MIN_STOPS).max(MAX_STOPS) }).optional(),
  pinned: z.array(PinnedSchema).max(MAX_PINNED).optional(),
  /** What the start point (userLocation) is called. */
  startLabel: LabelSchema.nullable().optional(),
  /** Where the day ends: back at the start point, another place, or (absent) at the last stop. */
  endPoint: z.union([z.literal("start"), PointSchema.extend({ label: LabelSchema })]).nullable().optional(),
});

/** A pinned stop as the form sends it; its facts come from the DB later (day-request.ts). */
export interface PinnedRequest {
  key: string;
  locationId: number | null;
  name: string;
  lat: number;
  lng: number;
  start: string;
  minutes: number;
}

export interface ParsedRouteRequest {
  region: string;
  groupType: RoutePreferences["groupType"];
  styles: TripStyle[];
  dayStart: string;
  dayEnd: string;
  start: { lat: number; lng: number } | null;
  maxStops: number | null;
  /** "YYYY-MM-DD" as sent by the form; resolved against today in wizardIntent. */
  date: string | null;
  tweak?: Tweak;
  near?: { lat: number; lng: number } | null;
  /** The hard rules as sent; null / absent for requests without them. */
  rules?: { min: number; max: number; pinned: PinnedRequest[]; destination: DayPoint | null; originLabel: string | null };
  /** The same rules with the pinned places' facts (set by the route handler). */
  constraints?: DayConstraints;
}

export type ParseResult =
  | { ok: true; value: ParsedRouteRequest }
  | { ok: false; message: string };

/** Normalizes "9:05" to "09:05". */
export function normalizeTime(t: string): string {
  const [h, m] = t.split(":");
  return `${h.padStart(2, "0")}:${m}`;
}

export function parseRouteRequest(body: unknown): ParseResult {
  const parsed = RequestSchema.safeParse(body);
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path.join(".") || "body";
    return { ok: false, message: `ערך לא תקין בשדה: ${field}` };
  }
  const v = parsed.data;
  const dayStart = normalizeTime(v.startTime);
  const dayEnd = normalizeTime(v.endTime);
  if (parseTime(dayEnd) - parseTime(dayStart) < MIN_WINDOW_MINUTES) {
    return { ok: false, message: "שעת הסיום חייבת להיות לפחות שעה אחרי שעת ההתחלה" };
  }

  let rules: ParsedRouteRequest["rules"];
  if (v.stopsRange || v.pinned?.length || v.endPoint) {
    if (v.stopsRange && v.stopsRange.min > v.stopsRange.max) return { ok: false, message: "כמות העצירות המינימלית גדולה מהמקסימלית" };
    if (v.endPoint === "start" && !v.userLocation) return { ok: false, message: "כדי לחזור לנקודת היציאה צריך לבחור מאיפה יוצאים" };
    const pinned = (v.pinned ?? []).map((p) => ({ ...p, locationId: p.locationId ?? null, start: normalizeTime(p.start) }));
    if (new Set(pinned.map((p) => p.key)).size !== pinned.length) return { ok: false, message: "ערך לא תקין בשדה: pinned" };
    const originLabel = v.startLabel ?? null;
    rules = {
      min: v.stopsRange?.min ?? MIN_STOPS,
      max: v.stopsRange?.max ?? v.maxStops ?? MAX_STOPS,
      pinned,
      destination: v.endPoint === "start" ? { ...v.userLocation!, label: originLabel ?? "נקודת היציאה" } : v.endPoint ?? null,
      originLabel,
    };
  }

  return {
    ok: true,
    value: {
      region: v.region,
      groupType: v.groupType,
      // Unknown styles are ignored rather than rejected, so new UI options degrade gracefully.
      styles: [...new Set(v.styles.filter(isTripStyle))],
      dayStart,
      dayEnd,
      start: v.userLocation ?? null,
      maxStops: v.maxStops ?? null,
      date: v.date ?? null,
      ...(v.tweak ? { tweak: v.tweak, near: v.near ?? null } : {}),
      ...(rules ? { rules } : {}),
    },
  };
}

export const STYLE_LABELS: Record<TripStyle, string> = {
  history: "היסטוריה", water: "מים", photo: "צילום", nature: "טבע",
  hiking: "טיולים", beach: "חוף", geology: "גיאולוגיה",
  wine: "נוף", village: "כפרים", family_activities: "לילדים",
};

export const GROUP_LABELS: Record<RoutePreferences["groupType"], string> = {
  solo: "יחיד", couple: "זוג", family: "משפחה", friends: "חברים",
};

export interface ApiRouteStop {
  /** null: a pinned stop that is not in `locations` (free name + position). */
  location_id: number | null;
  poi_name: string;
  category: string;
  latitude: number;
  longitude: number;
  main_image: string | null;
  order_index: number;
  arrival_time: string;
  departure_time: string;
  duration_minutes: number;
  drive_minutes_from_prev: number;
  distance_from_prev_km: number;
  smart_insight: string;
  /** Why this stop is here, at this time (trip agents only). */
  reason?: string;
  /** The user's pin (its key): fixed place, time and length. */
  pinned_key?: string;
}

export interface ApiRoute {
  /** Set only when the AI agents planned it: sent back on save, it marks the route as AI-made. */
  ai_run_id?: string;
  name: string;
  description: string;
  region: string;
  region_id: number;
  group_type: string;
  style: string;
  source: PlannedRoute["source"];
  start_time: string;
  end_time: string;
  total_duration_hours: number;
  total_distance_km: number;
  total_drive_minutes: number;
  /** How the day was built (trip agents only). */
  why?: string;
  sunset?: string;
  conditions?: RouteConditions;
  /** "YYYY-MM-DD" (Israel) the route was planned for. */
  trip_date?: string;
  /** Set when the day or start time differs from what the form asked (e.g. the start had passed). */
  notice?: string | null;
  stops: ApiRouteStop[];
  /**
   * The trip agents' full day plan (as the free-text planner gets it: reasons, tips, left-out places,
   * alternatives) so the form can show it and let the user edit it before saving. Agents only.
   */
  plan?: ClientPlan;
  /** The backup planner's final check (with the agents it is in `plan`). */
  check?: PlanCheck;
}

/** Weather and safety for the trip day (trip agents only). Saved with the route (migration 0024). */
export interface RouteConditions {
  /** "YYYY-MM-DD" the forecast was checked for. */
  date: string;
  forecast_available: boolean;
  /** Agent 5's sentence about the day's weather, if there was anything to say. */
  note: string | null;
  /** Places left out or flagged because of the weather, and places that did not fit the day. */
  warnings: string[];
  safety: string;
}

/** Maps a planned route to the API response. Every stop field comes from the DB candidate. */
export function toApiRoute(
  route: PlannedRoute,
  req: ParsedRouteRequest,
  region: { id: number; name: string },
): ApiRoute {
  const totalMinutes = Math.max(0, parseTime(route.endTime) - parseTime(req.dayStart));
  return {
    name: route.title,
    description: `מסלול מותאם ל${GROUP_LABELS[req.groupType]} באזור ${region.name}`,
    region: region.name,
    region_id: region.id,
    group_type: req.groupType,
    style: req.styles.map((s) => STYLE_LABELS[s]).join(", ") || "טבע",
    source: route.source,
    start_time: req.dayStart,
    end_time: route.endTime,
    total_duration_hours: Math.round((totalMinutes / 60) * 10) / 10,
    total_distance_km: route.totalDistanceKm,
    total_drive_minutes: route.totalDriveMinutes,
    stops: route.stops.map((s) => ({
      location_id: s.candidate.locationId,
      poi_name: s.candidate.name,
      category: s.candidate.category,
      latitude: s.candidate.lat,
      longitude: s.candidate.lng,
      main_image: s.candidate.mainImage,
      order_index: s.orderIndex,
      arrival_time: s.arrivalTime,
      departure_time: s.departureTime,
      duration_minutes: s.visitMinutes,
      drive_minutes_from_prev: s.driveMinutesFromPrev,
      distance_from_prev_km: s.distanceFromPrevKm,
      smart_insight: s.reasoning || stopInsight(s.candidate),
    })),
  };
}
