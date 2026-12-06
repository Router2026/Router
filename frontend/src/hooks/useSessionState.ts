// useState kept in sessionStorage (this tab only), so a result survives leaving the page and coming
// back: open a place from the plan, press back, and the plan is still there.
// null clears the key. A value that can't be stored (quota, private mode) just isn't kept.

import { useCallback, useState } from 'react';
import { useNavigationType } from 'react-router-dom';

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

/**
 * Forgets what's kept under `scope` (e.g. "tripPlanner."), or everything (on sign-out: the next
 * account in this tab must not see it).
 */
export function clearSession(scope = ''): void {
  try {
    for (const k of Object.keys(sessionStorage)) if (k.startsWith(PREFIX + scope)) sessionStorage.removeItem(k);
  } catch {
    // nothing kept
  }
}

/**
 * Call first in a page, before its useSessionState hooks. What the page kept comes back only when the
 * user returns with back / forward (from a place's page, say). Arriving any other way (the menu, a
 * link) starts fresh: the last plan is not for a new visit.
 */
export function useKeptOnlyOnBack(scope: string): void {
  const navigationType = useNavigationType();
  useState(() => {
    if (navigationType !== 'POP') clearSession(scope);
    return null;
  });
}
