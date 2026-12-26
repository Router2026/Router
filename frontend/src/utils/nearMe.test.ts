import { afterEach, describe, expect, it, vi } from 'vitest';
import { distanceText, findMe, lastPosition } from './nearMe';

const geo = (run: (ok: (p: unknown) => void, fail: (e: unknown) => void) => void) =>
  vi.stubGlobal('navigator', { geolocation: { getCurrentPosition: run } });
const at = (latitude: number, longitude: number) => ({ coords: { latitude, longitude, accuracy: 20 } });

describe('findMe', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('gives the position and remembers it for coming back to the map', async () => {
    geo(ok => ok(at(32.8, 35.1)));
    await expect(findMe()).resolves.toMatchObject({ lat: 32.8, lng: 35.1, accuracy: 20 });
    expect(lastPosition()).toMatchObject({ lat: 32.8, lng: 35.1 });
  });

  it('refuses a position outside Israel, and keeps the last good one', async () => {
    geo(ok => ok(at(48.85, 2.35)));
    await expect(findMe()).rejects.toThrow('מחוץ לישראל');
    expect(lastPosition()).toMatchObject({ lat: 32.8 });
  });

  it.each([[1, 'אין הרשאה'], [2, 'לא הצלחנו'], [3, 'יותר מדי זמן']])('explains error %i', async (code, text) => {
    geo((_, fail) => fail({ code }));
    await expect(findMe()).rejects.toThrow(text);
  });

  it('says so when the browser has no location', async () => {
    vi.stubGlobal('navigator', {});
    await expect(findMe()).rejects.toThrow('לא תומך');
  });
});

it.each([[4, '10 מ׳'], [352, '350 מ׳'], [1000, '1 ק״מ'], [3240, '3.2 ק״מ'], [17_600, '18 ק״מ']])('distanceText(%i)', (metres, text) => {
  expect(distanceText(metres)).toBe(text);
});
