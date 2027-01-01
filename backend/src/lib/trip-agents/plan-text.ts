// A whole free-text plan, from what was understood to the day the client shows: the agents within their
// time budget, and when they can't (model down, too slow, switched off) the same steps without a model.

import type { PlanRun } from "@/lib/ai-credits/plans";
import { toClientPlan, toDebug, type ClientPlan } from "./client";
import { DayConflictError, PinConflictError } from "./day-constraints";
import type { TripIntent } from "./intent-agent";
import { runTripPipelineFromIntent, type PipelineDeps, type PipelineResult } from "./pipeline";
import { defaultPostgisSearch } from "./search-agent";
import { applyTweak, type Tweak } from "./tweaks";
import { conflictIssue, settle, toIntent, type Issue, type Understanding } from "./understanding";
import { AGENTS_BUDGET_MS, AgentsTimeoutError } from "./wizard-planner";

export type TextPlan =
  | { kind: "plan"; plan: ClientPlan & { source?: "backup" }; debug?: ReturnType<typeof toDebug> }
  /** The user has to choose what gives. */
  | { kind: "conflict"; issue: Issue }
  | { kind: "nothing" };

export interface PlanTextInput {
  understanding: Understanding;
  seen: number[];
  tweak?: Tweak;
  near?: { lat: number; lng: number } | null;
  /** null: no agents (switched off). */
  run: PlanRun | null;
  onStep: NonNullable<PipelineDeps["onStep"]>;
  onDraft: (plan: ClientPlan) => void;
  onBackup: (agentsFailed: boolean) => void;
}

/** Too little of a day to call a plan, and nothing says why. */
const empty = (r: PipelineResult) => r.plan.stops.length === 0;

export async function planFromText(input: PlanTextInput): Promise<TextPlan> {
  const { understanding: u, run } = input;
  const settled = await settle(u);
  const intent = applyTweak(toIntent(u, settled, input.seen), input.tweak, input.near);
  const query = u.said.join("\n");
  const morePlaces = (i: TripIntent) => () => defaultPostgisSearch({ regions: i.regions, categories: [], difficulty: "any", anchor: i.anchor });
  const conflict = (err: unknown): TextPlan | null => {
    if (err instanceof DayConflictError) return { kind: "conflict", issue: conflictIssue(err) };
    if (err instanceof PinConflictError) return { kind: "conflict", issue: { id: "hours", blocking: true, message: err.message, options: [] } };
    return null;
  };

  let agentsFailed = false;
  if (run) {
    try {
      const result = await run.track(() => withTimeBudget(AGENTS_BUDGET_MS, (live) => runTripPipelineFromIntent(intent, query, {
        // A late run keeps going in the background: its progress must not reach the client any more.
        onStep: (...args) => { if (live()) input.onStep(...args); },
        onDraft: (d) => { if (live()) input.onDraft(toClientPlan(d)); },
        morePlaces: morePlaces(intent),
      })));
      if (!empty(result)) return { kind: "plan", plan: toClientPlan(result), debug: toDebug(result) };
      return { kind: "nothing" };
    } catch (err) {
      const c = conflict(err);
      if (c) return c;
      agentsFailed = true;
      console.error(`[trip-agents] agents ${err instanceof AgentsTimeoutError ? "timed out" : "failed"}; planning without a model`, err);
    }
  }

  input.onBackup(agentsFailed);
  try {
    // Little time is left after a slow run: no asking the map for cafés.
    const quick = { ...intent, food: false };
    const result = await runTripPipelineFromIntent(quick, query, { useModel: false, morePlaces: morePlaces(quick) });
    if (empty(result)) return { kind: "nothing" };
    const plan = toClientPlan(result);
    return { kind: "plan", plan: { ...plan, source: "backup", ...(intent.food ? { notes: [...(plan.notes ?? []), "לא חיפשתי הפעם בית קפה או מסעדה. אפשר לבקש להוסיף."] } : {}) } };
  } catch (err) {
    const c = conflict(err);
    if (c) return c;
    throw err;
  }
}

/** Runs `fn` but gives up after `ms`; `live()` turns false once it has given up. */
async function withTimeBudget<T>(ms: number, fn: (live: () => boolean) => Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => { timedOut = true; reject(new AgentsTimeoutError()); }, ms);
  });
  try {
    return await Promise.race([fn(() => !timedOut), timeout]);
  } finally {
    clearTimeout(timer);
  }
}
