// Places permanent stop labels on the route map so close stops don't print on top of each other.

export type LabelDirection = 'bottom' | 'top' | 'left' | 'right';

interface Box { x1: number; y1: number; x2: number; y2: number }

/** Web Mercator pixel position at a zoom level. */
export function toPixel(lat: number, lng: number, zoom: number): { x: number; y: number } {
  const world = 256 * 2 ** zoom;
  const s = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);
  return {
    x: ((lng + 180) / 360) * world,
    y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * world,
  };
}

const MARKER_HALF = 24;
const LABEL_HEIGHT = 20;
const GAP = 4;

/** Rough label width for an 11px bold label. */
export function labelWidth(text: string): number {
  return Math.min(220, 16 + text.length * 6.5);
}

function boxFor(p: { x: number; y: number }, dir: LabelDirection, w: number): Box {
  switch (dir) {
    case 'bottom': return { x1: p.x - w / 2, x2: p.x + w / 2, y1: p.y + MARKER_HALF - 6, y2: p.y + MARKER_HALF - 6 + LABEL_HEIGHT };
    case 'top': return { x1: p.x - w / 2, x2: p.x + w / 2, y1: p.y - MARKER_HALF + 6 - LABEL_HEIGHT, y2: p.y - MARKER_HALF + 6 };
    case 'right': return { x1: p.x + MARKER_HALF, x2: p.x + MARKER_HALF + w, y1: p.y - LABEL_HEIGHT / 2, y2: p.y + LABEL_HEIGHT / 2 };
    case 'left': return { x1: p.x - MARKER_HALF - w, x2: p.x - MARKER_HALF, y1: p.y - LABEL_HEIGHT / 2, y2: p.y + LABEL_HEIGHT / 2 };
  }
}

const overlaps = (a: Box, b: Box) => a.x1 < b.x2 + GAP && b.x1 < a.x2 + GAP && a.y1 < b.y2 + GAP && b.y1 < a.y2 + GAP;

const DIRECTIONS: LabelDirection[] = ['bottom', 'top', 'left', 'right'];

/**
 * A direction per stop (in route order) whose label box doesn't cover an earlier label or any
 * marker; null when every side is taken — that stop's label then shows on hover/tap only.
 */
export function labelDirections(stops: { lat: number; lng: number; label: string }[], zoom: number): (LabelDirection | null)[] {
  const pixels = stops.map(s => toPixel(s.lat, s.lng, zoom));
  const markers: Box[] = pixels.map(p => ({ x1: p.x - MARKER_HALF, x2: p.x + MARKER_HALF, y1: p.y - MARKER_HALF, y2: p.y + MARKER_HALF }));
  const placed: Box[] = [];
  return stops.map((s, i) => {
    const w = labelWidth(s.label);
    for (const dir of DIRECTIONS) {
      const box = boxFor(pixels[i], dir, w);
      const hitsMarker = markers.some((m, j) => j !== i && overlaps(box, m));
      if (!hitsMarker && !placed.some(b => overlaps(box, b))) {
        placed.push(box);
        return dir;
      }
    }
    return null;
  });
}

/** Small moves of a region's name from the middle of the region, closest first. */
const SHIFTS = [[0, 0], [0, -14], [0, 14], [-24, 0], [24, 0], [0, -24], [0, 24], [-24, -16], [24, -16], [-24, 16], [24, 16], [-40, 0], [40, 0]]
  .map(([x, y]) => ({ x, y }));

/**
 * Where to write each region's name (13px bold, centred) so that no two names touch: the pixel
 * move from its middle, or null when there is no room at this zoom. Regions with the least room to
 * move, the small ones, should come first.
 */
export function regionLabelShifts(labels: { lat: number; lng: number; label: string }[], zoom: number): ({ x: number; y: number } | null)[] {
  const placed: Box[] = [];
  return labels.map(l => {
    const p = toPixel(l.lat, l.lng, zoom);
    const half = l.label.length * 3.7 + 2;
    for (const s of SHIFTS) {
      const box = { x1: p.x + s.x - half, x2: p.x + s.x + half, y1: p.y + s.y - 9, y2: p.y + s.y + 9 };
      if (!placed.some(b => box.x1 < b.x2 + 2 && b.x1 < box.x2 + 2 && box.y1 < b.y2 && b.y1 < box.y2)) {
        placed.push(box);
        return s;
      }
    }
    return null;
  });
}
