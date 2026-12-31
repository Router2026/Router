/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth/tokens', () => ({ getUserFromRequest: vi.fn() }))
vi.mock('@/lib/auth/rate-limit', () => ({ checkRateLimit: vi.fn(async () => true) }))
vi.mock('@/lib/db/raw-client', () => ({ rawDb: { query: vi.fn() } }))
vi.mock('@/lib/trip-agents/pipeline', () => ({ runTripPipeline: vi.fn() }))
vi.mock('@/lib/ai-credits/plans', () => ({ startPlan: vi.fn() }))
vi.mock('@/lib/ai-credits/devices', () => ({ rememberDevice: vi.fn() }))
vi.mock('@/lib/ai-route/backup', () => ({ planBasicRoute: vi.fn() }))

import { POST } from './route'
import { getUserFromRequest } from '@/lib/auth/tokens'
import { checkRateLimit } from '@/lib/auth/rate-limit'
import { runTripPipeline } from '@/lib/trip-agents/pipeline'
import { startPlan } from '@/lib/ai-credits/plans'
import { planBasicRoute } from '@/lib/ai-route/backup'
import { rawDb } from '@/lib/db/raw-client'

const mockUser = getUserFromRequest as ReturnType<typeof vi.fn>
const mockRun = runTripPipeline as ReturnType<typeof vi.fn>

const request = (body: unknown) => new NextRequest('http://localhost/api/ai/trip-agents', {
  method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', Authorization: 'Bearer t' },
})

async function lines(res: Response) {
  return (await res.text()).trim().split('\n').map((l) => JSON.parse(l))
}

const place = { id: 1, name: 'עין גדי', category: 'מעיין', regionName: 'מדבר יהודה', lat: 31.46, lng: 35.39, durationMinutes: 60, difficulty: 'קל', hasWater: true, hasShade: true, accessible: false, rating: 4.5, description: '', mainImage: null, sources: ['postgis'], matchReason: 'internal' }
const result = {
  intent: { date: '2026-11-26' },
  plan: { stops: [{ place, slot: 'midday', visitMinutes: 60, arrivalTime: '08:00', departureTime: '09:00', driveMinutesFromPrev: 0, distanceFromPrevKm: 0, waitMinutes: 0, conditions: [] }], dropped: [], startTime: '08:00', endTime: '09:00', sunset: '16:40', totalDriveMinutes: 0, totalDistanceKm: 0, totalHikingMinutes: 0, travelSource: 'estimate', orderStrategy: 'time_of_day' },
  summary: { title: 'ת', overview: 'o', whyThisRoute: 'w', tips: { 1: 'טיפ' }, conditionsNote: null, safetyFooter: 'f' },
  review: { verdict: 'approve', notes: 'n', issuesBefore: [], issuesAfter: [], added: [], removed: [] },
  conditions: { date: '2026-11-26', forecastAvailable: true, sunrise: '06:15', sunset: '16:40', rejected: [] },
  meta: { model: 'm', usage: { calls: 5, inputTokens: 1, outputTokens: 1 }, timingsMs: {}, searchUsedFallback: false },
}

const mockBackup = planBasicRoute as ReturnType<typeof vi.fn>
const backupRoute = {
  name: 'מסלול מהיר', description: 'd', region: 'גליל עליון', region_id: 2, group_type: 'friends', style: 'מים', source: 'fallback',
  start_time: '09:00', end_time: '13:00', total_duration_hours: 4, total_distance_km: 12, total_drive_minutes: 20,
  stops: [{ location_id: 9, poi_name: 'בניאס', category: 'נחל', latitude: 33.2, longitude: 35.7, main_image: null, order_index: 0,
    arrival_time: '09:20', departure_time: '10:50', duration_minutes: 90, drive_minutes_from_prev: 20, distance_from_prev_km: 12, smart_insight: '' }],
}

const finish = vi.fn()
const refused = (status: number, code: string) => ({ refused: { status, code, message: 'הודעה', allowance: { free_left: 0 } } })

beforeEach(() => { vi.clearAllMocks(); (checkRateLimit as any).mockResolvedValue(true); (startPlan as any).mockResolvedValue({ run: { id: 'run-1', track: (fn: any) => fn(), finish } }) })

