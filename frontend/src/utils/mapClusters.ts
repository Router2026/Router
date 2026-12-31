// Grouping map markers by what they look like on screen: two markers are joined only when they
// would cover each other at this zoom, so nothing is hidden and nothing is grouped for no reason.

import { toPixel } from './mapLabels';

export interface MarkerPlace { id: string | number; latitude: number; longitude: number; main_image?: string | null }
export interface MarkerGroup<T> { places: T[]; lat: number; lng: number }

export const MARKER_SIZE = 52;
/** A place without a photo is a pin: taller, standing on its point. */
export const PIN_HEIGHT = MARKER_SIZE * 1.23;
/** From here on places at the same spot are spread around it: zooming in more won't part them. */
export const SPREAD_ZOOM = 17;
const GAP = 4;

export const clusterSize = (count: number) => (count > 50 ? 60 : count > 10 ? 52 : 44);

interface Item<T> { places: T[]; x: number; y: number }
interface Box { x1: number; x2: number; y1: number; y2: number }

function boxOf<T extends MarkerPlace>(g: Item<T>): Box {
  if (g.places.length === 1 && !g.places[0].main_image) {
    return { x1: g.x - MARKER_SIZE / 2, x2: g.x + MARKER_SIZE / 2, y1: g.y - PIN_HEIGHT, y2: g.y };
  }
  const half = (g.places.length === 1 ? MARKER_SIZE : clusterSize(g.places.length)) / 2;
  return { x1: g.x - half, x2: g.x + half, y1: g.y - half, y2: g.y + half };
}

const covers = (a: Box, b: Box) => a.x1 < b.x2 + GAP && b.x1 < a.x2 + GAP && a.y1 < b.y2 + GAP && b.y1 < a.y2 + GAP;

export function clusterPlaces<T extends MarkerPlace>(places: T[], zoom: number): MarkerGroup<T>[] {
  const settled: Item<T>[] = [];
  const waiting: Item<T>[] = places
    .filter(p => Number.isFinite(p.latitude) && Number.isFinite(p.longitude))
    .map(p => ({ places: [p], ...toPixel(p.latitude, p.longitude, zoom) }));
  // A joined group moves to the middle of its places, so it is checked again against the rest.
  for (let item = waiting.shift(); item; item = waiting.shift()) {
    const box = boxOf(item);
    const i = settled.findIndex(s => covers(box, boxOf(s)));
    if (i < 0) { settled.push(item); continue; }
    const [other] = settled.splice(i, 1);
    const a = item.places.length, b = other.places.length;
    waiting.unshift({ places: [...other.places, ...item.places], x: (item.x * a + other.x * b) / (a + b), y: (item.y * a + other.y * b) / (a + b) });
  }
  return settled.map(({ places: group }) => ({
    places: group,
    lat: group.reduce((s, p) => s + p.latitude, 0) / group.length,
    lng: group.reduce((s, p) => s + p.longitude, 0) / group.length,
  }));
}

/** Pixel offsets that put `count` markers next to each other around one point. */
export function spreadOffsets(count: number): { x: number; y: number }[] {
  const radius = Math.max(36, (count * (MARKER_SIZE + GAP * 2)) / (2 * Math.PI));
  return Array.from({ length: count }, (_, i) => {
    const angle = (2 * Math.PI * i) / count;
    return { x: Math.round(radius * Math.cos(angle)), y: Math.round(radius * Math.sin(angle)) };
  });
}
