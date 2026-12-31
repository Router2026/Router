// Orchestrator: runs the six trip agents in order.
//   1 intent (LLM) → 2 search (LLM + tools) → 3 conditions (code) → 4 planner (code)
//   → 6 review (LLM + tools, may revise once via 3+4) → 5 summary (LLM)
// Agent 6 runs before 5 so the summary describes the final plan.
// Failures in the optional model steps (review, summary) degrade gracefully; failures in
// intent/search/planning surface as errors (the route handler returns 5xx / falls back).

import type Anthropic from "@anthropic-ai/sdk";
import { runConditionsAgent, type AssessedPlace, type ConditionsReport, type WeatherFetcher } from "./conditions-agent";
import type { PoiCandidate } from "./types";
import { runIntentAgent, type TripIntent } from "./intent-agent";
import { emptyUsage, israelToday, tripAgentsModel, type AgentUsage } from "./llm";
import { checkFinalPlan, type NoticeFetcher } from "./plan-check";
import { runPlannerAgent, type DayPlan, type PlannerDeps } from "./planner-agent";
import { checkPlan, runReviewAgent, type ReviewInput, type ReviewDeps, type ReviewResult } from "./review-agent";
import { runSearchAgent, type SearchAgentDeps } from "./search-agent";
import { fallbackSummary, runSummaryAgent, type TripSummary } from "./summary-agent";
import type { PlanCheck } from "./unmet";

import { conditionsDetail, intentDetail, plannerDetail, reviewDetail, searchDetail, summaryDetail, type AgentStep, type StepListener } from "./progress";

export type { AgentStep } from "./progress";

export interface PipelineResult {
  intent: TripIntent;
  plan: DayPlan;
  summary: TripSummary;
  review: Omit<ReviewResult, "plan">;
  conditions: Pick<ConditionsReport, "date" | "forecastAvailable" | "sunrise" | "sunset"> & {
    rejected: { id: number; name: string; codes: string[] }[];
  };
  /** Places that could stand in for a stop: approved but not picked, left out of the day, or ruled
   *  out by the weather. For "swap this stop" and "add it anyway" on the result. */
  alternatives: PipelineAlternative[];
  /** The last check, on the final plan: what it doesn't meet and what wasn't checked. */
  check?: PlanCheck;
  meta: {
    model: string;
    usage: AgentUsage;
    timingsMs: Partial<Record<AgentStep, number>>;
    searchUsedFallback: boolean;
  };
}

export interface PipelineAlternative {
  place: PoiCandidate;
  kind: "spare" | "dropped" | "rejected";
  /** Weather codes (spare: warnings, rejected: why), or the drop reason. */
  codes: string[];
}

/** Most alternatives sent to the client: enough to choose from, small enough to send. */
const MAX_ALTERNATIVES = 12;

export function collectAlternatives(plan: DayPlan, conditions: Pick<ConditionsReport, "approved" | "approvedSpares" | "rejected">): PipelineAlternative[] {
  const used = new Set(plan.stops.map((s) => s.place.id));
  const seen = new Set<number>();
  const out: PipelineAlternative[] = [];
  const add = (a: PipelineAlternative) => {
    if (used.has(a.place.id) || seen.has(a.place.id)) return;
    seen.add(a.place.id);
    out.push(a);
  };
  const codes = (p: AssessedPlace) => p.notes.map((n) => n.code);
  for (const d of plan.dropped) add({ place: d.place, kind: "dropped", codes: [d.reason] });
  for (const p of [...conditions.approved, ...conditions.approvedSpares]) add({ place: p.place, kind: "spare", codes: codes(p).filter((c) => c !== "no_forecast") });
  for (const p of conditions.rejected) add({ place: p.place, kind: "rejected", codes: codes(p) });
  // Spares first (they fit), then what didn't fit the day, then what the weather ruled out.
  const order = { spare: 0, dropped: 1, rejected: 2 } as const;
  return out.sort((a, b) => order[a.kind] - order[b.kind]).slice(0, MAX_ALTERNATIVES);
}

