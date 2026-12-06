// useState kept in sessionStorage (this tab only), so a result survives leaving the page and coming
// back: open a place from the plan, press back, and the plan is still there.
// null clears the key. A value that can't be stored (quota, private mode) just isn't kept.

import { useCallback, useState } from 'react';

const PREFIX = 'router:';

export function readSession<T>(key: string): T | null {
  try {
    const raw = sessionStorage.getItem(PREFIX + key);
    return raw === null ? null : (JSON.parse(raw) as T);
  } catch {
    return null;
  }
}

export function writeSession(key: string, value: unknown): void {
  try {
    if (value === null || value === undefined) sessionStorage.removeItem(PREFIX + key);
    else sessionStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    // not kept: the page still works, it just won't come back after leaving it
  }
}

export function useSessionState<T>(key: string, initial: T): [T, (next: T | ((prev: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => readSession<T>(key) ?? initial);
  const set = useCallback((next: T | ((prev: T) => T)) => {
    setValue((prev) => {
      const v = typeof next === 'function' ? (next as (p: T) => T)(prev) : next;
      writeSession(key, v === initial ? null : v);
      return v;
    });
  }, [key, initial]);
  return [value, set];
}

/** Forgets everything kept here (on sign-out: the next account in this tab must not see it). */
export function clearSession(): void {
  try {
    for (const k of Object.keys(sessionStorage)) if (k.startsWith(PREFIX)) sessionStorage.removeItem(k);
  } catch {
    // nothing kept
  }
}
