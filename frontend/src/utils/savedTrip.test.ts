import { describe, expect, it } from 'vitest';
import type { AgentPlanStop } from '../api';
import { frameTexts, frameToSave, stopsToSave } from './savedTrip';

const home = { label: 'קריית אתא', lat: 32.8, lng: 35.1 };
const stop = (id: number, over: Partial<AgentPlanStop> = {}) => ({ id, name: `s${id}`, lat: 32.5, lng: 34.9, arrival: '12:00', visitMinutes: 60, tip: null, ...over }) as AgentPlanStop;

describe('saving a planned day', () => {
  it('saves an own place with its position and the pin, and a site place by id', () => {
    const [own, place] = stopsToSave([stop(-1, { pinnedKey: 'w', name: 'יקב' }), stop(7)]);
    expect(own).toMatchObject({ poi_name: 'יקב', latitude: 32.5, longitude: 34.9, is_pinned: true, order_index: 0 });
    expect(own).not.toHaveProperty('location_id');
    expect(place).toMatchObject({ location_id: 7, order_index: 1 });
    expect(place).not.toHaveProperty('latitude');
    expect(place).not.toHaveProperty('is_pinned');
  });

  it('saves where the day starts and ends, when known', () => {
    expect(frameToSave(undefined, undefined)).toBeNull();
    expect(frameToSave({ ...home, time: '08:00' }, { ...home, time: '16:00', driveMinutes: 40, distanceKm: 30 })).toEqual({
      departure: { ...home, time: '08:00' }, arrival: { ...home, time: '16:00', drive_minutes: 40, distance_km: 30 },
    });
  });
});

describe('the first and last rows of a saved day', () => {
  it('name the place for the owner', () => {
    expect(frameTexts({ departure: { ...home, time: '08:00' }, arrival: { ...home, time: '16:00' } }))
      .toEqual({ departure: 'יציאה מקריית אתא', arrival: 'חזרה לקריית אתא', returns: true });
    expect(frameTexts({ departure: null, arrival: { label: 'טבריה', lat: 32.7, lng: 35.5, time: '16:00' } }).arrival).toBe('סיום בטבריה');
  });
  it('say nothing about the place to the others', () => {
    expect(frameTexts({ departure: { time: '08:00' }, arrival: { time: '16:00' } })).toEqual({ departure: 'יציאה לדרך', arrival: 'סוף היום', returns: false });
  });
});
