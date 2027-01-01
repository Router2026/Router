// The user's AI plans: the list (history, the bar at the top) and one plan while it runs.

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { api, type PlanJob, type PlanJobDetail } from '../api';
import { userKeys } from './useUserProfile';

export const planJobKeys = { list: () => ['planJobs', 'list'] as const, one: (id: string) => ['planJobs', 'one', id] as const };

const PROGRESS_MS = 2_000;
const LIST_MS = 5_000;

export function usePlanJobs(enabled = true) {
  return useQuery<PlanJob[]>({
    queryKey: planJobKeys.list(), queryFn: () => api.planJobs.list(), enabled, staleTime: 30_000, refetchOnWindowFocus: true, retry: false,
    refetchInterval: (q) => (q.state.data?.some((j) => j.status === 'running') ? LIST_MS : false),
  });
}

/** Asks again every couple of seconds while it runs, and the moment the user comes back to the tab. */
export function usePlanJob(id: string | null) {
  return useQuery<PlanJobDetail>({
    queryKey: planJobKeys.one(id ?? ''), queryFn: () => api.planJobs.get(id!), enabled: !!id, staleTime: 0, refetchOnWindowFocus: 'always',
    // A failed read (no signal for a moment) doesn't end the watching.
    refetchInterval: (q) => (!q.state.data || q.state.data.status === 'running' ? PROGRESS_MS : false),
  });
}

/** After a change: the list, the bell and what is left of the quota. */
export function useRefreshPlanJobs() {
  const qc = useQueryClient();
  return useCallback(() => Promise.all([planJobKeys.list(), userKeys.unread(), userKeys.notifications(), userKeys.credits()]
    .map((queryKey) => qc.invalidateQueries({ queryKey }))), [qc]);
}
