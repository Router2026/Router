import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const work = vi.hoisted(() => ({ after: [] as (() => unknown)[] }))
vi.mock('next/server', async (real) => ({ ...(await real<typeof import('next/server')>()), after: (fn: () => unknown) => { work.after.push(fn) } }))
vi.mock('@/lib/auth/tokens', () => ({ getUserFromRequest: vi.fn() }))
vi.mock('@/lib/auth/rate-limit', () => ({ checkRateLimit: vi.fn(async () => true) }))
vi.mock('@/lib/db/raw-client', () => ({ rawDb: { query: vi.fn() } }))
vi.mock('@/lib/ai-credits/plans', () => ({ startPlan: vi.fn() }))
vi.mock('@/lib/ai-credits/devices', () => ({ rememberDevice: vi.fn() }))
vi.mock('@/lib/plan-jobs/run-job', () => ({ runJob: vi.fn() }))
vi.mock('@/lib/plan-jobs/store', async (real) => ({
  ...(await real<typeof import('@/lib/plan-jobs/store')>()), runningJobId: vi.fn(), createJob: vi.fn(), getJob: vi.fn(), deleteJob: vi.fn(), cancelJob: vi.fn(), markWatched: vi.fn(), listJobs: vi.fn(),
}))

import { startPlan } from '@/lib/ai-credits/plans'
import { getUserFromRequest } from '@/lib/auth/tokens'
import { runJob } from '@/lib/plan-jobs/run-job'
import { cancelJob, createJob, deleteJob, getJob, runningJobId } from '@/lib/plan-jobs/store'
import { POST } from './route'
import { GET as ONE } from './[id]/route'
import { POST as CANCEL } from './[id]/cancel/route'
import { POST as RETRY } from './[id]/retry/route'

const ID = '3f0e4c1e-7a53-4d0b-8f54-0f6c8a5c1a11'
const ctx = (id = ID) => ({ params: Promise.resolve({ id }) })
const req = (body?: unknown, path = '') => new NextRequest(`http://localhost/api/ai/plan-jobs${path}`, { method: body === undefined ? 'GET' : 'POST', ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
const finish = vi.fn()
const ask = { kind: 'text', request: { query: 'יום בגליל עם ילדים' }, view: { text: 'x' }, notify_email: true }

beforeEach(() => {
  vi.clearAllMocks(); work.after = []
  vi.mocked(getUserFromRequest).mockResolvedValue({ id: 7, email: 'a@b.c', is_admin: false })
  vi.mocked(runningJobId).mockResolvedValue(null); vi.mocked(createJob).mockResolvedValue(true)
  vi.mocked(startPlan).mockResolvedValue({ run: { id: 'run-1', finish } } as never)
})

describe('asking for a plan in the background', () => {
  it('saves the request, answers at once, and runs it after the answer', async () => {
    const res = await POST(req(ask))
    expect(res.status).toBe(201)
    const { id } = (await res.json()).data
    expect(createJob).toHaveBeenCalledWith(expect.objectContaining({ id, userId: 7, kind: 'text', asked: 'יום בגליל עם ילדים', request: ask.request, view: ask.view, runId: 'run-1', notifyEmail: true }))
    expect(startPlan).toHaveBeenCalledWith(expect.objectContaining({ id: 7 }), 'plan_text', true)
    expect(runJob).not.toHaveBeenCalled()
    await work.after[0]()
    expect(runJob).toHaveBeenCalledWith({ id, userId: 7 }, expect.objectContaining({ id: 'run-1' }), expect.any(Function))
  })

  it('one at a time: says which one is running and starts nothing, also when two requests race', async () => {
    vi.mocked(runningJobId).mockResolvedValueOnce(ID)
    const res = await POST(req(ask))
    expect(res.status).toBe(409)
    expect((await res.json()).error).toMatchObject({ code: 'PLAN_RUNNING', job_id: ID })
    expect(startPlan).not.toHaveBeenCalled()
    vi.mocked(createJob).mockResolvedValue(false)
    expect((await POST(req(ask))).status).toBe(409)
    expect(finish.mock.calls).toEqual([[false]])
    expect(work.after).toHaveLength(0)
  })

  it('refuses a guest, a bad request and an empty wallet', async () => {
    expect((await POST(req({ kind: 'text', request: { query: 'x' } }))).status).toBe(400)
    expect((await POST(req({ kind: 'form', request: { region: 'x' } }))).status).toBe(400)
    vi.mocked(startPlan).mockResolvedValue({ refused: { status: 429, code: 'AI_QUOTA', message: 'נגמר' } })
    expect((await (await POST(req(ask))).json()).error).toMatchObject({ code: 'AI_QUOTA', message: 'נגמר' })
    vi.mocked(getUserFromRequest).mockResolvedValue(null)
    expect((await POST(req(ask))).status).toBe(401)
    expect(createJob).not.toHaveBeenCalled()
  })
})

describe('one plan', () => {
  const job = (over: object = {}) => ({ id: ID, kind: 'text', status: 'failed', title: 't', asked: 'a', steps: [], error_code: 'NO_PLACES', error_message: 'אין', route_id: null, notify_email: true, request: ask.request, view: ask.view, draft: null, result: null, verified: true, ...over }) as never

  it('sends the request back only when it is over, and never the raw columns', async () => {
    vi.mocked(getJob).mockResolvedValue(job())
    const done = (await (await ONE(req(undefined, `/${ID}`), ctx())).json()).data
    expect(done).toMatchObject({ request: ask.request, view: ask.view, error: { code: 'NO_PLACES', message: 'אין' } })
    expect(done).not.toHaveProperty('error_code')
    vi.mocked(getJob).mockResolvedValue(job({ status: 'running', error_code: null }))
    const running = (await (await ONE(req(undefined, `/${ID}`), ctx())).json()).data
    expect(running).not.toHaveProperty('request')
    expect(running.error).toBeNull()
  })

  it('somebody else\'s plan, or no such id, is not found', async () => {
    vi.mocked(getJob).mockResolvedValue(null)
    expect((await ONE(req(undefined, `/${ID}`), ctx())).status).toBe(404)
    expect((await ONE(req(undefined, '/1'), ctx('1'))).status).toBe(404)
    expect(getJob).toHaveBeenCalledWith(7, ID)
  })

  it('try again: the same request as a new plan, in place of the one that failed', async () => {
    vi.mocked(getJob).mockResolvedValue(job())
    expect((await RETRY(req({}, `/${ID}/retry`), ctx())).status).toBe(201)
    expect(createJob).toHaveBeenCalledWith(expect.objectContaining({ request: ask.request, view: ask.view, notifyEmail: true }))
    expect(deleteJob).toHaveBeenCalledWith(7, ID)
  })

  it('planning a finished day again keeps it', async () => {
    vi.mocked(getJob).mockResolvedValue(job({ status: 'ready', error_code: null }))
    await RETRY(req({}, `/${ID}/retry`), ctx())
    expect(deleteJob).not.toHaveBeenCalled()
  })

  it('cancel says whether it was still running', async () => {
    vi.mocked(cancelJob).mockResolvedValue(true)
    expect((await (await CANCEL(req({}, `/${ID}/cancel`), ctx())).json()).data).toEqual({ canceled: true })
    expect(cancelJob).toHaveBeenCalledWith(7, ID)
  })
})
