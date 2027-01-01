import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { AgentPlan, AgentPlanStop, PlanJobDetail, UnderstandReply } from '../api';

const m = vi.hoisted(() => ({ understand: vi.fn(), chatPlan: vi.fn(), create: vi.fn(), jobs: { create: vi.fn(), list: vi.fn(), get: vi.fn(), cancel: vi.fn(), patch: vi.fn(), retry: vi.fn(), remove: vi.fn() } }));
vi.mock('../components/RouteMap', () => ({ default: () => null }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ isLoggedIn: true, isLoading: false }) }));
vi.mock('../api', async (real) => ({
  ...(await real<typeof import('../api')>()),
  api: { ai: { understand: m.understand, chatPlan: m.chatPlan }, trips: { create: m.create }, locations: { list: vi.fn() }, planJobs: m.jobs },
}));
import AgentPlanner from './AgentPlanner';
import { ApiError } from '../api';

const understanding = {
  id: 'u', said: [], known: [], rejected: [],
  reading: { places: [], start_time: null, return_time: '18:00', day_hours: null, min_stops: null, group: null, small_kids: false, stroller: false, dog: false },
};
const reply = (over: Partial<UnderstandReply> = {}): UnderstandReply => ({ understanding, recap: 'טיול מחר עד 18:00.', items: [{ kind: 'date', text: 'מחר', assumed: true }], weather: null, notice: null, question: null, issues: [], ready: true, ...over });
const stop = (id: number, name: string, over: Partial<AgentPlanStop> = {}): AgentPlanStop => ({
  id, name, category: 'מעיין', region: 'גליל', lat: 33, lng: 35.5, image: null, difficulty: null, hasWater: true, hasShade: false, accessible: false, arrival: '10:00', departure: '11:00',
  visitMinutes: 60, driveMinutesFromPrev: 10, distanceFromPrevKm: 5, waitMinutes: 0, slot: 'morning', tip: null, conditions: [], ...over,
});
const plan: AgentPlan = {
  ai_run_id: 'run', title: 'יום מים', overview: '', why: '', conditionsNote: null, safetyFooter: '', date: '2026-12-27', startTime: '08:00', endTime: '13:00', sunset: '16:40', forecastAvailable: true,
  totalDriveMinutes: 30, totalDistanceKm: 15, dropped: [], rejected: [],
  stops: [stop(1, 'עין אחת', { mustKey: 'm-1', hours: '08:00–16:00', reports: [{ type: 'מים', text: 'המים צלולים', date: '2026-12-25', danger: false }] }), stop(2, 'עין שתיים', { arrival: '12:00', departure: '13:00' })],
};

const job = (over: Partial<PlanJobDetail> = {}): PlanJobDetail => ({
  id: 'j1', kind: 'text', status: 'ready', title: 'יום מים', asked: 'טיול מחר', steps: [], error: null, route_id: null, notify_email: false, can_email: false,
  created_at: new Date().toISOString(), finished_at: null, startedAt: Date.now(), request: { understanding }, view: { reply: reply(), log: [{ who: 'me', text: 'טיול מחר' }] }, result: { plan }, ...over,
});
const running = (over: Partial<PlanJobDetail> = {}) => job({ status: 'running', request: undefined, view: undefined, result: undefined, steps: [{ step: 'intent', phase: 'start', at: Date.now() }], ...over });
const open = (at = '/AgentPlanner') => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={[at]}><AgentPlanner /></MemoryRouter></QueryClientProvider>,
);
const write = (text: string) => { fireEvent.change(screen.getByLabelText(/מה בא לך|מתקנים במשפט/), { target: { value: text } }); fireEvent.click(screen.getByRole('button', { name: /^שליחה$|שליחת התיקון/ })); };

beforeEach(() => {
  vi.clearAllMocks(); sessionStorage.clear();
  window.HTMLElement.prototype.scrollIntoView = vi.fn(); window.scrollTo = vi.fn() as never;
  m.understand.mockResolvedValue(reply());
  m.jobs.list.mockResolvedValue([]); m.jobs.create.mockResolvedValue('j1'); m.jobs.get.mockResolvedValue(job()); m.jobs.patch.mockResolvedValue(undefined); m.jobs.cancel.mockResolvedValue(true);
});

