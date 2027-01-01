// Asking the agent to improve a day that was edited: what is sent (only the current day, the edits
// and what is locked), and keeping the user's marks on the day that comes back.

import type { AgentPlan, AgentPlanStop, AiRoute, AiRouteRequest, RemovedPlace, ReviseRequest } from '../api';

const locationOf = (s: { id: number }) => (s.id > 0 ? s.id : null);

/** Places the user took out so far, in this round and the ones before; not those they put back. */
export function removedPlaces(plan: AgentPlan, stops: AgentPlanStop[]): RemovedPlace[] {
  const id = (p: RemovedPlace) => p.locationId ?? p.name;
  const inDay = new Set(stops.map(s => id({ locationId: locationOf(s), name: s.name })));
  const all = [...(plan.removedByUser ?? []), ...plan.stops.map(s => ({ locationId: locationOf(s), name: s.name.slice(0, 100) }))];
  return [...new Map(all.filter(p => !inDay.has(id(p))).map(p => [id(p), p])).values()].slice(-30);
}

/** Something of the user's in this day that planning it from scratch would lose. */
export const hasEdits = (plan: AgentPlan, stops: AgentPlanStop[]): boolean =>
  stops.some(s => s.edits?.length) || removedPlaces(plan, stops).length > 0;

export function buildRevision(request: AiRouteRequest, plan: AgentPlan, stops: AgentPlanStop[], instruction: string): ReviseRequest {
  return {
    // The day it was planned for: "today" may have become tomorrow.
    request: { ...request, date: plan.date || request.date },
    day: {
      title: plan.title.slice(0, 150),
      overview: plan.overview.slice(0, 800),
      stops: stops.map(s => ({
        key: s.pinnedKey ?? `s${s.id}`, locationId: locationOf(s), name: s.name.slice(0, 100), lat: s.lat, lng: s.lng,
        start: s.arrival, minutes: s.visitMinutes, pinned: !!s.pinnedKey, edits: s.edits ?? [], tip: s.tip?.slice(0, 300) ?? null,
      })),
      removed: removedPlaces(plan, stops),
      instruction: instruction.trim().slice(0, 300),
      startTime: plan.departure?.time ?? plan.startTime,
    },
  };
}

/** The updated day with the user's marks, so the next update leaves the same stops alone. */
export function keepMarks(updated: AiRoute, sent: ReviseRequest['day']): AiRoute {
  return updated.plan ? { ...updated, plan: markPlan(updated.plan, sent) } : updated;
}

export function markPlan(plan: AgentPlan, sent: Pick<ReviseRequest['day'], 'stops' | 'removed'>): AgentPlan {
  // The server numbers places that aren't the site's by their position in the request.
  const edits = new Map(sent.stops.map((s, i) => [s.locationId ?? -(i + 1), s.edits]));
  return {
    ...plan, removedByUser: sent.removed,
    stops: plan.stops.map(s => (edits.get(s.id)?.length ? { ...s, edits: edits.get(s.id) } : s)),
  };
}
