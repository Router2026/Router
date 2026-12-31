import { afterEach, describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/db/raw-client', () => ({ rawDb: { query: vi.fn() } }))
vi.mock('@/lib/trip-bucket/mapbox-matrix', () => ({ fetchMapboxMatrix: vi.fn(async () => null) }))

import { rawDb } from '@/lib/db/raw-client'
import { checkFinalPlan, fetchPlaceNotices, type CheckInput } from './plan-check'
import { openDuring } from './opening-hours'
import { unmetWarnings } from './unmet'
import { reviewWithRetry } from './pipeline'
import { reviewDetail } from './progress'
import { normalizeIntent, type TripIntent } from './intent-agent'
import type { ConditionNote } from './conditions-agent'
import type { DayPlan, PlannedStop } from './planner-agent'
import type { PoiCandidate } from './types'

const poi = (id: number, over: Partial<PoiCandidate> = {}): PoiCandidate => ({
  id, name: `מקום ${id}`, category: 'אתר היסטורי', regionName: 'גליל', lat: 32.8, lng: 35.5, durationMinutes: 60, difficulty: 'קל',
  hasWater: false, hasShade: false, accessible: false, rating: null, description: '', mainImage: null, sources: ['postgis'], ...over,
})
const stop = (place: PoiCandidate, over: Partial<PlannedStop> = {}): PlannedStop => ({
  place, slot: 'midday', visitMinutes: 60, arrivalTime: '10:00', departureTime: '11:00', driveMinutesFromPrev: 10, distanceFromPrevKm: 5, waitMinutes: 0, conditions: [], ...over,
})
const day = (stops: PlannedStop[], over: Partial<DayPlan> = {}): DayPlan => ({
  stops, dropped: [], startTime: '08:00', endTime: '16:00', sunset: '16:40', totalDriveMinutes: 20, totalDistanceKm: 10,
  totalHikingMinutes: 0, travelSource: 'estimate', orderStrategy: 'time_of_day', ...over,
})
const INTENT: TripIntent = {
  regions: ['galil_u'], styles: [], difficulty: 'any', needs_water: false, needs_shade: false, needs_accessible: false,
  date: '2026-11-25', start_time: '08:00', max_stops: 4, anchor: null, search_query_he: '', language: 'he',
}
const note = (code: ConditionNote['code']): ConditionNote => ({ code, severity: 'warning', detail: '' })
const check = (over: Partial<CheckInput>, notices = vi.fn(async () => [] as { locationId: number; content: string; date: string }[])) =>
  checkFinalPlan({ plan: day([stop(poi(1)), stop(poi(2))]), intent: INTENT, review: 'done', today: '2026-11-25', ...over }, { notices, hours: async () => new Map() })
const codes = (c: { unmet: { code: string }[] }) => c.unmet.map((u) => u.code)

afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers() })

describe('checkFinalPlan', () => {
  it('a day that fits only says that hours and closures were not checked', async () => {
    const c = await check({})
    expect(c.reviewed).toBe(true)
    expect(codes(c)).toEqual(['hours_closures'])
    expect(unmetWarnings(c)).toEqual([])
  })

  it('reports each unmet requirement with what, why and a real alternative', async () => {
    const c = await check({
      plan: day([stop(poi(1, { difficulty: 'מאתגר', distanceKm: 80 })), stop(poi(2), { driveMinutesFromPrev: 55 })]),
      intent: { ...INTENT, needs_water: true, needs_shade: true, needs_accessible: true, difficulty: 'easy', anchor: { name: 'צפת', lat: 32.9, lng: 35.5 }, end_time: '10:30', asked: { stops: 4, date: '2026-11-01' } },
      alternatives: [{ place: poi(9, { name: 'עין מים', hasWater: true }), kind: 'spare', codes: [] }],
    })
    expect(codes(c)).toEqual(expect.arrayContaining(['missing_water', 'missing_shade', 'not_accessible', 'too_hard', 'far_from_anchor', 'long_leg', 'past_end_time', 'fewer_stops', 'date_changed']))
    for (const u of c.unmet) for (const text of [u.what, u.why, u.suggestion]) expect(text).not.toBe('')
    expect(c.unmet.find((u) => u.code === 'missing_water')!.suggestion).toContain('עין מים')
    expect(c.unmet.find((u) => u.code === 'too_hard')).toMatchObject({ placeIds: [1], kind: 'request' })
    expect(unmetWarnings(c).length).toBeGreaterThan(8)
  })

  it('reports weather warnings, and says when there was no forecast', async () => {
    const wet = await check({ plan: day([stop(poi(1), { conditions: [note('rain')] }), stop(poi(2), { conditions: [note('rain')] })]) })
    expect(wet.unmet[0]).toMatchObject({ code: 'weather_rain', kind: 'safety', placeIds: [1, 2] })
    const far = await check({ plan: day([stop(poi(1), { conditions: [note('no_forecast')] })]), intent: { ...INTENT, date: '2027-02-01' } })
    expect(far.unmet.find((u) => u.code === 'no_forecast')!.why).toContain('שבועיים')
  })

  it('warns about a recent danger or closure report, as unverified', async () => {
    const c = await check({}, vi.fn(async () => [{ locationId: 2, content: 'השביל סגור', date: '2026-11-20' }]))
    expect(c.unmet[0]).toMatchObject({ code: 'danger_report', kind: 'safety', placeIds: [2] })
    expect(c.unmet[0].why).toContain('השביל סגור')
    expect(c.unmet[0].why).toContain('לא אומת')
  })

  it('says so when the reports could not be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const c = await check({}, vi.fn(async () => { throw new Error('db down') }))
    expect(c.unmet.at(-1)!.why).toContain('דיווחי המטיילים לא היו זמינים')
  })

  it("adds the reviewer's own findings, and a clear warning when it could not run", async () => {
    const c = await check({ result: { unmet: [{ what: 'ביקשתם מקום לכלבים', why: 'אין מידע', suggestion: 'בדקו מראש' }], unappliedRemovals: [1] } })
    expect(codes(c)).toEqual(['review', 'review_doubt', 'hours_closures'])
    const failed = await check({ review: 'failed' })
    expect(failed.reviewed).toBe(false)
    expect(failed.unmet[0]).toMatchObject({ code: 'not_reviewed', kind: 'request' })
  })

  it('reads only recent danger and closure reports of the given places', async () => {
    vi.mocked(rawDb.query).mockResolvedValue({ rows: [{ location_id: 1, content: 'x', created_at: '2026-11-20T10:00:00Z' }] } as never)
    expect(await fetchPlaceNotices([1])).toEqual([{ locationId: 1, content: 'x', date: '2026-11-20' }])
    expect(vi.mocked(rawDb.query).mock.calls[0][1]).toEqual([[1], 14])
  })
})

