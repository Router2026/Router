// Turns the agents' progress stream into per-agent state for AgentWorkflow.

import { useCallback, useState } from 'react';
import type { AgentStep, AgentStepEvent } from '../api';
import { applyStep, type AgentRunState } from '../utils/agents';

export function useAgentRun(keys: AgentStep[]) {
  const [state, setState] = useState<AgentRunState>({});
  const [startedAt, setStartedAt] = useState<number | null>(null);

  const reset = useCallback(() => { setState({}); setStartedAt(Date.now()); }, []);
  const stop = useCallback(() => setStartedAt(null), []);

  const onStep = useCallback((e: AgentStepEvent) => {
    const now = Date.now();
    setState(prev => applyStep(prev, e, keys, now));
  }, [keys]);

  const visible: AgentStep[] = state.fallback ? [...keys, 'fallback'] : keys;
  return { state, onStep, reset, stop, startedAt, visible };
}
