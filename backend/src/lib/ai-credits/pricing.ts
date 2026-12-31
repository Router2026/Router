// What a model call costs, in USD. Estimates for measuring and for the daily cap; the bill is the
// provider's. Prices per million tokens, checked 2026-12 (platform.claude.com/docs/en/pricing).

interface Price { input: number; output: number }

const PRICES: Record<string, Price> = {
  "claude-haiku-5-5": { input: 0.1, output: 0.5 },
  "claude-haiku-4-5": { input: 1, output: 5 },
  "claude-sonnet-5-6": { input: 2, output: 10 },
  "claude-sonnet-5-5": { input: 2, output: 10 },
  "claude-sonnet-5": { input: 2, output: 10 },
  "claude-sonnet-4-6": { input: 3, output: 15 },
  "claude-opus-5-6": { input: 4, output: 20 },
  "claude-opus-5-5": { input: 4, output: 20 },
  "claude-opus-5": { input: 5, output: 25 },
};
/** An unlisted model is counted at the dearest price, so a changed env var can't slip under the cap. */
const UNKNOWN: Price = { input: 10, output: 50 };

/** Haiku 5.5 costs more when the prompt is longer than this. */
const LONG_PROMPT_TOKENS = 100_000;
const LONG_PROMPT: Record<string, Price> = { "claude-haiku-5-5": { input: 0.5, output: 2.5 } };

const CACHE_WRITE = 1.25;
const CACHE_READ = 0.1;

export interface TokenUsage {
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
}

function priceOf(model: string, promptTokens: number): Price {
  return (promptTokens > LONG_PROMPT_TOKENS ? LONG_PROMPT[model] : undefined) ?? PRICES[model] ?? UNKNOWN;
}

export function costUsd(model: string, u: TokenUsage): number {
  const written = u.cache_creation_input_tokens ?? 0;
  const read = u.cache_read_input_tokens ?? 0;
  const p = priceOf(model, u.input_tokens + written + read);
  return ((u.input_tokens + written * CACHE_WRITE + read * CACHE_READ) * p.input + u.output_tokens * p.output) / 1_000_000;
}

/** The most a request can cost: every character of it as a token, and all of max_tokens used. */
export function maxCostUsd(model: string, requestChars: number, maxTokens: number): number {
  const p = priceOf(model, requestChars);
  return (requestChars * CACHE_WRITE * p.input + maxTokens * p.output) / 1_000_000;
}
