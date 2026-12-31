import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { AgentPlan, AgentPlanStop, UnmetRequirement } from '../api';
import { planWarnings, unmetLine } from '../utils/planLabels';
import { editedConditions } from '../utils/routePlan';
import AgentPlanView from './AgentPlanView';

vi.mock('./RouteMap', () => ({ default: () => null }));
vi.mock('../api', () => ({ api: { locations: { list: vi.fn() } }, toast: { error: vi.fn() } }));

const stop = (id: number, over: Partial<AgentPlanStop> = {}): AgentPlanStop => ({
  id, name: `מקום ${id}`, category: 'יער', region: 'כרמל', lat: 32.7, lng: 35.1, image: null, difficulty: null, hasWater: false, hasShade: false, accessible: false,
  arrival: '08:10', departure: '09:10', visitMinutes: 60, driveMinutesFromPrev: 10, distanceFromPrevKm: 5, waitMinutes: 0, slot: 'morning', tip: null, reason: '', conditions: [], ...over,
});
const water: UnmetRequirement = { code: 'missing_water', kind: 'request', what: 'ביקשתם מים ואין', why: 'לא נמצא', suggestion: 'נסו אזור אחר', placeIds: [] };
const danger: UnmetRequirement = { code: 'danger_report', kind: 'safety', what: 'דיווח על סכנה', why: 'מטייל דיווח', suggestion: 'בררו מראש', placeIds: [2] };
const hours: UnmetRequirement = { code: 'hours_closures', kind: 'unchecked', what: 'שעות פתיחה לא נבדקו', why: 'אין מקור', suggestion: 'התקשרו', placeIds: [] };
const plan: AgentPlan = {
  title: 'יום', overview: '', why: '', conditionsNote: null, safetyFooter: '', date: '2026-12-27', startTime: '08:00', endTime: '13:00', sunset: '16:40',
  forecastAvailable: false, totalDriveMinutes: 30, totalDistanceKm: 15, dropped: [], rejected: [], alternatives: [], stops: [stop(1), stop(2)],
  check: { reviewed: false, unmet: [water, danger, hours] },
};
const show = (edited: AgentPlanStop[] | null = null, p = plan) => render(
  <MemoryRouter><AgentPlanView plan={p} edited={edited} onEdited={vi.fn()} running={false} tweakRunning={null} onTweak={vi.fn()}>{() => null}</AgentPlanView></MemoryRouter>,
);

describe('unmet requirements on the plan', () => {
  it('shows what, why and what to do, safety first, and what was not checked apart', () => {
    show();
    const alert = screen.getByRole('alert');
    for (const text of ['ביקשתם מים ואין', 'לא נמצא', 'נסו אזור אחר', 'דיווח על סכנה']) expect(alert).toHaveTextContent(text);
    expect(alert.textContent!.indexOf('דיווח על סכנה')).toBeLessThan(alert.textContent!.indexOf('ביקשתם מים'));
    expect(alert).not.toHaveTextContent('שעות פתיחה');
    expect(screen.getByRole('region', { name: 'מה לא נבדק' })).toHaveTextContent('שעות פתיחה לא נבדקו');
  });

  it('drops what an edit solved', () => {
    show([stop(1), stop(3, { hasWater: true })]);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows no alert when everything fits', () => {
    show(null, { ...plan, check: { reviewed: true, unmet: [hours] } });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('is saved with the trip, without what an edit solved', () => {
    expect(planWarnings(plan, plan.stops)).toEqual([water, danger].map(unmetLine));
    const conditions = { date: 'd', forecast_available: true, note: null, safety: '', warnings: [water, danger].map(unmetLine) };
    expect(editedConditions(conditions, plan, [stop(1), stop(3)])?.warnings).toEqual([unmetLine(water)]);
  });
});
