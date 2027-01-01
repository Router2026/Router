// A planner page and its AI plan in the background. The plan's id is in the address (?job=), so a refresh,
// "back" or a link leads to the same plan; a plan still running is picked up even without it.
// ?edit= opens an old request to change it.

import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { api, ApiError, toast, type PlanJob, type PlanJobDetail, type PlanJobKind, type PlanJobRequest } from '../api';
import { runState } from '../utils/agents';
import type { AgentStep } from '../api';
import { markOpened } from '../utils/planJobs';
import { planJobKeys, usePlanJob, usePlanJobs, useRefreshPlanJobs } from './usePlanJobs';
import { useSessionState } from './useSessionState';

interface Options {
  kind: PlanJobKind;
  keys: AgentStep[];
  enabled: boolean;
  /** The plan ended: show what came out. Called once per plan (and not again after a refresh). */
  onEnd: (job: PlanJobDetail) => void;
  /** An old request to put back in the page for editing. */
  onEdit: (job: PlanJobDetail) => void;
}

export function usePlannerJob({ kind, keys, enabled, onEnd, onEdit }: Options) {
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const refresh = useRefreshPlanJobs();
  const { data: jobs } = usePlanJobs(enabled);
  const [starting, setStarting] = useState(false);
  const [canceling, setCanceling] = useState(false);
  /** The last plan this page showed. What the user did to it since must not be overwritten. */
  const [shown, setShown] = useSessionState<string | null>(kind === 'text' ? 'agentPlanner.job' : 'tripPlanner.job', null);

  const editId = params.get('edit');
  const active = jobs?.find((j) => j.status === 'running' && j.kind === kind)?.id ?? null;
  const jobId = params.get('job');
  const { data: job, error: loadError } = usePlanJob(enabled ? jobId : null);
  const { data: old, error: editError } = usePlanJob(enabled && editId !== jobId ? editId : null);

  // A plan that runs is taken into the address, so its end is seen even after the list stops calling it running.
  const adopt = !jobId && !editId && !starting ? active : null;
  useEffect(() => {
    if (adopt) setParams({ job: adopt }, { replace: true });
  }, [adopt, setParams]);

  // A plan the user is done with (saved, or started over) must not come back while the address changes.
  const left = useRef<string | null>(null);
  useEffect(() => { if (!jobId) left.current = null; }, [jobId]);

  const handlers = useRef({ onEnd, onEdit });
  useEffect(() => { handlers.current = { onEnd, onEdit }; });

  useEffect(() => {
    if (!job || job.status === 'running' || job.status === 'canceled' || job.id === shown || job.id === left.current) return;
    setShown(job.id);
    markOpened(job.id);
    handlers.current.onEnd(job);
    // Seen here, so the bell has nothing new to say about it.
    void api.planJobs.patch(job.id, { seen: true }).catch(() => undefined).then(refresh);
  }, [job, shown, setShown, refresh]);

  useEffect(() => {
    if (!old) return;
    setShown(null);
    handlers.current.onEdit(old);
    setParams({}, { replace: true });
  }, [old, setShown, setParams]);

  const missing = loadError instanceof ApiError && loadError.status === 404;
  const noEdit = editError instanceof ApiError && editError.status === 404;
  useEffect(() => {
    if (!missing && !noEdit) return;
    toast.error('התכנון הזה לא נמצא. אולי הוא נמחק.');
    setParams({}, { replace: true });
  }, [missing, noEdit, setParams]);

  /** Sends the request; from here the server works, with or without this page. Throws like any request. */
  async function start(body: Omit<PlanJobRequest, 'kind'>): Promise<void> {
    setStarting(true);
    try {
      const id = await api.planJobs.create({ kind, ...body });
      setParams({ job: id }, { replace: true });
    } finally {
      setStarting(false);
      void qc.invalidateQueries({ queryKey: planJobKeys.list() });
    }
  }

  async function cancel(): Promise<void> {
    if (!job || canceling) return;
    setCanceling(true);
    try {
      // false: it ended a moment before; then the plan is shown instead.
      if (await api.planJobs.cancel(job.id)) {
        qc.setQueryData<PlanJob[]>(planJobKeys.list(), (list) => list?.map((j) => (j.id === job.id ? { ...j, status: 'canceled' } : j)));
        setParams({}, { replace: true });
        toast.info('התכנון בוטל, ולא חויבת.');
      }
    } catch {
      toast.error('הביטול לא הצליח. אפשר לנסות שוב.');
    } finally {
      setCanceling(false);
      void qc.invalidateQueries({ queryKey: planJobKeys.one(job.id) });
      void refresh();
    }
  }

  /** The plan left the page (saved, or a new start). */
  function leave(): void {
    left.current = jobId;
    setShown(null);
    setParams({}, { replace: true });
  }

  const state = job?.status === 'running' ? runState(keys, job.steps) : {};
  return {
    job, shown, state, canceling, start, cancel, leave,
    visible: state.fallback ? [...keys, 'fallback' as const] : keys,
    startedAt: job?.status === 'running' ? job.startedAt : null,
    /** On its way: being sent, being read after coming back, or running. */
    running: starting || job?.status === 'running' || (!!jobId && !job && !missing),
    /** It can't be read right now (no signal); it goes on, and so does the asking. */
    offline: !!jobId && !!loadError && !missing,
  };
}

/** Another plan is running, maybe from the other planner page. */
export const isPlanRunning = (e: unknown): e is ApiError => e instanceof ApiError && e.code === 'PLAN_RUNNING';
