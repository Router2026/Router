// @vitest-environment jsdom
import { useState } from 'react';
import { act, cleanup, configure, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const suggest = vi.hoisted(() => vi.fn());
vi.mock('../api', () => ({ api: { locations: { suggest } } }));
vi.mock('./PlacePickerMap', () => ({ default: () => null }));

import type { POI, Region } from '../api';
import PlaceSearchBox from './PlaceSearchBox';
import PlacesStep from './route-builder/PlacesStep';

// Typing waits for a pause before it asks; on a busy machine that passes the default second.
configure({ asyncUtilTimeout: 4000 });

const poi = (id: string, name: string, region = 'גליל עליון') => ({ id, name, region, category: 'מפל', latitude: 33, longitude: 35 }) as POI;
const FALLS = [poi('1', 'מפל התנור'), poi('2', 'מפל הסער', 'רמת הגולן')];
const onPick = vi.fn();

function Box() {
  const [text, setText] = useState('');
  return <PlaceSearchBox value={text} onChange={setText} onPick={onPick} label="חיפוש" placeholder="" boxStyle={{}} inputStyle={{}} />;
}
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);
const box = () => screen.getByRole('combobox') as HTMLInputElement;
const type = (value: string) => fireEvent.change(box(), { target: { value } });
const key = (k: string) => fireEvent.keyDown(box(), { key: k });
const marked = () => screen.queryByRole('option', { selected: true })?.textContent ?? null;
const pause = () => act(async () => { await new Promise(r => setTimeout(r, 260)); });

beforeEach(() => { suggest.mockReset().mockResolvedValue(FALLS); onPick.mockReset(); });
afterEach(cleanup);

describe('PlaceSearchBox', () => {
  it('asks once per pause, from two letters', async () => {
    wrap(<Box />);
    type('מ');
    await pause();
    expect(suggest).not.toHaveBeenCalled();
    type('מפ'); type('מפל');
    await screen.findAllByRole('option');
    expect(suggest.mock.calls).toEqual([['מפל', undefined]]);
    type('עין'); type('עין ג'); // the text before the pause isn't asked again
    await pause();
    expect(suggest.mock.calls).toEqual([['מפל', undefined], ['עין ג', undefined]]);
  });

  it('arrows mark a name (and come back to the text), Enter picks it', async () => {
    wrap(<Box />);
    type('מפל');
    await screen.findAllByRole('option');
    expect(marked()).toBeNull();
    key('ArrowDown'); key('ArrowDown');
    expect(marked()).toContain('מפל הסער');
    expect(box().getAttribute('aria-activedescendant')).toBe(screen.getByRole('option', { selected: true }).id);
    key('ArrowDown');
    expect(marked()).toBeNull();
    key('ArrowUp'); key('Enter');
    expect(onPick).toHaveBeenCalledWith(FALLS[1]);
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('Enter on the text, Escape and leaving the box only close the list', async () => {
    wrap(<Box />);
    for (const leave of [() => key('Enter'), () => key('Escape'), () => fireEvent.blur(box())]) {
      type('מפל');
      await screen.findByRole('listbox');
      leave();
      expect(screen.queryByRole('listbox')).toBeNull();
      expect(box().value).toBe('מפל');
      type('');
    }
    expect(onPick).not.toHaveBeenCalled();
  });

  it('shows nothing when the server fails or knows no such name', async () => {
    wrap(<Box />);
    suggest.mockRejectedValueOnce(new Error('down'));
    type('מפל');
    await pause();
    suggest.mockResolvedValueOnce([]);
    type('מעיין מוצל');
    await pause();
    expect(suggest).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('listbox')).toBeNull();
  });
});

describe('the route builder', () => {
  it('a picked name joins the route, also from another region, and is never taken out', async () => {
    const onToggle = vi.fn();
    const none = () => {};
    wrap(<PlacesStep region={{ name: 'גליל עליון' } as Region} places={[FALLS[0]]} loading={false} picked={[FALLS[0]]} start={null}
      dayStart="09:00" onDayStart={none} onToggle={onToggle} onClear={none} onChangeRegion={none} onOpenPlace={none} onBuildSmart={none} onBuildDistance={none} />);
    // By label, not by role: roles over this whole page take jsdom seconds on a busy machine.
    const search = () => screen.getByLabelText('חיפוש מקום') as HTMLInputElement;
    const pick = async (row: RegExp) => {
      fireEvent.change(search(), { target: { value: 'מפל' } });
      const options = [...(await screen.findByLabelText('מקומות באתר')).children];
      fireEvent.click(options.find(o => row.test(o.textContent!))!);
    };
    await pick(/מפל התנור.*כבר במסלול/);
    expect(onToggle).not.toHaveBeenCalled();
    await pick(/מפל הסער.*רמת הגולן.*הוספה/);
    expect(onToggle).toHaveBeenCalledWith(FALLS[1]);
    expect(search().value).toBe('');
    expect(suggest).toHaveBeenCalledWith('מפל', 'גליל עליון');
  });
});
