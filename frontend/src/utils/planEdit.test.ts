import { describe, it, expect } from 'vitest';
import type { AgentAlternative, AgentPlanStop } from '../api';
import { alternativesFor, arrivalAfter, centroid, dayTotals, includeStop, latePin, reschedule, swapStop } from './planEdit';

const stop = (id: number, lat: number, extra: Partial<AgentPlanStop> = {}): AgentPlanStop => ({
  id, name: `s${id}`, category: 'מעיין', region: 'גליל', lat, lng: 35.5, image: null, difficulty: 'קל',
  hasWater: true, hasShade: false, accessible: false, arrival: '09:00', departure: '10:00', visitMinutes: 60,
  driveMinutesFromPrev: 0, distanceFromPrevKm: 0, waitMinutes: 0, slot: 'morning', tip: 'טיפ', reason: 'סיבה', conditions: [], ...extra,
});
const alt = (id: number, lat: number, kind: AgentAlternative['kind'] = 'spare', codes: string[] = []): AgentAlternative => ({
  id, name: `a${id}`, category: 'תצפית', region: 'גליל', lat, lng: 35.5, image: null, difficulty: null,
  hasWater: false, hasShade: true, accessible: true, visitMinutes: 45, kind, codes,
});

// 0.1° latitude ≈ 11.1 km → 11.1 × 1.3 road / 50 km/h ≈ 17 min → 15 (rounded to 5)
const day = [stop(1, 33.0, { driveMinutesFromPrev: 30 }), stop(2, 33.1), stop(3, 33.2)];

describe('reschedule', () => {
  it('starts when the day started and estimates the drives between stops', () => {
    const s = reschedule(day, '09:00');
    expect(s.map(x => [x.arrival, x.departure])).toEqual([['09:00', '10:00'], ['10:15', '11:15'], ['11:30', '12:30']]);
    expect(s[0].driveMinutesFromPrev).toBe(30); // the drive from home stays as the agents had it
    expect(s[1].driveMinutesFromPrev).toBe(15);
  });
});

describe('swapStop', () => {
  it('puts the alternative in the same place, without the old reason or tip', () => {
    const s = swapStop(day, 2, alt(9, 33.1), '09:00');
    expect(s.map(x => x.id)).toEqual([1, 9, 3]);
    expect(s[1]).toMatchObject({ name: 'a9', visitMinutes: 45, tip: null, reason: '', arrival: '10:15', departure: '11:00' });
    expect(s[2].arrival).toBe('11:15');
  });
});

describe('includeStop', () => {
  it('adds the place where it adds the least driving', () => {
    expect(includeStop(day, alt(9, 33.15), '09:00').map(x => x.id)).toEqual([1, 2, 9, 3]);
    expect(includeStop(day, alt(9, 33.4), '09:00').map(x => x.id)).toEqual([1, 2, 3, 9]);
    expect(includeStop(day, alt(9, 32.8), '09:00').map(x => x.id)).toEqual([9, 1, 2, 3]);
  });

  it('a place the weather ruled out keeps its warning', () => {
    const s = includeStop(day, alt(9, 33.4, 'rejected', ['flash_flood_risk']), '09:00');
    expect(s.at(-1)?.conditions).toEqual(['flash_flood_risk']);
  });
});

describe('alternativesFor', () => {
  it('nearest first, never one already in the day or one the weather ruled out', () => {
    const alts = [alt(1, 33.0), alt(8, 33.5), alt(9, 33.12), alt(10, 33.11, 'rejected'), alt(11, 33.3, 'dropped')];
    expect(alternativesFor(day[1], day, alts).map(a => a.id)).toEqual([9, 11, 8]);
  });
});

describe('helpers', () => {
  it('centroid and totals', () => {
    expect(centroid(day)).toEqual({ lat: 33.1, lng: 35.5 });
    expect(centroid([])).toBeNull();
    const t = dayTotals(reschedule(day, '09:00'));
    expect(t.driveMinutes).toBe(60);
    expect(t.km).toBeGreaterThan(28);
  });
});

describe('pinned stops and the way home', () => {
  const pinnedDay = [stop(1, 33.0, { arrival: '09:00', departure: '10:00' }), stop(-1, 33.1, { arrival: '12:00', departure: '13:00', pinnedKey: 'p1' }), stop(3, 33.2)];
  const departure = { lat: 32.9, lng: 35.5, label: 'בית', time: '08:00' };

  it('keeps the pinned time when another stop is swapped', () => {
    const s = swapStop(pinnedDay, 1, alt(9, 33.05), '09:00', departure);
    expect(s.map(x => x.arrival)).toEqual(['08:25', '12:00', '13:15']);
    expect(s[1].waitMinutes).toBeGreaterThan(0);
    expect(latePin(s)).toBeNull();
  });

  it('reports a pinned stop that would be reached late', () => {
    const long = { ...alt(9, 33.05), visitMinutes: 300 };
    expect(latePin(swapStop(pinnedDay, 1, long, '09:00', departure))?.id).toBe(-1);
  });

  it('adds a place where the pinned stop stays on time, even with more driving', () => {
    const long = { ...alt(9, 33.05), visitMinutes: 150 };
    const s = includeStop(pinnedDay, long, '09:00', departure);
    expect(s.map(x => x.id).indexOf(9)).toBeGreaterThan(1);
    expect(latePin(s)).toBeNull();
  });

  it('estimates the drive after the last stop again', () => {
    const home = arrivalAfter(reschedule(pinnedDay, '09:00', departure), { ...departure, driveMinutes: 1, distanceKm: 1 });
    expect(home).toMatchObject({ label: 'בית', driveMinutes: 50, time: '15:05' });
    expect(arrivalAfter(pinnedDay, undefined)).toBeUndefined();
  });
});
