import { describe, expect, it } from 'vitest';
import { MARKER_SIZE, PIN_HEIGHT, clusterPlaces, clusterSize, spreadOffsets, type MarkerPlace } from './mapClusters';
import { regionLabelShifts, toPixel } from './mapLabels';

const place = (id: number, latitude: number, longitude: number, main_image: string | null = 'x.jpg'): MarkerPlace => ({ id, latitude, longitude, main_image });
/** 300 places over the north, always the same ones. */
const MANY = Array.from({ length: 300 }, (_, i) => place(i, 32.6 + ((i * 7919) % 1000) / 1500, 35 + ((i * 104729) % 1000) / 1600, i % 3 ? 'x.jpg' : null));

describe('clusterPlaces', () => {
  it.each([6.5, 8, 10, 11.5, 13, 15])('at zoom %s every place is in one group, and no marker covers another', zoom => {
    const groups = clusterPlaces(MANY, zoom);
    expect(groups.flatMap(g => g.places.map(p => p.id)).sort((a, b) => Number(a) - Number(b))).toEqual(MANY.map(p => p.id));
    const boxes = groups.map(g => {
      const { x, y } = toPixel(g.lat, g.lng, zoom);
      const pin = g.places.length === 1 && !g.places[0].main_image;
      const half = (g.places.length > 1 ? clusterSize(g.places.length) : MARKER_SIZE) / 2;
      return pin ? { x1: x - half, x2: x + half, y1: y - PIN_HEIGHT, y2: y } : { x1: x - half, x2: x + half, y1: y - half, y2: y + half };
    });
    const hits = boxes.flatMap((a, i) => boxes.slice(i + 1).filter(b => a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2));
    expect(hits).toEqual([]);
  });

  it('groups two places only while they would touch', () => {
    const two = [place(1, 33, 35.5), place(2, 33.01, 35.5)]; // 1.1 km apart
    expect(clusterPlaces(two, 11)).toHaveLength(1);
    expect(clusterPlaces(two, 14)).toHaveLength(2);
  });

  it('leaves out a place without a position', () => {
    expect(clusterPlaces([place(1, NaN, 35), place(2, 33, 35)], 10)).toHaveLength(1);
  });

  it('spreads places of the same spot so that each can be tapped', () => {
    for (const n of [2, 3, 8]) {
      const at = spreadOffsets(n);
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) expect(Math.hypot(at[i].x - at[j].x, at[i].y - at[j].y)).toBeGreaterThanOrEqual(MARKER_SIZE);
    }
  });
});

describe('regionLabelShifts', () => {
  const near = [{ lat: 33, lng: 35.5, label: 'גליל עליון' }, { lat: 32.98, lng: 35.5, label: 'גליל מערבי' }];
  it('moves a name off another one, and leaves it in the middle when there is room', () => {
    expect(regionLabelShifts(near, 12)).toEqual([{ x: 0, y: 0 }, { x: 0, y: 0 }]);
    const [first, second] = regionLabelShifts(near, 7);
    expect(first).toEqual({ x: 0, y: 0 });
    expect(second).not.toBeNull();
    expect(second).not.toEqual({ x: 0, y: 0 });
  });
  it('hides a name that has no room', () => {
    expect(regionLabelShifts(Array.from({ length: 12 }, () => near[0]), 7)).toContain(null);
  });
});