describe('opening hours', () => {
  // 2026-11-25 is a Wednesday (day 3).
  const saved = { periods: [{ open: { day: 3, hour: 8 }, close: { day: 3, hour: 10, minute: 30 } }] }
  it('warns when a stop is closed for part of the visit, and names the places with no hours', async () => {
    const c = await checkFinalPlan(
      { plan: day([stop(poi(1)), stop(poi(2))]), intent: INTENT, review: 'done', today: '2026-11-25' },
      { notices: async () => [], hours: async () => new Map([[1, saved]]) },
    )
    expect(c.unmet[0]).toMatchObject({ code: 'closed', kind: 'safety', placeIds: [1] })
    expect(c.unmet[0].why).toContain('08:00–10:30')
    expect(c.unmet.at(-1)!.what).toContain('מקום 2')
    expect(c.unmet.at(-1)!.what).not.toContain('מקום 1')
  })
  it('reads open days, closed days, always open and hours past midnight', () => {
    const h = 60
    expect(openDuring(saved, '2026-11-25', 8 * h, 10 * h)).toEqual({ open: true, hours: '08:00–10:30' })
    expect(openDuring(saved, '2026-11-26', 8 * h, 10 * h)).toEqual({ open: false, hours: '' })
    expect(openDuring({ periods: [{ open: { day: 0 } }] }, '2026-11-26', 0, 5)?.open).toBe(true)
    const late = { periods: [{ open: { day: 6, hour: 20 }, close: { day: 0, hour: 2 } }] }
    expect(openDuring(late, '2026-11-22', h, 2 * h)?.open).toBe(true) // Sunday 01:00
    expect(openDuring(null, '2026-11-26', 0, 5)).toBeNull()
  })
})

describe('reviewWithRetry', () => {
  const input = {
    query: 'q', intent: { ...INTENT, needs_water: true }, plan: day([stop(poi(1)), stop(poi(2))]), pool: [], today: '2026-11-25',
    conditions: { date: '2026-11-25', forecastAvailable: true, approved: [], approvedSpares: [], rejected: [], sunrise: null, sunset: null },
  }
  const submit = (over: object) => ({ content: [{ type: 'tool_use', id: 'r', name: 'submit_review', input: { verdict: 'approve', remove_ids: [], add_ids: [], notes: '', unmet: [], ...over } }], stop_reason: 'tool_use', usage: { input_tokens: 1, output_tokens: 1 } })
  const run = (create: unknown, deadline = Date.now() + 60_000) => reviewWithRetry(input, { client: { messages: { create } } as never, model: 'm' }, deadline)

  it('tries again after a failure', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const create = vi.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValue(submit({ unmet: [{ what: 'א', why: 'ב', suggestion: 'ג' }] }))
    const r = await run(create)
    expect(create).toHaveBeenCalledTimes(2)
    expect(r).toMatchObject({ verdict: 'approve', unmet: [{ what: 'א', why: 'ב', suggestion: 'ג' }] })
    expect(reviewDetail(r)).not.toContain('אישרתי')
  })

  it('after two failures keeps the fixed checks, and never counts a broken answer as an approval', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const create = vi.fn().mockResolvedValue(submit({ verdict: 'looks good' }))
    const r = await run(create)
    expect(create).toHaveBeenCalledTimes(2)
    expect(r.verdict).toBe('skipped')
    expect(r.issuesAfter.map((i) => i.code)).toContain('missing_water')
  })

  it('gives up on a review that hangs, and does not start one without time', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.useFakeTimers()
    const create = vi.fn(() => new Promise(() => {}))
    const pending = run(create, Date.now() + 40_000)
    await vi.advanceTimersByTimeAsync(41_000)
    expect((await pending).verdict).toBe('skipped')
    expect(create).toHaveBeenCalledTimes(2)
    await run(create, Date.now() + 1000)
    expect(create).toHaveBeenCalledTimes(2)
  })
})

describe('normalizeIntent', () => {
  it('remembers a past date and the number of stops asked for', () => {
    const raw = { ...INTENT, date: '2026-11-01', start_time: null, max_stops: 12 }
    expect(normalizeIntent(raw, 'q', '2026-11-25')).toMatchObject({ date: '2026-11-25', max_stops: 8, asked: { date: '2026-11-01', stops: 12 } })
  })
})
