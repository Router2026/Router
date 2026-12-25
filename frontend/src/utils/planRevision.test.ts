import { describe, expect, it } from 'vitest';
import type { AgentPlan, AgentPlanStop, AiRoute, AiRouteRequest } from '../api';
import { buildRevision, hasEdits, keepMarks, removedPlaces } from './planRevision';

const stop = (id: number, over: Partial<AgentPlanStop> = {}) => ({
  id, name: `s${id}`, lat: 32.8, lng: 35.1, arrival: '10:00', visitMinutes: 60, tip: null, ...over,
}) as AgentPlanStop;
const plan = (stops: AgentPlanStop[], over: Partial<AgentPlan> = {}) => ({
  title: 'יום', overview: 'תיאור', date: '2026-12-27', startTime: '08:00', stops, ...over,
}) as AgentPlan;
const request = { region: 'כרמל', date: null, startTime: '08:00', endTime: '17:00' } as AiRouteRequest;

describe('an update for the agent', () => {
  const before = plan([stop(1), stop(-1, { pinnedKey: 'w' }), stop(3)]);
  const now = [stop(-1, { pinnedKey: 'w' }), stop(1, { edits: ['moved', 'duration'], visitMinutes: 90 })];

  it('sends the current day, what is locked, the edits and what was removed', () => {
    const { request: r, day } = buildRevision(request, before, now, ' יותר רגוע ');
    expect(r.date).toBe('2026-12-27');
    expect(day).toMatchObject({
      instruction: 'יותר רגוע', startTime: '08:00', removed: [{ locationId: 3, name: 's3' }],
      stops: [{ key: 'w', locationId: null, pinned: true, edits: [] }, { key: 's1', locationId: 1, pinned: false, edits: ['moved', 'duration'], minutes: 90 }],
    });
  });

  it('keeps the marks and removals for the next update', () => {
    const { day } = buildRevision(request, before, now, '');
    const updated = keepMarks({ plan: plan([stop(-1, { pinnedKey: 'w' }), stop(1), stop(8)]) } as AiRoute, day).plan!;
    expect(updated.stops.map(s => s.edits)).toEqual([undefined, ['moved', 'duration'], undefined]);
    expect(removedPlaces(updated, updated.stops)).toEqual([{ locationId: 3, name: 's3' }]);
    // Put back by the user: no longer removed.
    expect(removedPlaces(updated, [...updated.stops, stop(3)])).toEqual([]);
  });

  it('follows a place of the user\'s own to the number the server gives it', () => {
    const { day } = buildRevision(request, before, [stop(1), stop(-4, { edits: ['added'] })], '');
    const updated = keepMarks({ plan: plan([stop(1), stop(-2)]) } as AiRoute, day).plan!;
    expect(updated.stops[1].edits).toEqual(['added']);
  });

  it('knows when there is something of the user\'s to lose', () => {
    expect(hasEdits(before, before.stops)).toBe(false);
    expect(hasEdits(before, now)).toBe(true);
  });
});