export interface PipelineDeps extends Pick<SearchAgentDeps, "postgis" | "semantic"> {
  client?: Pick<Anthropic, "messages">;
  model?: string;
  now?: Date;
  fetchWeather?: WeatherFetcher;
  planner?: PlannerDeps;
  /** Progress callback, e.g. to stream "agent 3 is checking the weather" to the UI. */
  onStep?: StepListener;
  /** Adjusts agent 1's reading before the search (e.g. a "tweak the plan" button). */
  refineIntent?: (intent: TripIntent) => TripIntent;
  /** More places to try when the day has fewer stops than the user asked for. */
  morePlaces?: () => Promise<PoiCandidate[]>;
  /** Travellers' danger / closure reports for the final check. */
  notices?: NoticeFetcher;
}

/** The review must end this long after the run started: the summary still has to fit in the 80 s budget. */
const REVIEW_DEADLINE_MS = 65_000;
const REVIEW_ATTEMPTS = 2;
const REVIEW_ATTEMPT_MS = 30_000;
/** Not worth starting a review with less time than this. */
const MIN_REVIEW_MS = 5_000;

/** Agent 6, tried twice. If it still can't finish, "skipped": the fixed checks take over and the user is told. */
export async function reviewWithRetry(input: ReviewInput, deps: ReviewDeps, deadline: number): Promise<ReviewResult> {
  for (let attempt = 1; attempt <= REVIEW_ATTEMPTS; attempt++) {
    const ms = Math.min(REVIEW_ATTEMPT_MS, deadline - Date.now());
    if (ms < MIN_REVIEW_MS) { console.error("[trip-agents] no time left for the review"); break; }
    const ac = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = await Promise.race([
        runReviewAgent(input, { ...deps, signal: ac.signal }),
        new Promise<never>((_, reject) => { timer = setTimeout(() => { reject(new Error("review timed out")); ac.abort(); }, ms); }),
      ]);
      if (result.verdict !== "skipped") return result;
      console.error(`[trip-agents] review attempt ${attempt} ended without a verdict`);
    } catch (err) {
      console.error(`[trip-agents] review attempt ${attempt} failed`, err);
    } finally {
      clearTimeout(timer);
    }
  }
  const issues = checkPlan(input.plan, input.intent);
  return { plan: input.plan, verdict: "skipped", notes: "review unavailable; fixed checks only", issuesBefore: issues, issuesAfter: issues, added: [], removed: [] };
}

/** Free-text request: agent 1 parses it, then agents 2–6. */
export async function runTripPipeline(query: string, deps: PipelineDeps = {}): Promise<PipelineResult> {
  return runPipeline(query, null, deps);
}

/**
 * Structured request (the route planner form): the intent is already known, so agent 1 is
 * skipped. `query` is a Hebrew description of the request, used by agents 6 and 5 as "what the
 * user asked".
 */
export async function runTripPipelineFromIntent(intent: TripIntent, query: string, deps: PipelineDeps = {}): Promise<PipelineResult> {
  return runPipeline(query, intent, deps);
}

/** Too few stops from the agents' shortlist: plan once more with every suitable place in the region. */
async function reachCount(plan: DayPlan, intent: TripIntent, conditions: ConditionsReport, today: string, deps: PipelineDeps): Promise<DayPlan> {
  if (!plan.shortfall || !deps.morePlaces) return plan;
  try {
    const known = new Set([...conditions.approved, ...conditions.approvedSpares, ...conditions.rejected].map((a) => a.place.id));
    const more = (await deps.morePlaces()).filter((p) => !known.has(p.id));
    const checked = await runConditionsAgent(intent, more, [], { today, fetchWeather: deps.fetchWeather });
    const inPlan = new Set(plan.stops.map((s) => s.place.id));
    const agents = [...conditions.approved, ...conditions.approvedSpares];
    const again = await runPlannerAgent({
      intent,
      places: agents.filter((a) => inPlan.has(a.place.id)),
      spares: [...checked.approved, ...agents.filter((a) => !inPlan.has(a.place.id))],
      sunset: conditions.sunset,
      pinned: conditions.pinned,
    }, deps.planner);
    return again.stops.length > plan.stops.length ? again : plan;
  } catch (err) {
    console.error("[trip-agents] looking for more places failed; keeping the shorter day", err);
    return plan;
  }
}

