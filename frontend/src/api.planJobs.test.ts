import { afterEach, expect, it, vi } from 'vitest';
import { api } from './api';
import { runState, secondsLeft } from './utils/agents';

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
afterEach(() => vi.unstubAllGlobals());

it("the progress of a plan is told by this device's clock", async () => {
  const server = Date.now() - 600_000; // a phone that is ten minutes ahead
  vi.stubGlobal('fetch', vi.fn(async () => json({ data: { now: server, id: 'j', status: 'running', created_at: new Date(server - 30_000).toISOString(), steps: [{ step: 'intent', phase: 'start', at: server - 20_000 }] } })));
  const job = await api.planJobs.get('j');
  expect(Math.abs(Date.now() - job.startedAt - 30_000)).toBeLessThan(2_000);
  expect(Math.abs(Date.now() - job.steps[0].at - 20_000)).toBeLessThan(2_000);
});

it('a plan that is already running is an error with its code', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => json({ error: { code: 'PLAN_RUNNING', message: 'כבר יש' } }, 409)));
  await expect(api.planJobs.create({ kind: 'text', request: {}, view: null })).rejects.toMatchObject({ status: 409, code: 'PLAN_RUNNING' });
});

it('the steps so far give the state, and the time left goes down with them', () => {
  const keys = ['intent', 'search', 'conditions'] as const;
  const start = runState([...keys], [{ step: 'intent', phase: 'start', at: 1_000 }]);
  const later = runState([...keys], [{ step: 'intent', phase: 'start', at: 1_000 }, { step: 'intent', phase: 'done', at: 6_000 }, { step: 'search', phase: 'start', at: 6_000 }]);
  expect(later.intent).toMatchObject({ status: 'done', ms: 5_000 });
  expect(secondsLeft([...keys], start, 1_000)).toBe(25);
  expect(secondsLeft([...keys], later, 16_000)).toBe(10);
  expect(secondsLeft(['search'], later, 90_000)).toBe(0);
});
