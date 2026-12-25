import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { AgentPlan, AgentPlanStop, Revision } from '../api';
import AgentPlanView, { type PlanEdits } from './AgentPlanView';

vi.mock('./RouteMap', () => ({ default: () => null }));
vi.mock('../api', () => ({ api: { locations: { list: vi.fn() } }, toast: { error: vi.fn() } }));

const stop = (id: number, name: string, arrival: string, departure: string, over: Partial<AgentPlanStop> = {}): AgentPlanStop => ({
  id, name, category: 'יער', region: 'כרמל', lat: 32.7 + id / 100, lng: 35.1, image: null, difficulty: null, hasWater: false, hasShade: false, accessible: false,
  arrival, departure, visitMinutes: 60, driveMinutesFromPrev: 10, distanceFromPrevKm: 5, waitMinutes: 0, slot: 'morning', tip: null, reason: '', conditions: [], ...over,
});
const plan: AgentPlan = {
  title: 'יום', overview: '', why: '', conditionsNote: null, safetyFooter: '', date: '2026-12-27', startTime: '08:00', endTime: '13:00', sunset: '16:40',
  forecastAvailable: true, totalDriveMinutes: 30, totalDistanceKm: 15, dropped: [], rejected: [], alternatives: [],
  departure: { lat: 32.8, lng: 35.1, label: 'קריית אתא', time: '08:00' },
  stops: [stop(1, 'חורשה', '08:10', '09:10'), stop(2, 'מצפה', '09:20', '10:20'), stop(-1, 'יקב', '12:00', '13:00', { pinnedKey: 'w' })],
};

const onRevise = vi.fn(async () => true);
const seen = vi.fn<(edits: PlanEdits) => null>(() => null);
const last = () => seen.mock.lastCall![0];
function Page({ revision, onUndo }: { revision?: Revision; onUndo?: () => void }) {
  const [edited, setEdited] = useState<AgentPlanStop[] | null>(null);
  return (
    <MemoryRouter>
      <AgentPlanView plan={plan} edited={edited} onEdited={setEdited} running={false} tweakRunning={null} onTweak={vi.fn()}
        editor={{ dayEnd: '17:00', minStops: 3, onRevise, onCancelRevise: vi.fn(), revising: false, error: null, revision, onUndo }}>
        {seen}
      </AgentPlanView>
    </MemoryRouter>
  );
}
const names = () => last().stops.map(s => s.name);

// Whole-screen walks: slow when the machine is busy.
describe('AgentPlanView: editing', { timeout: 20_000 }, () => {
  beforeEach(() => { onRevise.mockClear(); });

  it('moves and removes stops, keeps the pinned time, and sends the edited day', () => {
    render(<Page />);
    expect(screen.getByRole('button', { name: 'עדכון המסלול' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'לאחר את חורשה' }));
    expect(names()).toEqual(['מצפה', 'חורשה', 'יקב']);
    expect(last().stops[2].arrival).toBe('12:00');
    fireEvent.click(screen.getByRole('button', { name: 'הסרת מצפה' }));
    expect(names()).toEqual(['חורשה', 'יקב']);
    expect(screen.getByRole('alert')).toHaveTextContent('לפחות 3');
    expect(last().blocked).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'עדכון המסלול' }));
    expect(onRevise).toHaveBeenCalledWith(last().stops, '');
  });

  it('shows an edit that makes the pinned stop late, and blocks saving until it is solved', () => {
    render(<Page />);
    fireEvent.click(screen.getByRole('button', { name: 'עריכת מצפה' }));
    expect(last().blocked).toMatch('פתוחה לעריכה');
    fireEvent.click(screen.getByRole('button', { name: '3 שעות' }));
    for (let i = 0; i < 4; i++) fireEvent.click(screen.getByRole('button', { name: 'יותר זמן' }));
    fireEvent.click(screen.getByRole('button', { name: 'שמירת העצירה' }));
    expect(screen.getByRole('alert')).toHaveTextContent('אי אפשר להגיע ל"יקב" עד 12:00');
    expect(last().blocked).toMatch('השעות');
    fireEvent.click(screen.getByRole('button', { name: /חזרה לתוכנית המקורית/ }));
    expect(last().blocked).toBeNull();
  });

  it('lists what an update changed and why, with a way back', () => {
    const onUndo = vi.fn();
    render(<Page onUndo={onUndo} revision={{ note: 'הוספתי מקום רגוע', usedModel: true, changes: [{ type: 'added', name: 'עין', detail: 'נוספה ב-14:00', why: 'קרוב ליקב' }] }} />);
    const summary = screen.getByRole('status', { name: 'מה השתנה בעדכון' });
    expect(summary).toHaveTextContent('עין · נוספה ב-14:00 · קרוב ליקב');
    fireEvent.click(within(summary).getByRole('button', { name: /ביטול העדכון/ }));
    expect(onUndo).toHaveBeenCalled();
  });
});
