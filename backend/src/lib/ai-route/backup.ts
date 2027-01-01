// The non-AI backup planner: places from the DB for one region, ordered and timed in code, with
// agent 3's weather rules applied first (places the weather rules out never reach the plan).
// Used when the trip agents fail, time out or find nothing, when the daily AI budget is spent,
// and always with ROUTE_PLANNER=basic. Shared by the planner (trip-agents) and generate-route.

import { planRoute, type PlannedRoute } from "@/lib/ai-route/generate";
import { fetchCandidatesWithFallback } from "@/lib/ai-route/candidates";
import { toApiRoute, type ApiRoute, type ParsedRouteRequest } from "@/lib/ai-route/http";
import type { StreamSend } from "@/lib/api/ndjson";
import { checkCandidatesWeather, fallbackRouteConditions, preferDryOnRain, toPoi, WeatherBlockedError, type WeatherCheck } from "@/lib/trip-agents/fallback-weather";
import { stopsForWindow, tripDate, wizardIntent } from "@/lib/trip-agents/wizard";
import { checkFinalPlan } from "@/lib/trip-agents/plan-check";
import { withoutColdWater } from "@/lib/trip-agents/season";
import { unmetWarnings } from "@/lib/trip-agents/unmet";
import { DEFAULT_SUNSET, type DayPlan } from "@/lib/trip-agents/planner-agent";

import { israelToday } from "@/lib/trip-agents/llm";

/** The backup's stops as the agents' day plan, for the shared final check. */
function asDayPlan(route: PlannedRoute, weather: WeatherCheck | null, dayStart: string): DayPlan {
  return {
    stops: route.stops.map((s) => ({
      place: toPoi(s.candidate), slot: "midday", visitMinutes: s.visitMinutes, arrivalTime: s.arrivalTime, departureTime: s.departureTime,
      driveMinutesFromPrev: s.driveMinutesFromPrev, distanceFromPrevKm: s.distanceFromPrevKm, waitMinutes: 0,
      conditions: weather?.forecastAvailable
        ? weather.notes.get(s.candidate.locationId) ?? []
        : [{ code: "no_forecast", severity: "warning", detail: "no forecast" }],
    })),
    dropped: [], startTime: dayStart, endTime: route.endTime, sunset: DEFAULT_SUNSET,
    totalDriveMinutes: route.totalDriveMinutes, totalDistanceKm: route.totalDistanceKm, totalHikingMinutes: 0,
    travelSource: "estimate", orderStrategy: "shortest_drive",
  };
}

export async function planBasicRoute(
  input: ParsedRouteRequest,
  region: { id: number; name: string; slug: string },
  userId: number | string,
  send?: StreamSend,
): Promise<ApiRoute> {
  // Same weather rules as agent 3, before the planner picks stops: places the weather rules out
  // on the trip day never reach the plan.
  const date = tripDate(input.date);
  let weather: WeatherCheck | null = null;
  const route = await planRoute(
    {
      regionId: region.id,
      prefs: {
        regionName: region.name,
        groupType: input.groupType,
        styles: input.styles,
        dayStart: input.dayStart,
        dayEnd: input.dayEnd,
        start: input.start,
        maxStops: input.maxStops,
      },
      seed: crypto.randomUUID(),
    },
    {
      fetchCandidates: async (q) => {
        const found = await fetchCandidatesWithFallback(q);
        const needed = stopsForWindow(input.dayStart, input.dayEnd, input.maxStops);
        const checked = await checkCandidatesWeather(withoutColdWater(found.candidates, { date, styles: input.styles }, needed), date, { today: israelToday(new Date()).date });
        if (found.candidates.length && !checked.kept.length) throw new WeatherBlockedError(date);
        weather = preferDryOnRain(checked, needed);
        return { ...found, candidates: weather.kept };
      },
    },
  );
  send?.({ type: "step", step: "fallback", phase: "done", detail: `${route.stops.length} עצירות` });

  // Structured log for monitoring AI quality (no PII beyond the numeric user id).
  console.info("[ai-route] planned", JSON.stringify({
    userId, regionId: region.id, planner: "basic", stops: route.stops.length,
    weatherRejected: (weather as WeatherCheck | null)?.rejected.length ?? 0, ...route.diagnostics,
  }));
  const apiRoute = toApiRoute(route, input, region);
  const checked = weather as WeatherCheck | null; // set inside fetchCandidates
  const check = await checkFinalPlan({ plan: asDayPlan(route, checked, input.dayStart), intent: wizardIntent(input, region.slug), review: "failed", today: israelToday(new Date()).date });
  const conditions = checked ? fallbackRouteConditions(checked, apiRoute.stops) : null;
  return { ...apiRoute, check, ...(conditions ? { conditions: { ...conditions, warnings: [...conditions.warnings, ...unmetWarnings(check)] } } : {}) };
}
