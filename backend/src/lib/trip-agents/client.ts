// What the client receives from the trip agents. Every place fact comes from the DB (via the plan);
// prose comes from agent 5. Internal notes (agent 2 match reasons, agent 6 notes) stay in `debug`,
// which only the admin endpoint sends.

import type { ConditionCode } from "./conditions-agent";
import type { PipelineAlternative, PipelineResult } from "./pipeline";
import { visitMinutes, type DayPlan, type DropReason, type Slot } from "./planner-agent";
import type { TripSummary } from "./summary-agent";
import { stopReasons } from "./reasons";
import { pinRisks, type PinRisk } from "./day-weather";
import type { PlanCheck } from "./unmet";

export interface ClientStop {
  id: number;
  name: string;
  category: string;
  region: string | null;
  lat: number;
  lng: number;
  image: string | null;
  difficulty: string | null;
  hasWater: boolean;
  hasShade: boolean;
  accessible: boolean;
  arrival: string;
  departure: string;
  visitMinutes: number;
  driveMinutesFromPrev: number;
  distanceFromPrevKm: number;
  waitMinutes: number;
  slot: Slot;
  tip: string | null;
  /** Why this stop is here, at this time. */
  reason: string;
  conditions: ConditionCode[];
  /** The user's pin (its key): place, time and length are fixed. */
  pinnedKey?: string;
  /** A place the user asked for by name (its key): "העצירה שביקשת". */
  mustKey?: string;
  /** That day's opening hours from our data ("08:00–16:00"); null when we don't have them. */
  hours?: string | null;
  /** Travellers' recent reports from this place, newest first. */
  reports?: { type: string; text: string; date: string; danger: boolean }[];
}

export interface ClientPlan {
  title: string;
  overview: string;
  why: string;
  conditionsNote: string | null;
  safetyFooter: string;
  date: string;
  startTime: string;
  endTime: string;
  sunset: string;
  forecastAvailable: boolean;
  totalDriveMinutes: number;
  totalDistanceKm: number;
  stops: ClientStop[];
  /** Places left out and why — shown to the user so nothing disappears silently. */
  dropped: { id: number; name: string; reason: DropReason }[];
  rejected: { id: number; name: string; codes: string[] }[];
  /** Places to swap in or add: approved but not picked ("spare"), left out of the day ("dropped"),
   *  or ruled out by the weather ("rejected"). */
  alternatives: ClientAlternative[];
  // Only for a day with the user's hard rules (day-constraints.ts):
  departure?: DayPlan["departure"];
  arrivalHome?: DayPlan["arrivalHome"];
  adjusted?: string;
  shortfall?: DayPlan["shortfall"];
  /** Pinned stops the day's weather makes risky. They stay; the user decides. */
  pinRisks?: PinRisk[];
  /** What the day doesn't meet or nobody checked (plan-check.ts). */
  check?: PlanCheck;
  /** "estimate": drives are worked out from the distance, not from live roads. */
  travelSource?: DayPlan["travelSource"];
  /** Short Hebrew notes about how the day came out (an agent that didn't answer, places seen before). */
  notes?: string[];
}

export interface ClientAlternative {
  id: number;
  name: string;
  category: string;
  region: string | null;
  lat: number;
  lng: number;
  image: string | null;
  difficulty: string | null;
  hasWater: boolean;
  hasShade: boolean;
  accessible: boolean;
  visitMinutes: number;
  kind: PipelineAlternative["kind"];
  /** Weather codes, or the drop reason for "dropped". */
  codes: string[];
}

export function toClientAlternatives(alts: PipelineAlternative[]): ClientAlternative[] {
  return alts.map(({ place: p, kind, codes }) => ({
    id: p.id, name: p.name, category: p.category, region: p.regionName, lat: p.lat, lng: p.lng, image: p.mainImage,
    difficulty: p.difficulty, hasWater: p.hasWater, hasShade: p.hasShade, accessible: p.accessible,
    visitMinutes: visitMinutes(p), kind, codes,
  }));
}

export function toClientStops(plan: DayPlan, summary: TripSummary, facts: PlanCheck["facts"] = undefined, date = ""): ClientStop[] {
  const reasons = stopReasons(plan, !!plan.departure, date);
  return plan.stops.map((s, i) => ({
    id: s.place.id,
    name: s.place.name,
    category: s.place.category,
    region: s.place.regionName,
    lat: s.place.lat,
    lng: s.place.lng,
    image: s.place.mainImage,
    difficulty: s.place.difficulty,
    hasWater: s.place.hasWater,
    hasShade: s.place.hasShade,
    accessible: s.place.accessible,
    arrival: s.arrivalTime,
    departure: s.departureTime,
    visitMinutes: s.visitMinutes,
    driveMinutesFromPrev: s.driveMinutesFromPrev,
    distanceFromPrevKm: s.distanceFromPrevKm,
    waitMinutes: s.waitMinutes,
    slot: s.slot,
    tip: summary.tips[s.place.id] ?? null,
    reason: reasons[i],
    conditions: s.conditions.map((c) => c.code),
    ...(s.pinnedKey ? { pinnedKey: s.pinnedKey } : {}),
    ...(s.mustKey ? { mustKey: s.mustKey } : {}),
    ...(facts?.[s.place.id] ?? {}),
  }));
}

export function toClientPlan(r: Pick<PipelineResult, "plan" | "summary" | "conditions" | "intent"> & Partial<Pick<PipelineResult, "alternatives" | "check" | "notes">>): ClientPlan {
  const { facts, ...check } = r.check ?? {};
  return {
    title: r.summary.title,
    overview: r.summary.overview,
    why: r.summary.whyThisRoute,
    conditionsNote: r.summary.conditionsNote,
    safetyFooter: r.summary.safetyFooter,
    date: r.intent.date,
    startTime: r.plan.startTime,
    endTime: r.plan.endTime,
    sunset: r.plan.sunset,
    forecastAvailable: r.conditions.forecastAvailable,
    totalDriveMinutes: r.plan.totalDriveMinutes,
    totalDistanceKm: r.plan.totalDistanceKm,
    stops: toClientStops(r.plan, r.summary, facts, r.conditions.date),
    dropped: r.plan.dropped.map((d) => ({ id: d.place.id, name: d.place.name, reason: d.reason })),
    rejected: r.conditions.rejected,
    alternatives: toClientAlternatives(r.alternatives ?? []),
    ...(r.check ? { check: check as PlanCheck } : {}),
    travelSource: r.plan.travelSource,
    ...(r.notes?.length ? { notes: r.notes } : {}),
    ...(r.plan.departure ? { departure: r.plan.departure } : {}),
    ...(r.plan.arrivalHome ? { arrivalHome: r.plan.arrivalHome } : {}),
    ...(r.plan.adjusted ? { adjusted: r.plan.adjusted } : {}),
    ...(r.plan.shortfall ? { shortfall: r.plan.shortfall } : {}),
    ...(r.plan.orderStrategy === "constrained"
      ? { pinRisks: pinRisks(r.plan.stops.flatMap((s) => (s.pinnedKey || s.mustKey ? [{ key: (s.pinnedKey ?? s.mustKey)!, name: s.place.name, notes: s.conditions }] : []))) } : {}),
  };
}

/** Admin-only extras for tuning the agents. */
export function toDebug(r: PipelineResult) {
  return {
    intent: r.intent,
    review: r.review,
    meta: r.meta,
  };
}
