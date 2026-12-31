/**
 * The server answered that this isn't there for the user (not found, private, bad link), as
 * opposed to no answer at all (timeout, no network, 5xx, rate limit), where trying again helps.
 */
export function isMissing(err: unknown): boolean {
  const status = (err as { status?: number } | null)?.status;
  return !!status && status >= 400 && status < 500 && status !== 408 && status !== 429;
}
