// The route planner's backup (the trip agents are the main planner, see lib/trip-agents/wizard-planner.ts):
//   candidates (DB) -> pick nearby, varied places -> order -> schedule.
// No model is involved. The route contains ONLY places from the `locations` table; the caller can
// filter the candidates first (generate-route filters them by the weather on the trip day).

import { resolveCategories } from "./categories";
import { fetchCandidatesWithFallback, type CandidateQuery } from "./candidates";
import { selectFallbackStops } from "./fallback";
import { computeTargetStops, type RoutePreferences } from "./plan-input";
import { buildSchedule, orderStops } from "./sequence";
import type { Candidate, ScheduledStop } from "./types";

export class NoCandidatesError extends Error {
  constructor() {
    super("No locations found for this region");
    this.name = "NoCandidatesError";
  }
}

/** "ai" / "ai_partial" come from the trip agents; this planner always returns "fallback". */
export type RouteSource = "ai" | "ai_partial" | "fallback";

export interface PlanRouteInput {
  regionId: number;
  prefs: RoutePreferences;
  seed?: string;
}

export interface PlanRouteDeps {
  fetchCandidates?: (q: CandidateQuery) => Promise<{ candidates: Candidate[]; usedFallback: boolean }>;
}

export interface PlanDiagnostics {
  candidateCount: number;
  usedCategoryFallback: boolean;
  targetStops: number;
  droppedForTime: number;
}

export interface PlannedRoute {
  title: string;
  source: RouteSource;
  stops: ScheduledStop[];
  totalDriveMinutes: number;
  totalDistanceKm: number;
  endTime: string;
  diagnostics: PlanDiagnostics;
}

export async function planRoute(input: PlanRouteInput, deps: PlanRouteDeps = {}): Promise<PlannedRoute> {
  const { prefs } = input;
  const fetchCandidates = deps.fetchCandidates ?? fetchCandidatesWithFallback;

  const { candidates, usedFallback } = await fetchCandidates({
    regionId: input.regionId,
    categories: resolveCategories(prefs.styles),
    start: prefs.start ?? null,
    seed: input.seed,
  });
  if (candidates.length === 0) throw new NoCandidatesError();

  const target = computeTargetStops(prefs, candidates);
  const origin = prefs.start ?? null;
  const selected = selectFallbackStops(candidates, target, new Set(), origin);
  const ordered = orderStops(selected, { origin, roundTrip: !!origin });
  const schedule = buildSchedule(ordered, {
    dayStart: prefs.dayStart,
    dayEnd: prefs.dayEnd,
    origin,
    returnToOrigin: !!origin,
  });

  return {
    title: `יום טבע ב${prefs.regionName}`,
    source: "fallback",
    stops: schedule.stops,
    totalDriveMinutes: schedule.totalDriveMinutes,
    totalDistanceKm: schedule.totalDistanceKm,
    endTime: schedule.endTime,
    diagnostics: {
      candidateCount: candidates.length,
      usedCategoryFallback: usedFallback,
      targetStops: target,
      droppedForTime: schedule.dropped.length,
    },
  };
}
