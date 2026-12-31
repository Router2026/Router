// The Leaflet layer behind BaseTileLayer (./mapTiles).

import L from 'leaflet';
import { BASEMAP_URL, FULL_COVERAGE_ZOOM, tileRequestUrl } from './basemap';

const RETRY_MS = [1000, 3000];
/** A see-through picture. Not L.Util.emptyImageUrl: Leaflet takes a tile with that one for dropped, and never shows it. */
const EMPTY = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

/** Where tile x/y sits inside its ancestor `levels` up, as CSS for a background that fills the tile. */
export function ancestorTile(c: { x: number; y: number; z: number }, levels: number, size = 256) {
  const n = 2 ** levels;
  return {
    coords: { x: Math.floor(c.x / n), y: Math.floor(c.y / n), z: c.z - levels },
    backgroundSize: `${size * n}px ${size * n}px`,
    backgroundPosition: `${-(c.x % n) * size}px ${-(c.y % n) * size}px`,
  };
}

/**
 * The basemap without grey holes. A tile that fails is asked for again; one that doesn't exist
 * (close zooms over the sea and across the border), or keeps failing, shows its area enlarged
 * from a tile further out.
 */
export class BaseTiles extends L.TileLayer {
  private info = new WeakMap<HTMLElement, { coords: L.Coords; tries: number; enlarged?: boolean }>();

  getTileUrl(coords: L.Coords): string {
    return tileRequestUrl(super.getTileUrl(coords), coords.z);
  }

  createTile(coords: L.Coords, done: L.DoneCallback): HTMLElement {
    const tile = super.createTile(coords, done);
    this.info.set(tile, { coords, tries: 0 });
    return tile;
  }

  /** Leaflet calls this for every tile image that fails (bound in its createTile). */
  _tileOnError(done: L.DoneCallback, tile: HTMLImageElement, e: Error): void {
    const info = this.info.get(tile);
    if (!info || info.enlarged || !tile.isConnected) { done(e, tile); return; }
    const { coords } = info;
    const missing = coords.z > FULL_COVERAGE_ZOOM;
    if (!missing && info.tries < RETRY_MS.length) {
      setTimeout(() => { if (tile.isConnected) tile.src = this.getTileUrl(coords); }, RETRY_MS[info.tries++]);
      return;
    }
    info.enlarged = true;
    const from = ancestorTile(coords, missing ? coords.z - FULL_COVERAGE_ZOOM : 1);
    const url = tileRequestUrl(L.Util.template(BASEMAP_URL, from.coords), from.coords.z);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      tile.style.backgroundImage = `url("${url}")`;
      tile.style.backgroundSize = from.backgroundSize;
      tile.style.backgroundPosition = from.backgroundPosition;
      tile.src = EMPTY; // loads at once, so Leaflet marks the tile as ready
    };
    img.onerror = () => done(e, tile);
    img.src = url;
  }
}
