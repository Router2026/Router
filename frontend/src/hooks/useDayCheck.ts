// While the planner form is filled in: the day's forecast for the area, pinned stops it makes risky,
// and pinned stops that can't work together. Waits for a pause in the changes; only the last counts.

import { useEffect, useState } from 'react';
import { api, type AiRouteRequest, type DayCheck } from '../api';
import { isAbortError } from '../utils/aiRoutePlanner';

const PAUSE_MS = 500;

export interface DayCheckState {
  /** The answers changed and the new check isn't back yet. */
  checking: boolean;
  /** The last check failed: nothing is known, and nothing is made up. */
  failed: boolean;
  /** Forecast for the current area and day only (never the previous choice's). */
  weather: DayCheck['weather'] | null;
  notice: string | null;
  conflicts: DayCheck['conflicts'];
  risks: DayCheck['pin_risks'];
}

export function useDayCheck(body: AiRouteRequest | null): DayCheckState {
  const key = body ? JSON.stringify(body) : '';
  const scope = body ? `${body.region}|${body.date ?? ''}` : '';
  const [last, setLast] = useState<{ key: string; scope: string; data: DayCheck | null }>({ key: '', scope: '', data: null });

  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      api.ai.dayCheck(JSON.parse(key) as AiRouteRequest, controller.signal)
        .then(data => { if (!controller.signal.aborted) setLast({ key, scope, data }); })
        .catch(err => { if (!controller.signal.aborted && !isAbortError(err)) setLast({ key, scope, data: null }); });
    }, PAUSE_MS);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [key, scope]);

  const checking = key !== '' && last.key !== key;
  const current = key !== '' && last.scope === scope ? last.data : null;
  return {
    checking,
    failed: key !== '' && !checking && !last.data,
    weather: current?.weather ?? null,
    notice: checking ? null : current?.notice ?? null,
    // Kept while checking again, so a problem doesn't blink away on every change.
    conflicts: (key && last.data?.conflicts) || [],
    risks: current?.pin_risks ?? [],
  };
}