async function runPipeline(query: string, givenIntent: TripIntent | null, deps: PipelineDeps): Promise<PipelineResult> {
  const usage = emptyUsage();
  const timings: PipelineResult["meta"]["timingsMs"] = {};
  const model = deps.model ?? tripAgentsModel();
  const llm = { client: deps.client, model, usage };
  const today = israelToday(deps.now ?? new Date()).date;
  const reviewDeadline = Date.now() + REVIEW_DEADLINE_MS;

  async function step<T>(name: AgentStep, fn: () => Promise<T>, describe?: (r: T) => string): Promise<T> {
    deps.onStep?.(name, "start");
    const t = Date.now();
    let detail: string | undefined;
    try {
      const r = await fn();
      try { detail = describe?.(r); } catch { /* a progress line must never fail the run */ }
      return r;
    } finally {
      timings[name] = Date.now() - t;
      deps.onStep?.(name, "done", detail);
    }
  }

  const parsed = givenIntent ?? (await step("intent", () => runIntentAgent(query, { ...llm, now: deps.now }), intentDetail));
  const intent = deps.refineIntent ? deps.refineIntent(parsed) : parsed;
  const search = await step("search", () =>
    runSearchAgent(intent, { ...llm, postgis: deps.postgis, semantic: deps.semantic }), searchDetail);
  const conditions = await step("conditions", () =>
    runConditionsAgent(intent, search.candidates, search.pool, { today, fetchWeather: deps.fetchWeather }), conditionsDetail);
  const firstPlan = await step("planner", () =>
    runPlannerAgent({ intent, places: conditions.approved, spares: conditions.approvedSpares, sunset: conditions.sunset, pinned: conditions.pinned }, deps.planner), plannerDetail);

  const review = await step("review", () => reviewWithRetry(
    { query, intent, plan: firstPlan, conditions, pool: search.pool, today },
    { ...llm, postgis: deps.postgis, semantic: deps.semantic, fetchWeather: deps.fetchWeather, planner: deps.planner },
    reviewDeadline,
  ), reviewDetail);
  const plan = await reachCount(review.plan, intent, conditions, today, deps);
  const alternatives = collectAlternatives(plan, conditions);
  const reviewedIds = new Set(review.plan.stops.map((s) => s.place.id));
  // On the plan the user gets, whatever changed after the review. Runs beside the summary.
  const checking = checkFinalPlan({
    plan, intent, alternatives, today, result: review, review: review.verdict === "skipped" ? "failed" : "done",
    addedAfterReview: review.verdict === "skipped" ? [] : plan.stops.map((s) => s.place.id).filter((id) => !reviewedIds.has(id)),
  }, { notices: deps.notices });

  const summary = await step("summary", async () => {
    try {
      return await runSummaryAgent(query, intent, plan, llm);
    } catch (err) {
      console.error("[trip-agents] summary failed; using plain summary", err);
      return fallbackSummary(intent, plan);
    }
  }, summaryDetail);

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { plan: _omit, ...reviewMeta } = review;
  console.info(
    `[trip-agents] model=${model} calls=${usage.calls} tokens=${usage.inputTokens}/${usage.outputTokens} ` +
      `stops=${plan.stops.length} review=${review.verdict} timings=${JSON.stringify(timings)}`,
  );

  return {
    intent,
    plan,
    summary,
    review: reviewMeta,
    conditions: {
      date: conditions.date,
      forecastAvailable: conditions.forecastAvailable,
      sunrise: conditions.sunrise,
      sunset: conditions.sunset,
      rejected: conditions.rejected.map((r) => ({ id: r.place.id, name: r.place.name, codes: r.notes.map((n) => n.code) })),
    },
    alternatives,
    check: await checking,
    meta: { model, usage, timingsMs: timings, searchUsedFallback: search.usedFallback },
  };
}
