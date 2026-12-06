import { describe, it, expect } from 'vitest';
import type { AgentPlan, AgentPlanStop, AiRoute } from '../api';
import { editedConditions, routeToPlan } from './routePlan';

const route: AiRoute = {
  name: 'יום בגולן', description: 'סקירה', region: 'גולן', region_id: 3, group_type: 'family', style: 'מים',
  source: 'fallback', start_time: '09:00', end_time: '16:00', total_duration_hours: 7, total_distance_km: 40, total_drive_minutes: 50,
  trip_date: '2026-12-07',
  stops: [{ location_id: 5, poi_name: 'בניאס', category: 'מעיין', latitude: 33.2, longitude: 35.6, main_image: null, order_index: 0,
    arrival_time: '13:30', departure_time: '14:30', duration_minutes: 60, drive_minutes_from_prev: 20, distance_from_prev_km: 15, smart_insight: '' }],
};

describe('routeToPlan', () => {
  it('the backup route as a plan: marked backup, nothing to swap in', () => {
    const p = routeToPlan(route);
    expect(p).toMatchObject({ title: 'יום בגולן', date: '2026-12-07', source: 'backup', alternatives: [], rejected: [] });
    expect(p.stops[0]).toMatchObject({ id: 5, slot: 'midday', tip: null, visitMinutes: 60 });
  });

  it("uses the agents' plan when there is one", () => {
    const plan = { title: 'x' } as AgentPlan;
    expect(routeToPlan({ ...route, source: 'ai', plan })).toBe(plan);
  });
});

describe('editedConditions', () => {
  const s = (id: number, name: string, conditions: string[] = []) => ({ id, name, conditions }) as AgentPlanStop;
  const plan = {
    stops: [s(1, 'א'), s(2, 'ב')], rejected: [{ id: 9, name: 'נחל', codes: ['flash_flood_risk'] }], dropped: [{ id: 8, name: 'מצפה', reason: 'day_full' }],
    alternatives: [{ id: 9, kind: 'rejected' }, { id: 8, kind: 'dropped' }, { id: 7, kind: 'spare' }],
  } as unknown as AgentPlan;
  const conditions = { date: 'd', forecast_available: true, note: null, safety: 's',
    warnings: ['נחל הוצא מהמסלול: סכנת שיטפונות', 'ב: חום', 'מצפה לא נכנס למסלול: x', 'אין תחזית'] };

  it('drops lines for places added back or swapped away, says what was added despite the weather', () => {
    const c = editedConditions(conditions, plan, [s(1, 'א'), s(7, 'ג'), s(9, 'נחל', ['flash_flood_risk'])]);
    expect(c?.warnings).toEqual(['מצפה לא נכנס למסלול: x', 'אין תחזית', 'נחל נוסף למרות מזג האוויר: סכנת שיטפונות']);
  });
});
