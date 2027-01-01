// The route planner form (TripPlanner → POST /api/ai/generate-route) on top of the trip agents.
// The form already gives region, styles, group, hours and stop count, so agent 1 is skipped:
// the intent is built here, agents 2–6 run, and the result is mapped to the existing ApiRoute
// shape so the page and saving keep working unchanged.

import { resolveCategories, type TripStyle } from "@/lib/ai-route/categories";
import { GROUP_LABELS, STYLE_LABELS, type ApiRoute, type ParsedRouteRequest, type RouteConditions } from "@/lib/ai-route/http";
import { MAX_STOPS as FORM_MAX_STOPS, MIN_STOPS as FORM_MIN_STOPS } from "@/lib/ai-route/plan-input";
import { constraintProblems, ConstraintViolationError } from "./day-constraints";
import { parseTime } from "@/lib/ai-route/sequence";
import { validAnchor, type TripIntent } from "./intent-agent";
import { conditionHe, DROP_REASON_HE, REJECT_CODES } from "./labels";
import type { PipelineResult } from "./pipeline";
import { planReason, stopReasons } from "./reasons";
import { toClientPlan } from "./client";
import { tripDate } from "./trip-day";
import { unmetWarnings } from "./unmet";

export { israelNowMinutes, MIN_TODAY_WINDOW_MINUTES, resolveTripDay, tripDate, type TripDay } from "./trip-day";

/** Hebrew search phrase per style (agent 2's semantic search). */
const STYLE_PHRASE: Record<TripStyle, string> = {
  water: "מעיינות ומסלולי מים",
  nature: "שמורות טבע ונוף",
  hiking: "מסלולי הליכה",
  photo: "תצפיות ונקודות צילום",
  beach: "חופים",
  history: "אתרים היסטוריים",
  geology: "תופעות גיאולוגיות",
  wine: "נוף כפרי",
  village: "כפרים ואתרים היסטוריים",
  family_activities: "מקומות מתאימים לילדים",
};

/** Typical visit + driving per stop, to size the day when the form doesn't give a count. */
const MINUTES_PER_STOP = 105;

export function stopsForWindow(dayStart: string, dayEnd: string, maxStops: number | null): number {
  const fit = Math.round((parseTime(dayEnd) - parseTime(dayStart)) / MINUTES_PER_STOP);
  const cap = maxStops ?? FORM_MAX_STOPS;
  return Math.max(FORM_MIN_STOPS, Math.min(cap, FORM_MAX_STOPS, fit));
}

export function wizardIntent(req: ParsedRouteRequest, regionSlug: string, now: Date = new Date()): TripIntent {
  const styles = req.styles;
  const pin = req.constraints?.pinned[0];
  const phrase = styles.length ? styles.map((s) => STYLE_PHRASE[s]).join(", ") : "טבע ונוף";
  return {
    regions: [regionSlug],
    styles,
    // Families get easy places; other groups take what fits.
    difficulty: req.groupType === "family" ? "easy" : "any",
    needs_water: styles.includes("water"),
    needs_shade: false,
    needs_accessible: false,
    date: tripDate(req.date, now),
    start_time: req.dayStart,
    end_time: req.dayEnd,
    // A number the user set as a rule isn't second-guessed by the length of the day.
    max_stops: req.constraints?.maxStops ?? stopsForWindow(req.dayStart, req.dayEnd, req.maxStops),
    // The region decides the area; the start point only adds the drive there. A pinned stop does pull
    // the search towards it: the day is built around it.
    anchor: pin ? validAnchor({ name: pin.place.name, lat: pin.place.lat, lng: pin.place.lng }) : null,
    ...(req.constraints ? { constraints: req.constraints } : {}),
    origin: req.start,
    search_query_he: req.groupType === "family" ? `${phrase} מתאים למשפחות` : phrase,
    language: "he",
  };
}

/** What the user asked, in their words, for agents 6 (review) and 5 (summary). */
export function wizardRequestText(req: ParsedRouteRequest, regionName: string): string {
  const styles = req.styles.map((s) => STYLE_LABELS[s]).join(", ");
  const categories = resolveCategories(req.styles).join(", ");
  return [
    `טיול יום באזור ${regionName} ל${GROUP_LABELS[req.groupType]}`,
    styles ? `בסגנון: ${styles} (${categories})` : "",
    `בין ${req.dayStart} ל-${req.dayEnd}`,
    req.constraints ? `${req.constraints.minStops === req.constraints.maxStops ? "" : `${req.constraints.minStops}-`}${req.constraints.maxStops} עצירות` : "",
    ...(req.constraints?.pinned ?? []).map((p) => `עצירה קבועה: ${p.place.name} ב-${p.start} ל-${p.minutes} דקות`),
  ].filter(Boolean).join(", ");
}

