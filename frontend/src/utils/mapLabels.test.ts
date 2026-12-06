import { describe, it, expect } from 'vitest';
import { labelDirections } from './mapLabels';

describe('labelDirections', () => {
  it('keeps every label below its stop when stops are far apart', () => {
    const stops = [
      { lat: 32.0, lng: 35.0, label: 'עין גדי' },
      { lat: 32.5, lng: 35.5, label: 'מצדה' },
    ];
    expect(labelDirections(stops, 10)).toEqual(['bottom', 'bottom']);
  });

  it('moves the label of a stop right next to another one', () => {
    const stops = [
      { lat: 31.4600, lng: 35.3900, label: 'מעיין עין גדי' },
      { lat: 31.4601, lng: 35.3920, label: 'מצפה עין גדי' }, // ~190 m east
    ];
    const dirs = labelDirections(stops, 12);
    // Both labels can't share a side when the markers almost touch.
    expect(dirs[0]).not.toBeNull();
    expect(dirs[1]).not.toBe(dirs[0]);
  });

  it('hides a label (hover only) when every side is taken', () => {
    const stops = Array.from({ length: 6 }, (_, i) => ({ lat: 31.46 + i * 0.00001, lng: 35.39, label: 'מקום ארוך מאוד מאוד' }));
    expect(labelDirections(stops, 11)).toContain(null);
  });
});
