// Measures every Anthropic call. getAnthropic() (trip-agents/llm.ts) hands out a client wrapped by
// meteredClient(), so an agent can't make a call that isn't counted. Calls made inside withRun() also
// add up to that run.

import { AsyncLocalStorage } from "node:async_hooks";
import Anthropic from "@anthropic-ai/sdk";
import { costUsd, maxCostUsd, type TokenUsage } from "./pricing";
import { reserveSpend, settleSpend } from "./spend";

export interface RunMeter {
  calls: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  model: string | null;
  /** The run is over (its time ran out, say): a straggler may finish its call but not start another. */
  closed: boolean;
}

export const newMeter = (): RunMeter => ({ calls: 0, inputTokens: 0, outputTokens: 0, costUsd: 0, model: null, closed: false });

const current = new AsyncLocalStorage<RunMeter>();

export const withRun = <T>(meter: RunMeter, fn: () => Promise<T>): Promise<T> => current.run(meter, fn);

interface CallParams { model: string; max_tokens: number }

/** The SDK sends a timed-out request once more (maxRetries: 1), and both may be billed. */
const MAX_ATTEMPTS = 2;

async function metered<T extends { usage?: TokenUsage }>(params: CallParams, call: () => PromiseLike<T>): Promise<T> {
  const run = current.getStore();
  if (run?.closed) throw new Error("this AI run has ended");
  const worst = maxCostUsd(params.model, JSON.stringify(params).length, params.max_tokens);
  const reserved = worst * MAX_ATTEMPTS;
  const day = await reserveSpend(reserved);
  let cost = worst; // an answer that never came may still be billed
  try {
    const res = await call();
    if (res.usage) {
      cost = costUsd(params.model, res.usage);
      if (run) {
        run.inputTokens += res.usage.input_tokens + (res.usage.cache_creation_input_tokens ?? 0) + (res.usage.cache_read_input_tokens ?? 0);
        run.outputTokens += res.usage.output_tokens;
      }
    }
    return res;
  } catch (err) {
    // The API answered with an error: nothing was generated.
    if (err instanceof Anthropic.APIError && typeof err.status === "number") cost = 0;
    throw err;
  } finally {
    if (run) {
      run.calls++;
      run.costUsd += cost;
      run.model = params.model;
    }
    await settleSpend(day, reserved, cost);
  }
}

/** The same client, with messages.create and messages.parse counted against the daily cap. */
export function meteredClient(client: Anthropic): Anthropic {
  const messages = new Proxy(client.messages, {
    get(target, prop) {
      const value = Reflect.get(target, prop, target) as unknown;
      if (typeof value !== "function") return value;
      if (prop === "create" || prop === "parse") {
        return (params: CallParams, options?: unknown) =>
          metered(params, () => (value as (...a: unknown[]) => PromiseLike<{ usage?: TokenUsage }>).call(target, params, options));
      }
      if (prop === "stream") return () => { throw new Error("messages.stream is not metered; use create or parse"); };
      return value.bind(target);
    },
  });
  return new Proxy(client, { get: (target, prop) => (prop === "messages" ? messages : Reflect.get(target, prop, target)) });
}
