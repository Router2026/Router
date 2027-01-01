// The backup for a day with the user's hard rules, when the agents can't run: the same weather rules
// (agent 3) and the same scheduler (agent 4) over the region's places, with plain text instead of
// agent 5's prose. So a pinned stop is as fixed here as in the full planner.

import type { ApiRoute, ParsedRouteRequest } from "@/lib/ai-route/http";
import { NoCandidatesError } from "@/lib/ai-route/generate";
import { runConditionsAgent, type WeatherFetcher } from "./conditions-agent";
import { WeatherBlockedError } from "./fallback-weather";
import { israelToday } from "./llm";
import { collectAlternatives } from "./pipeline";
import { checkFinalPlan, type NoticeFetcher } from "./plan-check";
import { runPlannerAgent, type PlannerDeps } from "./planner-agent";
import { withoutColdWater } from "./season";
import { fallbackSummary } from "./summary-agent";
import { applyTweak } from "./tweaks";
import type { PoiCandidate } from "./types";
import { agentsToApiRoute, assertConstraints, wizardIntent } from "./wizard";
import { regionPlaces } from "./wizard-planner";

export async function planConstrainedBackup(
  input: ParsedRouteRequest,
  region: { id: number; name: string; slug: string },
  deps: { places?: () => Promise<PoiCandidate[]>; fetchWeather?: WeatherFetcher; planner?: PlannerDeps; now?: Date; notices?: NoticeFetcher } = {},
): Promise<ApiRoute> {
  const now = deps.now ?? new Date();
  const intent = applyTweak(wizardIntent(input, region.slug, now), input.tweak, input.near);
  const places = withoutColdWater(await (deps.places ?? (() => regionPlaces(input, region)))(), intent, intent.max_stops);
  const pins = input.constraints?.pinned.length ?? 0;
  if (!places.length && !pins) throw new NoCandidatesError();

  const conditions = await runConditionsAgent(intent, places, [], { today: israelToday(now).date, fetchWeather: deps.fetchWeather });
  if (!conditions.approved.length && !pins) throw new WeatherBlockedError(intent.date);
  const planned = await runPlannerAgent({ intent, places: conditions.approved, sunset: conditions.sunset, pinned: conditions.pinned }, deps.planner);
  // The whole region was on the list, so "didn't fit" says nothing: those are alternatives, not losses.
  const plan = { ...planned, dropped: [] };
  assertConstraints(plan, input, input.tweak === "shorter");

  const alternatives = collectAlternatives(plan, conditions);
  const check = await checkFinalPlan({ plan, intent, alternatives, review: "failed", today: israelToday(now).date }, { notices: deps.notices });
  const route = agentsToApiRoute({
    intent, plan,
    summary: { ...fallbackSummary(intent, plan), title: `יום טיול ב${region.name}` },
    review: { verdict: "skipped", notes: "", issuesBefore: [], issuesAfter: [], added: [], removed: [] },
    conditions: { ...conditions, rejected: conditions.rejected.slice(0, 5).map((r) => ({ id: r.place.id, name: r.place.name, codes: r.notes.map((n) => n.code) })) },
    alternatives, check,
    meta: { model: "none", usage: { calls: 0, inputTokens: 0, outputTokens: 0 }, timingsMs: {}, searchUsedFallback: true },
  }, input, region);
  return { ...route, source: "fallback" };
}
