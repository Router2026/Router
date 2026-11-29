/**
 * Runs a plan change: marks `key` busy, calls `fn`, reloads the plan, and toasts errors.
 * `done` runs after success (before the reload), `success` is a toast message.
 */
export type Act = (key: string, fn: () => Promise<unknown>, opts?: { done?: () => void; success?: string }) => Promise<boolean>;
