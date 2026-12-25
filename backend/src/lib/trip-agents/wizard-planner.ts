// Route planner switch for POST /api/ai/generate-route (kept out of route.ts: a Next.js route
// file may only export handlers and route config).

import type { ApiRoute, ParsedRouteRequest } from "@/lib/ai-route/http";
import type { StepListener } from "./progress";
import type { PoiCandidate } from "./types";

/**
 * "basic" skips the agents and uses the non-AI backup planner (an off switch for when Anthropic is
 * down). "groq" is the old name for the same switch and still works. Anything else: the agents.
 */
export function routePlanner(): "agents" | "basic" {
  const v = process.env.ROUTE_PLANNER?.trim().toLowerCase();
  return v === "basic" || v === "groq" ? "basic" : "agents";
}

/**
 * Time the agents get inside the route's 90 s limit (they usually take 25-38 s; 80 s leaves ~10 s for the backup). After a timeout the
 * route uses the non-AI backup planner (~1-3 s), so the request still ends in time.
 * A late agents run keeps going in the background; its result is discarded.
 */
export const AGENTS_BUDGET_MS = 80_000;

export class AgentsTimeoutError extends Error {
  constructor() { super(`trip agents took longer than ${AGENTS_BUDGET_MS} ms`); this.name = "AgentsTimeoutError"; }
}

/** Every place that suits the request in the region, nearest to the pinned stop / start point first. */
export async function regionPlaces(input: ParsedRouteRequest, region: { id: number; name: string }, anyStyle = false): Promise<PoiCandidate[]> {
  const [{ fetchCandidatesWithFallback }, { resolveCategories, LOCATION_CATEGORIES }, { fromAiRouteCandidate }] = await Promise.all([
    import("@/lib/ai-route/candidates"), import("@/lib/ai-route/categories"), import("@/lib/trip-agents/search-agent"),
  ]);
  const pin = input.constraints?.pinned[0]?.place;
  const { candidates } = await fetchCandidatesWithFallback({
    regionId: region.id, categories: anyStyle ? [...LOCATION_CATEGORIES] : resolveCategories(input.styles), start: pin ? { lat: pin.lat, lng: pin.lng } : input.start,
  });
  return candidates.map((c) => fromAiRouteCandidate(c, region.name, false));
}

/** The trip agents for the form. Returns null when they found nothing usable (→ backup planner). */
export async function planWithAgents(
  input: ParsedRouteRequest,
  region: { id: number; name: string; slug: string },
  budgetMs: number = AGENTS_BUDGET_MS,
  onStep?: StepListener,
): Promise<ApiRoute | null> {
  const [{ runTripPipelineFromIntent }, { wizardIntent, wizardRequestText, agentsToApiRoute, assertConstraints }, { applyTweak }] = await Promise.all([
    import("@/lib/trip-agents/pipeline"),
    import("@/lib/trip-agents/wizard"),
    import("@/lib/trip-agents/tweaks"),
  ]);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => { timedOut = true; reject(new AgentsTimeoutError()); }, budgetMs);
  });
  // A late run keeps going in the background: its progress must not reach the client any more.
  const listener: StepListener | undefined = onStep && ((step, phase, detail) => { if (!timedOut) onStep(step, phase, detail); });
  try {
    const result = await Promise.race([
      runTripPipelineFromIntent(
        applyTweak(wizardIntent(input, region.slug), input.tweak, input.near),
        wizardRequestText(input, region.name),
        { onStep: listener, morePlaces: input.constraints ? () => regionPlaces(input, region) : undefined },
      ),
      timeout,
    ]);
    if (result.plan.stops.length < 2) return null;
    assertConstraints(result.plan, input, input.tweak === "shorter");
    return agentsToApiRoute(result, input, region);
  } finally {
    clearTimeout(timer);
  }
}

