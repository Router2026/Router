import { describe, it, expect } from 'vitest';
import type { AgentAlternative, AgentPlanStop } from '../api';
import {
  addStop, alternativesFor, arrivalAfter, centroid, dayProblems, dayTotals, editStop, includeStop, lateStops, moveStop, removeStop, reschedule, swapStop,
} from './planEdit';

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
  const pinnedDay = [stop(1, 33.0, { arrival: '09:00', departure: '10:00' }), stop(-1, 33.1, { arrival: '12:00', departure: '13:00', pinnedKey: 'p1', driveMinutesFromPrev: 15 }), stop(3, 33.2, { driveMinutesFromPrev: 15 })];
  const departure = { lat: 32.9, lng: 35.5, label: 'בית', time: '08:00' };

  it('keeps the pinned time when another stop is swapped', () => {
    const s = swapStop(pinnedDay, 1, alt(9, 33.05), '09:00', departure);
    expect(s.map(x => x.arrival)).toEqual(['08:25', '12:00', '13:15']);
    expect(s[1].waitMinutes).toBeGreaterThan(0);
    expect(lateStops(s, departure)).toEqual([]);
  });

  it('reports a pinned stop that would be reached late', () => {
    const long = { ...alt(9, 33.05), visitMinutes: 300 };
    expect(lateStops(swapStop(pinnedDay, 1, long, '09:00', departure), departure).map(x => x.id)).toEqual([-1]);
  });

  it('adds a place where the pinned stop stays on time, even with more driving', () => {
    const long = { ...alt(9, 33.05), visitMinutes: 200 };
    const s = includeStop(pinnedDay, long, '09:00', departure);
    expect(s.map(x => x.id).indexOf(9)).toBeGreaterThan(1);
    expect(lateStops(s, departure)).toEqual([]);
  });

  it('estimates the drive after the last stop again', () => {
    const home = arrivalAfter(reschedule(pinnedDay, '09:00', departure), { ...departure, driveMinutes: 1, distanceKm: 1 });
    expect(home).toMatchObject({ label: 'בית', driveMinutes: 50, time: '15:05' });
    expect(arrivalAfter(pinnedDay, undefined)).toBeUndefined();
  });
});

describe('editing by hand', () => {
  const departure = { lat: 32.9, lng: 35.5, label: 'בית', time: '08:00' };
  // Road times that differ from the estimate (15), to see which ones are kept.
  const real = [
    stop(1, 33.0, { arrival: '08:22', departure: '09:22', driveMinutesFromPrev: 22 }),
    stop(2, 33.1, { arrival: '09:40', departure: '10:40', driveMinutesFromPrev: 18 }),
    stop(-1, 33.2, { arrival: '12:00', departure: '13:00', driveMinutesFromPrev: 19, pinnedKey: 'p1' }),
    stop(4, 33.3, { arrival: '13:17', departure: '14:17', driveMinutesFromPrev: 17 }),
  ];
  const times = (s: AgentPlanStop[]) => s.map(x => x.arrival);
  const values = (s: AgentPlanStop, over = {}) => ({ place: { locationId: s.id > 0 ? s.id : null, name: s.name, lat: s.lat, lng: s.lng }, start: null, minutes: s.visitMinutes, ...over });

  it('a new length moves only what comes after it, with the real drives', () => {
    const s = editStop(real, 2, values(real[1], { minutes: 90 }), '08:00', departure);
    expect(times(s)).toEqual(['08:22', '09:40', '12:00', '13:17']);
    expect(s[1]).toMatchObject({ departure: '11:10', edits: ['duration'] });
    expect(s[0].edits).toBeUndefined();
  });

  it('a set time holds, sits where it belongs in the day, and can be let go', () => {
    const s = editStop(real, 1, values(real[0], { start: '15:00' }), '08:00', departure);
    expect(s.map(x => x.id)).toEqual([2, -1, 4, 1]);
    expect(s[3]).toMatchObject({ arrival: '15:00', edits: ['time'] });
    expect(moveStop(s, 0, 1, '08:00', departure).find(x => x.id === 1)?.arrival).toBe('15:00');
    const free = editStop(s, 1, values(s[3]), '08:00', departure);
    expect(free[3].edits).toEqual([]);
    expect(free[3].arrival).not.toBe('15:00');
  });

  it('the user may change their own pinned stop, and it stays pinned', () => {
    const s = editStop(real, -1, values(real[2], { start: '12:30', minutes: 45 }), '08:00', departure);
    expect(s[2]).toMatchObject({ pinnedKey: 'p1', arrival: '12:30', departure: '13:15' });
    const other = editStop(real, -1, { place: { locationId: 50, name: 'אחר', lat: 33.21, lng: 35.5 }, start: '12:00', minutes: 60 }, '08:00', departure);
    expect(other[2]).toMatchObject({ id: 50, pinnedKey: 'p1', arrival: '12:00' });
  });

  it('moving marks only the moved stop and drops reasons about the old drive', () => {
    const s = moveStop(real, 3, 0, '08:00', departure);
    expect(s.map(x => x.id)).toEqual([4, 1, 2, -1]);
    expect(s.map(x => x.edits)).toEqual([['moved'], undefined, undefined, undefined]);
    expect(s.map(x => x.reason)).toEqual(['', '', 'סיבה', 'סיבה']);
    expect(s[2].driveMinutesFromPrev).toBe(18);
  });

  it('removing the first stop starts from the departure point again', () => {
    const s = removeStop(real, 1, '08:00', departure);
    expect(s[0]).toMatchObject({ id: 2, arrival: '08:35', driveMinutesFromPrev: 35 });
  });

  it('adds a place of the user\'s own, at a time or wherever it fits', () => {
    const place = { locationId: null, name: 'קפה', lat: 33.25, lng: 35.5 };
    const at = addStop(real, { place, start: '13:10', minutes: 20 }, '08:00', departure);
    expect(at.map(x => x.id)).toEqual([1, 2, -1, -2, 4]);
    expect(at[3]).toMatchObject({ arrival: '13:10', edits: ['added', 'time'] });
    const free = addStop(real, { place, start: null, minutes: 20 }, '08:00', departure);
    expect(free.find(x => x.id === -2)?.edits).toEqual(['added']);
    expect(lateStops(free, departure)).toEqual([]);
  });

  it('a viewpoint planned for sunset still waits for it, unless moved', () => {
    const day = [real[0], stop(7, 33.05, { arrival: '16:20', departure: '17:00', slot: 'sunset', visitMinutes: 40 })];
    expect(editStop(day, 1, values(day[0], { minutes: 30 }), '08:00', departure)[1].arrival).toBe('16:20');
    expect(moveStop(day, 1, 0, '08:00', departure)[0].arrival).toBe('08:25');
  });

  it('says what is impossible, and what only goes against the request', () => {
    const day = { departure, dayEnd: '14:00', minStops: 5 };
    const late = editStop(real, 2, values(real[1], { minutes: 200 }), '08:00', departure);
    expect(dayProblems(late, day).blocking).toEqual([expect.stringContaining('"s-1" עד 12:00')]);
    const ok = dayProblems(real, day);
    expect(ok.blocking).toEqual([]);
    expect(ok.notes).toEqual([expect.stringContaining('14:17'), expect.stringContaining('לפחות 5')]);
    const night = editStop(real, 4, values(real[3], { minutes: 480 }), '08:00', departure);
    expect(dayProblems(editStop(night, -1, values(real[2], { start: '12:00', minutes: 300 }), '08:00', departure), day).blocking).toEqual([expect.stringContaining('חצות')]);
  });
});
