// The conversation about a plan on screen: what is sent (the day as it is, what the user said and
// changed), and keeping "no" a no: a place taken out by hand is refused for the rest of the conversation.

import type { AgentPlan, AgentPlanStop, PlanChatRequest, RemovedPlace, Understanding } from '../api';
import { removedPlaces } from './planRevision';
import { fromMinutes, toMinutes } from './routeSchedule';

export function buildChat(u: Understanding, plan: AgentPlan, stops: AgentPlanStop[], instruction: string, endTime: string): PlanChatRequest {
  return {
    understanding: u, date: plan.date,
    day: {
      title: plan.title.slice(0, 150), overview: plan.overview.slice(0, 800),
      stops: stops.map(s => ({
        key: (s.pinnedKey ?? s.mustKey ?? `s${s.id}`), locationId: s.id > 0 ? s.id : null, name: s.name.slice(0, 100), lat: s.lat, lng: s.lng,
        start: s.arrival, minutes: s.visitMinutes, pinned: !!s.pinnedKey, must: !!s.mustKey, edits: s.edits ?? [], tip: s.tip?.slice(0, 300) ?? null, category: s.category.slice(0, 40),
      })),
      removed: removedPlaces(plan, stops), instruction: instruction.trim().slice(0, 300),
      startTime: plan.departure?.time ?? plan.startTime, endTime,
    },
  };
}

/** For planning the day again: what was taken out by hand is refused, also if it was once asked for by name. */
export function withRemoved(u: Understanding, removed: RemovedPlace[]): Understanding {
  if (!removed.length) return u;
  const isGone = (p: { name: string; locationId: number | null }) => removed.some(r => (r.locationId !== null && r.locationId === p.locationId) || r.name === p.name);
  const gone = new Set(u.known.filter(k => k.found && isGone(k.found)).map(k => k.said));
  const rejected = [...u.rejected, ...removed.map(r => ({ id: r.locationId, name: r.name }))];
  return {
    ...u, rejected: [...new Map(rejected.map(r => [r.id ?? r.name, r])).values()].slice(-60),
    reading: { ...u.reading, places: u.reading.places.map(p => (p.role === 'must' && (gone.has(p.name) || isGone({ name: p.name, locationId: null })) ? { ...p, role: 'avoid' as const } : p)) },
  };
}

/** The hour the user asked to be done by; with none, dark. */
export function dayLimit(u: Understanding, plan: AgentPlan): string {
  const { return_time, day_hours } = u.reading;
  if (return_time) return return_time;
  if (day_hours) return fromMinutes(toMinutes(plan.departure?.time ?? plan.startTime) + Math.round(day_hours * 60));
  return plan.sunset || '20:00';
}
