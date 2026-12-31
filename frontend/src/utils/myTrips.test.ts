import { describe, expect, it } from 'vitest';
import type { Trip } from '../api';
import { isAiPlanned, visibleTrips } from './myTrips';

const trip = (id: string, over: Partial<Trip>): Trip => ({ id, name: `מסלול ${id}`, stops: [], created_at: `2026-0${id}-01T00:00:00Z`, ...over } as Trip);
const all = { tab: 'all', source: 'all', region: '', query: '', sort: 'date' } as const;

describe('AI mark', () => {
  it('marks only what the server recorded as AI', () => {
    expect(isAiPlanned({ planned_by: 'ai' })).toBe(true);
    expect(isAiPlanned({ planned_by: 'manual' })).toBe(false);
    expect(isAiPlanned({ planned_by: null })).toBe(false);
  });
  it('reasons and a "why" on a hand-built route do not make it AI', () => {
    const t = trip('1', { planned_by: 'manual', why: 'כי יפה', stops: [{ poi_name: 'א', reason: 'מתאים' }] as Trip['stops'] });
    expect(isAiPlanned(t)).toBe(false);
    expect(visibleTrips([t], { ...all, source: 'ai' })).toEqual([]);
  });
});

describe('visibleTrips', () => {
  const trips = [
    trip('1', { is_public: true, views_count: 9, likes_count: 1 }),
    trip('2', { is_public: false }),
    trip('3', { is_public: true, views_count: 2, likes_count: 5, region: 'גולן' }),
  ];
  const ids = (f: Partial<Parameters<typeof visibleTrips>[1]>) => visibleTrips(trips, { ...all, ...f }).map(t => t.id);
  it('splits drafts from published', () => {
    expect(ids({ tab: 'drafts' })).toEqual(['2']);
    expect(ids({ tab: 'published' })).toEqual(['3', '1']);
  });
  it('sorts by date, views and likes', () => {
    expect(ids({})).toEqual(['3', '2', '1']);
    expect(ids({ sort: 'views' })).toEqual(['1', '3', '2']);
    expect(ids({ sort: 'likes' })).toEqual(['3', '1', '2']);
  });
  it('searches the region too', () => expect(ids({ query: 'גולן' })).toEqual(['3']));
});
