import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { DayCheck } from '../../api';
import type { Pin } from '../../utils/tripWizard';
import PinnedStops from './PinnedStops';

const { list } = vi.hoisted(() => ({ list: vi.fn() }));
vi.mock('../../api', () => ({ api: { locations: { list } } }));

const winery: Pin = { key: 'w', locationId: null, name: 'יקב', lat: 33.1, lng: 35.7, start: '12:00', minutes: 60 };
const seen: Pin[][] = [];
const onEditing = vi.fn();

function Page({ initial = [], conflicts = [], risks = [] }: { initial?: Pin[]; conflicts?: DayCheck['conflicts']; risks?: DayCheck['pin_risks'] }) {
  const [pins, setPins] = useState(initial);
  return <PinnedStops pins={pins} onChange={p => { seen.push(p); setPins(p); }} conflicts={conflicts} risks={risks} center={{ lat: 33, lng: 35.7 }} defaultStart="12:00" onEditing={onEditing} />;
}

describe('PinnedStops', () => {
  beforeEach(() => { seen.length = 0; onEditing.mockClear(); list.mockReset(); });

  it('adds one of the site\'s places at a time and length', async () => {
    list.mockResolvedValue([{ id: '7', name: 'גמלא', category: 'שמורת טבע', region: 'גולן', latitude: 32.9, longitude: 35.74 }]);
    render(<Page />);
    fireEvent.click(screen.getByRole('button', { name: /הוסף עצירה משלי/ }));
    expect(onEditing).toHaveBeenLastCalledWith(true);
    fireEvent.change(screen.getByLabelText('חיפוש מקום לעצירה'), { target: { value: 'גמלא' } });
    // The search waits for a pause in typing; a busy machine needs more than the default second.
    fireEvent.click(await screen.findByText('גמלא', {}, { timeout: 8000 }));
    fireEvent.change(screen.getByLabelText('כמה דקות?'), { target: { value: '5' } });
    expect(screen.getByRole('button', { name: 'שמירת העצירה' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('כמה דקות?'), { target: { value: '75' } });
    fireEvent.change(screen.getByLabelText('שעת התחלה של העצירה: שעה'), { target: { value: '13' } });
    fireEvent.click(screen.getByRole('button', { name: 'שמירת העצירה' }));
    expect(seen.at(-1)).toMatchObject([{ locationId: 7, name: 'גמלא', start: '13:00', minutes: 75 }]);
    await waitFor(() => expect(onEditing).toHaveBeenLastCalledWith(false));
  }, 20_000);

  it('edits and deletes', () => {
    render(<Page initial={[winery]} />);
    fireEvent.click(screen.getByRole('button', { name: 'עריכת יקב' }));
    fireEvent.click(screen.getByRole('button', { name: '90' }));
    fireEvent.click(screen.getByRole('button', { name: 'שמירת העצירה' }));
    expect(seen.at(-1)).toEqual([{ ...winery, minutes: 90 }]);
    fireEvent.click(screen.getByRole('button', { name: 'מחיקת יקב' }));
    expect(seen.at(-1)).toEqual([]);
  });

  it('shows what clashes and asks about a risky stop without changing it', () => {
    render(<Page initial={[winery]} conflicts={[{ code: 'outside_day', keys: ['w'], message: 'לא נכנס בשעות' }]}
      risks={[{ key: 'w', name: 'יקב', codes: ['storm'], message: 'סופה צפויה' }]} />);
    expect(screen.getByRole('alert')).toHaveTextContent('לא נכנס בשעות');
    expect(screen.getByRole('button', { name: 'להחליף מקום' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'להשאיר' }));
    expect(screen.getByText('בחרת להשאיר אותה.')).toBeInTheDocument();
    expect(seen).toEqual([]);
  });
});
