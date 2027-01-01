// One agent's time limit, with one automatic retry. An agent that still can't finish is given up on, and
// the caller goes on without it.

export class AttemptTimeoutError extends Error {
  constructor(what: string, ms: number) { super(`${what} took longer than ${ms} ms`); this.name = "AttemptTimeoutError"; }
}

/** Not worth starting with less time than this. */
const MIN_ATTEMPT_MS = 1_500;

/**
 * Runs `fn`, and once more when it fails or takes longer than `ms`. `deadline` (epoch ms) cuts both
 * tries: the whole request has to end in time. `fn` gets a signal that fires when its time is up.
 */
export async function attempt<T>(what: string, ms: number, fn: (signal: AbortSignal) => Promise<T>, opts: { tries?: number; deadline?: number } = {}): Promise<T> {
  const tries = opts.tries ?? 2;
  let last: unknown = new AttemptTimeoutError(what, 0);
  for (let n = 1; n <= tries; n++) {
    const limit = Math.min(ms, (opts.deadline ?? Infinity) - Date.now());
    if (limit < Math.min(MIN_ATTEMPT_MS, ms)) break;
    const ac = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        fn(ac.signal),
        new Promise<never>((_, reject) => { timer = setTimeout(() => { reject(new AttemptTimeoutError(what, limit)); ac.abort(); }, limit); }),
      ]);
    } catch (err) {
      last = err;
      console.error(`[trip-agents] ${what}: try ${n} of ${tries} failed`, err);
    } finally {
      clearTimeout(timer);
    }
  }
  throw last;
}
