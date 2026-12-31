// Tabs, filters and order of the My Trips page.

import type { Trip } from '../api';

export type TripTab = 'all' | 'drafts' | 'published';
export type TripSource = 'all' | 'ai' | 'manual';
export type TripSort = 'date' | 'views' | 'likes';

/** Only a route the server recorded as coming from the AI planner. A route it knows nothing about isn't marked at all. */
export const isAiPlanned = (t: Pick<Trip, 'planned_by'>): boolean => t.planned_by === 'ai';

export function visibleTrips(trips: Trip[], f: { tab: TripTab; source: TripSource; region: string; query: string; sort: TripSort }): Trip[] {
  const q = f.query.trim();
  const list = trips.filter(t =>
    (f.tab === 'all' || (f.tab === 'published') === !!t.is_public)
    && (f.source === 'all' || t.planned_by === f.source)
    && (!f.region || t.region === f.region)
    && (!q || t.name.includes(q) || (t.region ?? '').includes(q) || (t.stops ?? []).some(s => s.poi_name?.includes(q))));
  const time = (t: Trip) => new Date(t.created_at ?? 0).getTime() || 0;
  const by: Record<TripSort, (t: Trip) => number> = { date: time, views: t => t.views_count ?? 0, likes: t => t.likes_count ?? 0 };
  return list.sort((a, b) => by[f.sort](b) - by[f.sort](a) || time(b) - time(a));
}