describe('POST /api/ai/trip-agents', () => {
  it('rejects anonymous users', async () => {
    mockUser.mockResolvedValue(null)
    expect((await POST(request({ query: 'מסלול מים' }))).status).toBe(401)
    expect(mockRun).not.toHaveBeenCalled()
  })

  it('lets any signed-in user plan, charges one plan, and hides debug data from non-admins', async () => {
    mockUser.mockResolvedValue({ id: 7, is_admin: false })
    mockRun.mockResolvedValue(result)
    const ev = await lines(await POST(request({ query: 'מסלול מים בצפון' })))
    expect(startPlan).toHaveBeenCalledWith(expect.objectContaining({ id: 7 }), 'plan_text')
    expect(ev.at(-1).type).toBe('result')
    expect(ev.at(-1).data.debug).toBeUndefined()
    expect(ev.at(-1).data.plan.ai_run_id).toBe('run-1')
    expect(finish.mock.calls).toEqual([[true]])
  })

  it('gives the plan back when the agents fail', async () => {
    mockUser.mockResolvedValue({ id: 7, is_admin: false })
    mockRun.mockRejectedValue(new Error('model down'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    // No region in the text, so no backup either.
    const ev = await lines(await POST(request({ query: 'מסלול מים' })))
    expect(ev.at(-1)).toMatchObject({ type: 'error', code: 'GENERATION_ERROR' })
    expect(finish.mock.calls[0]).toEqual([false])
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

  it('streams step events then the client plan, without internal match reasons', async () => {
    mockUser.mockResolvedValue({ id: 1, is_admin: true })
    mockRun.mockImplementation(async (_q: string, deps: any) => {
      deps.onStep('intent', 'start'); deps.onStep('intent', 'done', 'הבנתי')
      return result
    })
    const res = await POST(request({ query: 'מסלול מים בצפון' }))
    expect(res.headers.get('content-type')).toContain('application/x-ndjson')
    const ev = await lines(res)
    expect(ev.slice(0, 2)).toEqual([{ type: 'step', step: 'intent', phase: 'start' }, { type: 'step', step: 'intent', phase: 'done', detail: 'הבנתי' }])
    const last = ev.at(-1)
    expect(last.type).toBe('result')
    expect(last.data.plan.stops[0]).toMatchObject({ id: 1, name: 'עין גדי', tip: 'טיפ', arrival: '08:00' })
    expect(JSON.stringify(last.data.plan)).not.toContain('internal')
    expect(last.data.debug).toBeDefined() // admin
  })

  it('streams a Hebrew error when the pipeline fails or finds nothing', async () => {
    mockUser.mockResolvedValue({ id: 1, is_admin: true })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mockRun.mockRejectedValue(new Error('secret internal detail'))
    let ev = await lines(await POST(request({ query: 'מסלול מים' })))
    expect(ev.at(-1)).toMatchObject({ type: 'error', code: 'GENERATION_ERROR' })
    expect(JSON.stringify(ev)).not.toContain('secret')

    mockRun.mockResolvedValue({ ...result, plan: { ...result.plan, stops: [] } })
    ev = await lines(await POST(request({ query: 'מסלול מים' })))
    expect(ev.at(-1)).toMatchObject({ type: 'error', code: 'NO_PLACES' })
  })
  it('falls back to the backup planner when the agents fail', async () => {
    mockUser.mockResolvedValue({ id: 7, is_admin: false })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mockRun.mockRejectedValue(new Error('model down'));
    (rawDb.query as any).mockResolvedValue({ rows: [{ id: 2, name: 'גליל עליון', slug: 'galil_u' }] })
    mockBackup.mockResolvedValue(backupRoute)
    const ev = await lines(await POST(request({ query: 'מסלול מים בגליל העליון' })))
    expect(ev.some((e) => e.type === 'step' && e.step === 'fallback')).toBe(true)
    expect(ev.at(-1)).toMatchObject({ type: 'result', data: { plan: { source: 'backup', title: 'מסלול מהיר', stops: [{ id: 9, name: 'בניאס' }] } } })
    // The region came from the text, without a model; not an AI plan, so nothing is charged or marked.
    expect((rawDb.query as any).mock.calls[0][1]).toEqual(['galil_u'])
    expect(finish.mock.calls[0]).toEqual([false])
    expect(ev.at(-1).data.plan.ai_run_id).toBeUndefined()
  })

  it('applies a tweak on top of what agent 1 read', async () => {
    mockUser.mockResolvedValue({ id: 1, is_admin: true })
    mockRun.mockResolvedValue(result)
    await lines(await POST(request({ query: 'מסלול מים', tweak: 'easier' })))
    const deps = mockRun.mock.calls[0][1]
    expect(deps.refineIntent({ difficulty: 'any', styles: [] }).difficulty).toBe('easy')
    expect((await POST(request({ query: 'מסלול מים', tweak: 'cheaper' }))).status).toBe(400)
  })
})
