import { describe, expect, it } from 'vitest';
import type { AgentPlan, AgentPlanStop, Understanding } from '../api';
import { packingList, planToTrip, shareText, whatsappUrl } from './dayShare';
import { computeLiveState, emptyProgress, lateAdvice, markDone, type LiveStop } from './liveTrip';
import { buildChat, dayLimit, withRemoved } from './planChat';
import { markPlan } from './planRevision';

const stop = (id: number, name: string, over: Partial<AgentPlanStop> = {}): AgentPlanStop => ({
  id, name, category: 'מעיין', region: 'גליל', lat: 33, lng: 35.5, image: null, difficulty: null, hasWater: true, hasShade: false, accessible: false, arrival: '10:00', departure: '11:00',
  visitMinutes: 60, driveMinutesFromPrev: 10, distanceFromPrevKm: 5, waitMinutes: 0, slot: 'morning', tip: null, conditions: [], ...over,
});
const plan = {
  title: 'יום מים', overview: '', why: '', conditionsNote: null, safetyFooter: '', date: '2026-12-27', startTime: '08:00', endTime: '17:10', sunset: '16:40', forecastAvailable: true,
  totalDriveMinutes: 30, totalDistanceKm: 15, dropped: [], rejected: [], departure: { lat: 32.8, lng: 35.1, label: 'רחוב הבית 5', time: '08:00' },
  arrivalHome: { lat: 32.8, lng: 35.1, label: 'רחוב הבית 5', time: '17:10', driveMinutes: 20, distanceKm: 15 },
  stops: [stop(1, 'עין אחת'), stop(-3001, 'עין ג׳ונס', { mustKey: 'm-1' }), stop(-1, 'יקב', { pinnedKey: 'w' })],
} as AgentPlan;
const u = {
  id: 'x', said: [], known: [{ said: 'ג׳ונס', found: { name: 'עין ג׳ונס', locationId: null } }], rejected: [],
  reading: { places: [{ name: 'ג׳ונס', role: 'must', minutes: null, time: null }], start_time: null, return_time: null, day_hours: null, min_stops: null, group: null, small_kids: false, stroller: false, dog: false },
} as Understanding;

describe('sharing a day', () => {
  const trip = planToTrip(plan, { stops: plan.stops, distanceKm: 15, endTime: '17:10', home: plan.arrivalHome });
  it('has the stops, the hours and a navigation link, but never where the user lives', () => {
    const text = shareText(trip);
    expect(text).toContain('1. 10:00 עין אחת (שעה)');
    expect(text).toContain('08:00');
    expect(text).toContain('google.com/maps/dir');
    expect(text).not.toContain('רחוב הבית');
    expect(text).not.toContain('32.8');
    expect(decodeURIComponent(whatsappUrl(text).split('text=')[1])).toBe(text);
  });
  it('a stop from the map is saved with its own position', () => {
    expect(trip.stops[1]).toMatchObject({ latitude: 33, longitude: 35.5 });
    expect(trip.stops[1].location_id).toBeUndefined();
    expect(trip.total_duration_hours).toBe(9.2);
  });
  it('says nothing about a stop that was taken out', () => {
    const t = planToTrip({ ...plan, overview: 'יום עם מים. בסוף מגיעים ליקב.' }, { stops: plan.stops.slice(0, 2), distanceKm: 1, endTime: '12:00' });
    expect(t.description).toBe('יום עם מים.');
  });
  it('packs for this day only', () => {
    expect(packingList({ categories: ['מעיין'], hasWater: true, weather: 'גשם', kids: true })).toEqual(expect.arrayContaining(['בגד ים, מגבת ונעלי מים', 'מעיל גשם ובגדים להחלפה', 'נשנושים ובגדים להחלפה לילדים']));
    expect(packingList({ categories: ['אתר היסטורי'], hasWater: false, weather: '' })).toHaveLength(2);
  });
  it('no swimsuit in winter, even for a spring', () => {
    const pack = (date: string) => packingList({ categories: ['מעיין'], hasWater: true, weather: '', date }).join();
    expect(pack('2027-01-02')).not.toMatch(/בגד ים|נעלי מים/);
    expect(pack('2027-01-02')).toContain('שכבה חמה');
    expect(pack('2027-07-02')).toContain('בגד ים');
  });
});

describe('the conversation about a plan', () => {
  it('sends the day with what is locked, and its marks come back', () => {
    const edited = [{ ...plan.stops[0], edits: ['duration' as const] }, plan.stops[1], plan.stops[2]];
    const { day } = buildChat(u, plan, edited, ' תוסיף קפה ', '17:10');
    expect(day.stops.map(s => [s.pinned, s.must])).toEqual([[false, false], [false, true], [true, false]]);
    expect([day.instruction, day.startTime, day.endTime]).toEqual(['תוסיף קפה', '08:00', '17:10']);
    expect(markPlan(plan, day).stops[0].edits).toEqual(['duration']);
  });
  it('a place taken out by hand is refused, even one that was asked for by name', () => {
    const next = withRemoved(u, [{ locationId: null, name: 'עין ג׳ונס' }]);
    expect(next.reading.places[0].role).toBe('avoid');
    expect(next.rejected).toEqual([{ id: null, name: 'עין ג׳ונס' }]);
  });
  it('the day ends when they said, else at dark', () => {
    expect(dayLimit(u, plan)).toBe('16:40');
    expect(dayLimit({ ...u, reading: { ...u.reading, return_time: '18:00' } }, plan)).toBe('18:00');
    expect(dayLimit({ ...u, reading: { ...u.reading, day_hours: 5 } }, plan)).toBe('13:00');
  });
});

describe('running late on the trip day', () => {
  const s = (key: string, arrival: number, duration: number, pinned?: boolean): LiveStop => ({ key, name: key, lat: null, lng: null, arrival, duration, pinned });
  const stops = [s('a', 540, 60), s('b', 630, 90), s('c', 750, 45), s('w', 840, 60, true)];
  const at = (now: number) => computeLiveState(stops, markDone(emptyProgress('d'), 'a'), now);
  it('is quiet on time, and when nobody is on the trip', () => { expect(lateAdvice(at(635), 960)).toBeNull(); expect(lateAdvice(at(1300), 960)).toBeNull(); });
  it('offers the shortest stop that gives the time back, never a pinned one', () => {
    expect(lateAdvice(at(670), 960)).toEqual({ planned: 960, projected: 1000, skip: stops[2], shorten: 20 });
    expect(lateAdvice(computeLiveState(stops, { ...emptyProgress('d'), done: ['a', 'b', 'c'] }, 900), null)).toMatchObject({ skip: null, shorten: null });
  });
});