/** Weather and fit for the day, in Hebrew, so the user sees why places are in or out. */
export function routeConditions(r: Pick<PipelineResult, "plan" | "summary" | "conditions"> & Partial<Pick<PipelineResult, "check">>): RouteConditions {
  const warnings = [
    ...r.conditions.rejected.map((p) => {
      const why = p.codes.filter((c) => REJECT_CODES.has(c)).map(conditionHe);
      return `${p.name} הוצא מהמסלול: ${why.length ? why.join(", ") : "תנאי מזג האוויר"}`;
    }),
    // Kept in the plan, but worth knowing (rain, heat, wind, and dangers at a pinned stop). "No forecast" is said once below.
    ...r.plan.stops.flatMap((s) => {
      const notes = s.conditions.filter((c) => c.code !== "no_forecast");
      return notes.length ? [`${s.place.name}: ${notes.map((c) => conditionHe(c.code)).join(", ")}`] : [];
    }),
    ...r.plan.dropped.map((d) => `${d.place.name} לא נכנס למסלול: ${DROP_REASON_HE[d.reason] ?? d.reason}`),
    ...unmetWarnings(r.check),
  ];
  if (!r.conditions.forecastAvailable) {
    warnings.unshift("עדיין אין תחזית לתאריך הזה (היא זמינה עד כשבועיים מראש), אז מזג האוויר לא נבדק. כדאי לבדוק שוב לפני היציאה.");
  }
  return {
    date: r.conditions.date,
    forecast_available: r.conditions.forecastAvailable,
    note: r.summary.conditionsNote,
    warnings,
    safety: r.summary.safetyFooter,
  };
}

/** Throws when the finished day breaks a pinned stop or the number of stops without saying so. */
export function assertConstraints(plan: PipelineResult["plan"], req: Pick<ParsedRouteRequest, "constraints">, relaxedMin = false): void {
  if (!req.constraints) return;
  const problems = constraintProblems(
    plan.stops.map((s) => ({ id: s.place.id, arrival: s.arrivalTime, departure: s.departureTime, minutes: s.visitMinutes, drive: s.driveMinutesFromPrev })),
    req.constraints, relaxedMin || !!plan.shortfall,
  );
  if (problems.length) throw new ConstraintViolationError(problems);
}

/** Agents result → the route planner's existing response shape. */
export function agentsToApiRoute(r: PipelineResult, req: ParsedRouteRequest, region: { id: number; name: string }): ApiRoute {
  const totalMinutes = Math.max(0, parseTime(r.plan.endTime) - parseTime(req.dayStart));
  const reasons = stopReasons(r.plan, !!req.start, r.conditions.date);
  return {
    name: r.summary.title,
    description: r.summary.overview,
    why: r.summary.whyThisRoute || planReason(r.plan),
    sunset: r.plan.sunset,
    conditions: routeConditions(r),
    region: region.name,
    region_id: region.id,
    group_type: req.groupType,
    style: req.styles.map((s) => STYLE_LABELS[s]).join(", ") || "טבע",
    source: "ai",
    start_time: req.dayStart,
    end_time: r.plan.endTime,
    total_duration_hours: Math.round((totalMinutes / 60) * 10) / 10,
    total_distance_km: r.plan.totalDistanceKm,
    total_drive_minutes: r.plan.totalDriveMinutes,
    stops: r.plan.stops.map((s, i) => ({
      location_id: s.place.id > 0 ? s.place.id : null,
      poi_name: s.place.name,
      category: s.place.category,
      latitude: s.place.lat,
      longitude: s.place.lng,
      main_image: s.place.mainImage,
      order_index: i,
      arrival_time: s.arrivalTime,
      departure_time: s.departureTime,
      duration_minutes: s.visitMinutes,
      drive_minutes_from_prev: s.driveMinutesFromPrev,
      distance_from_prev_km: s.distanceFromPrevKm,
      smart_insight: r.summary.tips[s.place.id] ?? "",
      reason: reasons[i],
      ...(s.pinnedKey ? { pinned_key: s.pinnedKey } : {}),
    })),
    plan: toClientPlan(r),
  };
}