describe('planning in a conversation', { timeout: 20_000 }, () => {
  it('says what it understood and plans only after an approval', async () => {
    open();
    write('טיול מחר עד שש');
    expect(await screen.findByText('טיול מחר עד 18:00.')).toBeInTheDocument();
    expect(screen.getByText('(הנחה שלי)')).toBeInTheDocument();
    expect(m.jobs.create).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /לבנות את היום/ }));
    expect(await screen.findByText('העצירה שביקשת')).toBeInTheDocument();
    expect(m.jobs.create.mock.calls[0][0]).toMatchObject({ kind: 'text', request: { understanding }, view: { reply: { recap: 'טיול מחר עד 18:00.' } } });
    expect(screen.getByText(/המים צלולים/)).toBeInTheDocument();
    expect(screen.getByText('08:00–16:00')).toBeInTheDocument();
  });

  it('a problem has to be settled first: no "build" until then, and a button answers it', async () => {
    m.understand.mockResolvedValueOnce(reply({ ready: false, issues: [{ id: 'missing:x', blocking: true, message: 'לא מצאתי את עין בלופ', options: [{ value: 'drop:x', label: 'לוותר עליו' }] }] }));
    open();
    write('עם כניסה לעין בלופ');
    expect(await screen.findByRole('alert')).toHaveTextContent('עין בלופ');
    expect(screen.queryByRole('button', { name: /לבנות את היום/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'לוותר עליו' }));
    expect(await screen.findByRole('button', { name: /לבנות את היום/ })).toBeInTheDocument();
    expect(m.understand.mock.calls[1][0]).toMatchObject({ current: understanding, answer: { value: 'drop:x' } });
  });

  it('a sentence about the plan updates it, can be undone, and the day is saved as shown', async () => {
    m.chatPlan.mockResolvedValue({ plan: { ...plan, stops: [plan.stops[0], stop(3, 'קפה', { arrival: '12:00' })] }, understanding, revision: { note: 'החלפתי לקפה', changes: [], usedModel: true } });
    m.create.mockResolvedValue({ id: '9' });
    open();
    write('טיול מחר');
    fireEvent.click(await screen.findByRole('button', { name: /לבנות את היום/ }));
    fireEvent.change(await screen.findByLabelText('מה לשפר?'), { target: { value: 'תחליף את השנייה בקפה' } });
    fireEvent.click(screen.getByRole('button', { name: 'עדכון המסלול' }));
    expect(await screen.findByRole('status', { name: 'מה השתנה בעדכון' })).toHaveTextContent('החלפתי לקפה');
    expect(m.chatPlan.mock.calls[0][0].day).toMatchObject({ instruction: 'תחליף את השנייה בקפה', endTime: '13:00', stops: [{ must: true }, { must: false }] });
    fireEvent.click(screen.getByRole('button', { name: /ביטול העדכון/ }));
    expect(screen.getByRole('button', { name: 'עין שתיים' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /שמירת המסלול/ }));
    await waitFor(() => expect(m.create).toHaveBeenCalled());
    expect(m.create.mock.calls[0][0]).toMatchObject({ name: 'יום מים', ai_run_id: 'run', stops: [{ location_id: 1, is_pinned: true }, { location_id: 2 }] });
    await waitFor(() => expect(m.jobs.patch).toHaveBeenCalledWith('j1', { route_id: 9 }));
  });

  it('a failure keeps what was written', async () => {
    m.understand.mockRejectedValue(new TypeError('Failed to fetch'));
    open();
    write('טיול מחר');
    expect(await screen.findByRole('alert')).toHaveTextContent('אין חיבור');
    expect(screen.getByLabelText('מה בא לך?')).toHaveValue('טיול מחר');
  });
});

