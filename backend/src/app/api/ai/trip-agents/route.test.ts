/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth/tokens', () => ({ getUserFromRequest: vi.fn() }))
vi.mock('@/lib/auth/rate-limit', () => ({ checkRateLimit: vi.fn(async () => true) }))
vi.mock('@/lib/db/raw-client', () => ({ rawDb: { query: vi.fn() } }))
vi.mock('@/lib/trip-agents/plan-text', () => ({ planFromText: vi.fn() }))
vi.mock('@/lib/trip-agents/understanding', async (real) => ({ ...(await real<typeof import('@/lib/trip-agents/understanding')>()), understand: vi.fn() }))
vi.mock('@/lib/trip-agents/history', () => ({ seenPlaces: vi.fn(async () => [5]) }))
vi.mock('@/lib/trip-agents/events', async (real) => ({ ...(await real<typeof import('@/lib/trip-agents/events')>()), logPlanner: vi.fn() }))
vi.mock('@/lib/ai-credits/plans', () => ({ startPlan: vi.fn() }))
vi.mock('@/lib/plan-jobs/store', async (real) => ({ ...(await real<typeof import('@/lib/plan-jobs/store')>()), runningJobId: vi.fn(async () => null) }))
vi.mock('@/lib/ai-credits/devices', () => ({ rememberDevice: vi.fn() }))

import { POST } from './route'
import { getUserFromRequest } from '@/lib/auth/tokens'
import { checkRateLimit } from '@/lib/auth/rate-limit'
import { planFromText } from '@/lib/trip-agents/plan-text'
import { understand } from '@/lib/trip-agents/understanding'
import { logPlanner } from '@/lib/trip-agents/events'
import { startPlan } from '@/lib/ai-credits/plans'

const mockUser = getUserFromRequest as ReturnType<typeof vi.fn>
const mockRun = planFromText as ReturnType<typeof vi.fn>
const mockRead = understand as ReturnType<typeof vi.fn>

const request = (body: unknown) => new NextRequest('http://localhost/api/ai/trip-agents', {
  method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', Authorization: 'Bearer t' },
})

async function lines(res: Response) {
  return (await res.text()).trim().split('\n').map((l) => JSON.parse(l))
}

const understanding = {
  id: '3f0e4c1e-7a53-4d0b-8f54-0f6c8a5c1a11', said: ['מסלול מים'], readBy: 'model', known: [], start: null, accepted: [], asked: [], rejected: [],
  reading: {
    regions: ['galil_u'], places: [], styles: ['water'], avoid_categories: [], difficulty: 'any', needs_water: false, needs_shade: false, needs_accessible: false, date: null, start_time: null,
    return_time: null, until_dark: false, day_hours: null, min_stops: null, max_stops: null, food: false, group: null, small_kids: false, stroller: false, elderly: false, wheelchair: false,
    dog: false, kosher: false, budget: null, cheap: false, search_query_he: 'מים', language: 'he',
  },
}
const reply = { understanding, recap: 'טיול מים בגליל', items: [], weather: null, notice: null, question: null, issues: [], ready: true }
const plan = { title: 'ת', date: '2026-11-26', startTime: '08:00', endTime: '09:00', stops: [{ id: 1, name: 'עין גדי', arrival: '08:00', visitMinutes: 60 }] }
const planned = { kind: 'plan', plan, debug: { intent: {} } }

const finish = vi.fn()
const refused = (status: number, code: string) => ({ refused: { status, code, message: 'הודעה', allowance: { free_left: 0 } } })

beforeEach(() => { vi.clearAllMocks(); mockRead.mockResolvedValue(reply); mockRun.mockResolvedValue(planned); (checkRateLimit as any).mockResolvedValue(true); (startPlan as any).mockResolvedValue({ run: { id: 'run-1', track: (fn: any) => fn(), finish } }) })

