// @vitest-environment jsdom
import L from 'leaflet';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BaseTiles, ancestorTile } from './baseTiles';
import { BASEMAP_URL } from './basemap';

let farther: { src: string; onload: () => void; onerror: () => void }[];
const coords = (x: number, y: number, z: number) => Object.assign(L.point(x, y), { z }) as L.Coords;

beforeEach(() => {
  vi.useFakeTimers();
  farther = [];
  vi.stubGlobal('Image', class { src = ''; onload = () => {}; onerror = () => {}; constructor() { farther.push(this); } });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); document.body.innerHTML = ''; });

function tileAt(c: L.Coords) {
  const layer = new BaseTiles(BASEMAP_URL, { crossOrigin: 'anonymous' });
  (layer as unknown as { _tileZoom: number })._tileZoom = c.z;
  const done = vi.fn();
  const tile = document.body.appendChild(layer.createTile(c, done)) as HTMLImageElement;
  const fail = () => tile.dispatchEvent(new Event('error'));
  return { tile, done, fail };
}

describe('BaseTiles', () => {
  it('asks for a 404 instead of the grey picture only where tiles can be missing', () => {
    expect(tileAt(coords(4888, 3322, 13)).tile.src).toMatch(/\/tile\/13\/3322\/4888$/);
    expect(tileAt(coords(39110, 26577, 16)).tile.src).toMatch(/\/tile\/16\/26577\/39110\?blankTile=false$/);
  });

  it('a tile that does not exist shows its part of the closest zoom that has one', () => {
    const { tile, done, fail } = tileAt(coords(39111, 26577, 17));
    fail();
    expect(farther[0].src).toMatch(/\/tile\/15\/6644\/9777$/);
    farther[0].onload();
    expect(tile.style.backgroundImage).toContain('/tile/15/6644/9777');
    expect(tile.style.backgroundSize).toBe('1024px 1024px');
    expect(tile.style.backgroundPosition).toBe('-768px -256px');
    tile.dispatchEvent(new Event('load'));
    vi.runAllTimers();
    expect(done).toHaveBeenCalledWith(null, tile);
  });

  it('a tile that failed is asked for again twice, then replaced, and only then given up', () => {
    const { tile, done, fail } = tileAt(coords(4889, 3322, 13));
    const set = vi.spyOn(tile, 'src', 'set');
    fail(); vi.advanceTimersByTime(1000);
    fail(); vi.advanceTimersByTime(3000);
    expect(set).toHaveBeenCalledTimes(2);
    expect(farther).toHaveLength(0);
    fail();
    expect(farther[0].src).toMatch(/\/tile\/12\/1661\/2444$/);
    expect(done).not.toHaveBeenCalled();
    farther[0].onerror();
    expect(done).toHaveBeenCalledTimes(1);
  });

  it('leaves a tile alone once the map has dropped it', () => {
    const { tile, done, fail } = tileAt(coords(4889, 3322, 13));
    tile.remove();
    fail(); vi.runAllTimers();
    expect(done).toHaveBeenCalledTimes(1);
    expect(farther).toHaveLength(0);
  });
});

it('ancestorTile', () => {
  expect(ancestorTile({ x: 5, y: 6, z: 3 }, 1)).toEqual({ coords: { x: 2, y: 3, z: 2 }, backgroundSize: '512px 512px', backgroundPosition: '-256px 0px' });
});
