import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { PlanJob } from '../../api';

const m = vi.hoisted(() => ({ list: vi.fn(), retry: vi.fn(), cancel: vi.fn(), remove: vi.fn() }));
vi.mock('../../api', async (real) => ({ ...(await real<typeof import('../../api')>()), api: { planJobs: m } }));
import PlanJobsList from './PlanJobsList';
import PlanJobBar from './PlanJobBar';
import { planJobKeys } from '../../hooks/usePlanJobs';

const job = (id: string, over: Partial<PlanJob> = {}): PlanJob => ({
  id, kind: 'text', status: 'ready', title: `יום ${id}`, asked: 'בקשה', steps: [], error: null, route_id: null, notify_email: false, created_at: new Date().toISOString(), finished_at: null, ...over,
});
const Where = () => { const l = useLocation(); return <output data-testid="at">{l.pathname + l.search}</output>; };
const show = (ui: React.ReactNode, qc = new QueryClient(), at = '/') => render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={[at]}>{ui}<Where /></MemoryRouter></QueryClientProvider>);
beforeEach(() => { vi.clearAllMocks(); });

it('each plan shows its state and leads to its day', () => {
  show(<PlanJobsList jobs={[job('a'), job('b', { route_id: 7 }), job('c', { status: 'running', steps: [{ step: 'search', phase: 'start', at: 1 }] }), job('d', { kind: 'form', status: 'failed', error: { code: 'X', message: 'אין מקומות' } })]} />);
  expect(screen.getByText('בעבודה')).toBeInTheDocument();
  expect(screen.getByText('אין מקומות')).toBeInTheDocument();
  expect(screen.getByText('לא חויבת על התכנון הזה.')).toBeInTheDocument();
  expect(screen.getAllByRole('link', { name: 'פתיחת המסלול' }).map((l) => l.getAttribute('href'))).toEqual(['/AgentPlanner?job=a', '/TripDetail?id=7']);
  expect(screen.getAllByRole('link', { name: 'עריכת הבקשה' }).at(-1)).toHaveAttribute('href', '/TripPlanner?edit=d');
});

it('a failed plan is tried again and its new run opens', async () => {
  m.retry.mockResolvedValue('n');
  show(<PlanJobsList jobs={[job('d', { kind: 'form', status: 'failed', error: { code: 'X', message: 'לא' } })]} />);
  fireEvent.click(screen.getByRole('button', { name: 'ניסיון חוזר' }));
  await waitFor(() => expect(screen.getByTestId('at')).toHaveTextContent('/TripPlanner?job=n'));
});

it('the bar follows the running plan and says when it is ready; old plans are not news', async () => {
  const qc = new QueryClient();
  m.list.mockResolvedValue([job('old'), job('r', { status: 'running' })]);
  show(<PlanJobBar enabled />, qc);
  expect(await screen.findByText('מתכננים לך יום ברקע')).toBeInTheDocument();
  m.list.mockResolvedValue([job('old'), job('r')]);
  void qc.invalidateQueries({ queryKey: planJobKeys.list() });
  expect(await screen.findByText('המסלול שלך מוכן')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'לפתיחה' })).toHaveAttribute('href', '/AgentPlanner?job=r');
  fireEvent.click(screen.getByRole('button', { name: 'סגירה' }));
  expect(screen.queryByText('המסלול שלך מוכן')).toBeNull();
});