describe('POST /api/ai/trip-agents', () => {
  it('rejects anonymous users', async () => {
    mockUser.mockResolvedValue(null)
    expect((await POST(request({ query: 'מסלול מים' }))).status).toBe(401)
    expect(mockRun).not.toHaveBeenCalled()
  })

  it('lets any signed-in user plan, charges one plan, and hides debug data from non-admins', async () => {
    mockUser.mockResolvedValue({ id: 7, is_admin: false })
    const ev = await lines(await POST(request({ query: 'מסלול מים בצפון' })))
    expect(startPlan).toHaveBeenCalledWith(expect.objectContaining({ id: 7 }), 'plan_text')
    expect(ev.at(-1).type).toBe('result')
    expect(ev.at(-1).data.debug).toBeUndefined()
    expect(ev.at(-1).data.plan.ai_run_id).toBe('run-1')
    expect(finish.mock.calls).toEqual([[true]])
    expect((logPlanner as any).mock.calls.map((c: any[]) => c[2])).toEqual(['planned'])
  })

  it('plans what the user approved without reading it again, and passes on places they saw lately', async () => {
    mockUser.mockResolvedValue({ id: 7, is_admin: false })
    await lines(await POST(request({ understanding })))
    expect(mockRead).not.toHaveBeenCalled()
    expect(mockRun.mock.calls[0][0]).toMatchObject({ understanding: { id: understanding.id }, seen: [5] })
  })

  it('asks instead of planning when something is missing, and charges nothing', async () => {
    mockUser.mockResolvedValue({ id: 7, is_admin: false })
    mockRead.mockResolvedValue({ ...reply, ready: false, question: { id: 'area', text: 'לאן?', options: [] } })
    const ev = await lines(await POST(request({ query: 'בא לי לטייל' })))
    expect(ev.at(-1)).toMatchObject({ type: 'needs_input', data: { reply: { question: { id: 'area' } } } })
    expect(mockRun).not.toHaveBeenCalled()
    expect(finish.mock.calls).toEqual([[false]])
  })

  it('gives the plan back when the hours the user set cannot work', async () => {
    mockUser.mockResolvedValue({ id: 7, is_admin: false })
    const issue = { id: 'hours', blocking: true, message: 'לא מספיקים', options: [{ value: 'end:19:00', label: 'לחזור ב-19:00' }] }
    mockRun.mockResolvedValue({ kind: 'conflict', issue })
    const ev = await lines(await POST(request({ understanding })))
    expect(ev.at(-1)).toEqual({ type: 'needs_input', data: { issue } })
    expect(finish.mock.calls).toEqual([[false]])
  })

  it.each([[429, 'AI_QUOTA'], [503, 'AI_PAUSED'], [403, 'UNVERIFIED']])('answers %i %s without running the agents', async (status, code) => {
    mockUser.mockResolvedValue({ id: 7, is_admin: false });
    (startPlan as any).mockResolvedValue(refused(status, code))
    const res = await POST(request({ query: 'מסלול מים' }))
    expect(res.status).toBe(status)
    expect((await res.json()).error).toEqual({ code, message: 'הודעה', allowance: { free_left: 0 } })
    expect(mockRun).not.toHaveBeenCalled()
  })

  it('validates the query', async () => {
    mockUser.mockResolvedValue({ id: 1, is_admin: true })
    expect((await POST(request({ query: 'x' }))).status).toBe(400)
    expect((await POST(request({ query: 'א'.repeat(600) }))).status).toBe(400)
  })

  it('rate limits', async () => {
    mockUser.mockResolvedValue({ id: 1, is_admin: true });
    (checkRateLimit as any).mockResolvedValue(false)
    const res = await POST(request({ query: 'מסלול מים' }))
    expect(res.status).toBe(429)
  })

  it('streams steps, the first draft and the final plan; tuning data only for admins', async () => {
    mockUser.mockResolvedValue({ id: 1, is_admin: true })
    mockRun.mockImplementation(async (input: any) => { input.onStep('search', 'start'); input.onStep('search', 'done', 'מצאתי 8'); input.onDraft(plan); return planned })
    const res = await POST(request({ understanding }))
    expect(res.headers.get('content-type')).toContain('application/x-ndjson')
    const ev = await lines(res)
    expect(ev.map((e) => e.type)).toEqual(['step', 'step', 'draft', 'result'])
    expect(ev[1].detail).toBe('מצאתי 8')
    expect(ev.at(-1).data.debug).toBeDefined()
  })

  it('streams a Hebrew error when it fails or finds nothing, and gives the plan back', async () => {
    mockUser.mockResolvedValue({ id: 7, is_admin: false })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mockRun.mockRejectedValue(new Error('secret internal detail'))
    let ev = await lines(await POST(request({ understanding })))
    expect(ev.at(-1)).toMatchObject({ type: 'error', code: 'GENERATION_ERROR' })
    expect(JSON.stringify(ev)).not.toContain('secret')
    mockRun.mockResolvedValue({ kind: 'nothing' })
    ev = await lines(await POST(request({ understanding })))
    expect(ev.at(-1)).toMatchObject({ type: 'error', code: 'NO_PLACES' })
    expect(finish.mock.calls).toEqual([[false], [false]])
  })

  it('does not charge for, or mark as AI, a day the agents did not finish', async () => {
    mockUser.mockResolvedValue({ id: 7, is_admin: false })
    mockRun.mockResolvedValue({ kind: 'plan', plan: { ...plan, source: 'backup' } })
    const ev = await lines(await POST(request({ understanding })))
    expect(ev.at(-1)).toMatchObject({ type: 'result', data: { plan: { source: 'backup' } } })
    expect(ev.at(-1).data.plan.ai_run_id).toBeUndefined()
    expect(finish.mock.calls).toEqual([[false]])
  })

  it('passes a tweak on, and refuses one it does not know', async () => {
    mockUser.mockResolvedValue({ id: 1, is_admin: true })
    await lines(await POST(request({ understanding, tweak: 'easier' })))
    expect(mockRun.mock.calls[0][0].tweak).toBe('easier')
    expect((await POST(request({ understanding, tweak: 'cheaper' }))).status).toBe(400)
  })
})