describe('a plan in the background', { timeout: 20_000 }, () => {
  it('coming back finds the running plan, and leaving does not cancel it', async () => {
    m.jobs.list.mockResolvedValue([running()]); m.jobs.get.mockResolvedValue(running());
    const { unmount } = open();
    expect(await screen.findByText('בונה לך את היום')).toBeInTheDocument();
    unmount();
    expect(m.jobs.cancel).not.toHaveBeenCalled();
  });

  it('a link to a finished plan shows it in a new browser, with its conversation', async () => {
    open('/AgentPlanner?job=j1');
    expect(await screen.findByText('העצירה שביקשת')).toBeInTheDocument();
    await waitFor(() => expect(m.jobs.patch).toHaveBeenCalledWith('j1', { seen: true }));
  });

  it('a failed plan says why, that it was free, and can be sent again', async () => {
    m.jobs.get.mockResolvedValue(job({ status: 'failed', result: undefined, error: { code: 'GENERATION_ERROR', message: 'לא הצלחתי לבנות.' } }));
    open('/AgentPlanner?job=j1');
    expect(await screen.findByText(/לא הצלחתי לבנות\. לא חויבת/)).toBeInTheDocument();
    m.jobs.create.mockResolvedValue('j2'); m.jobs.get.mockResolvedValue(job({ id: 'j2' }));
    fireEvent.click(screen.getByRole('button', { name: /לבנות את היום/ }));
    expect(await screen.findByText('העצירה שביקשת')).toBeInTheDocument();
  });

  it('another plan that failed does not show the day that was on screen', async () => {
    const first = open('/AgentPlanner?job=j1');
    await screen.findByText('העצירה שביקשת');
    first.unmount();
    m.jobs.get.mockResolvedValue(job({ id: 'j2', status: 'failed', result: undefined, request: { understanding: { ...understanding, id: 'other' } }, error: { code: 'X', message: 'נכשל.' } }));
    open('/AgentPlanner?job=j2');
    expect(await screen.findByText(/נכשל\. לא חויבת/)).toBeInTheDocument();
    expect(screen.queryByText('העצירה שביקשת')).toBeNull();
  });

  it('a new start stays empty: the finished plan does not come back', async () => {
    open('/AgentPlanner?job=j1');
    await screen.findByText('העצירה שביקשת');
    fireEvent.click(screen.getAllByRole('button', { name: /תכנון חדש/ })[0]);
    expect(await screen.findByLabelText('מה בא לך?')).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 200));
    expect(screen.queryByText('העצירה שביקשת')).toBeNull();
    expect(sessionStorage.getItem('agentPlanner.plan') ?? 'null').toBe('null');
  });

  it('a question on the way comes back as a question', async () => {
    m.jobs.get.mockResolvedValue(job({ status: 'failed', error: { code: 'NEEDS_INPUT', message: 'רחוק' }, result: { issue: { id: 'far', blocking: true, message: 'עין אחת רחוקה מדי', options: [{ value: 'drop:far', label: 'לוותר' }] } } }));
    open('/AgentPlanner?job=j1');
    expect(await screen.findByRole('button', { name: 'לוותר' })).toBeInTheDocument();
  });

  it('canceling stops the plan on the server and returns to the request', async () => {
    m.jobs.get.mockResolvedValue(running());
    open();
    write('טיול מחר');
    fireEvent.click(await screen.findByRole('button', { name: /לבנות את היום/ }));
    await screen.findByText('בונה לך את היום');
    await waitFor(() => expect(screen.getByRole('button', { name: 'ביטול התכנון' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'ביטול התכנון' }));
    await waitFor(() => expect(m.jobs.cancel).toHaveBeenCalledWith('j1'));
    expect(await screen.findByRole('button', { name: /לבנות את היום/ })).toBeInTheDocument();
  });

  it('a second plan is not started while one runs: a link leads to the first', async () => {
    m.jobs.create.mockRejectedValue(new ApiError('כבר יש תכנון', 'PLAN_RUNNING', 409));
    open();
    write('טיול מחר');
    fireEvent.click(await screen.findByRole('button', { name: /לבנות את היום/ }));
    expect(await screen.findByRole('link', { name: 'לתכנון שבעבודה' })).toBeInTheDocument();
  });

  it('?edit= puts an old request back for a change', async () => {
    open('/AgentPlanner?edit=j1');
    expect(await screen.findByText('טיול מחר עד 18:00.')).toBeInTheDocument();
    expect(screen.queryByText('העצירה שביקשת')).toBeNull();
  });
});
