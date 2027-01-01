import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/db/raw-client', () => ({ rawDb: { query: vi.fn() } }))
vi.mock('@/lib/trip-bucket/mapbox-matrix', () => ({ fetchMapboxMatrix: vi.fn(async () => null) }))

import { parseRouteRequest, type ParsedRouteRequest } from '@/lib/ai-route/http'
import { parseTime } from '@/lib/ai-route/sequence'
import { assessPlaceStrict, weatherFit, type AssessedPlace, type DayWeather } from './conditions-agent'
import { planConstrainedBackup } from './constrained-backup'
import { constraintProblems, findPinConflicts, PinConflictError, type DayConstraints, type PinnedStop } from './day-constraints'
import { resolveConstraints } from './day-request'
import { checkDayWeather } from './day-weather'
import { runPlannerAgent, type DayPlan } from './planner-agent'
import { runReviewAgent } from './review-agent'
import { applyTweak } from './tweaks'
import type { PoiCandidate } from './types'
import { wizardIntent } from './wizard'

const NOW = new Date('2026-12-25T06:00:00Z')
const KIRYAT_ATA = { lat: 32.806, lng: 35.106 }
const WINERY = { lat: 32.72, lng: 35.13 }

function poi(id: number, over: Partial<PoiCandidate> = {}): PoiCandidate {
  return {
    id, name: `p${id}`, category: 'אתר היסטורי', regionName: null, lat: 32.75, lng: 35.1, durationMinutes: 60,
    difficulty: 'קל', hasWater: false, hasShade: false, accessible: false, rating: 4.5, description: '', mainImage: null, sources: ['postgis'], ...over,
  }
}
const ok = (p: PoiCandidate): AssessedPlace => ({ place: p, weather: null, notes: [], rejected: false })
const pin = (key: string, start: string, minutes: number, over: Partial<PoiCandidate> = {}): PinnedStop =>
  ({ key, start, minutes, place: poi(-1, { name: `pin ${key}`, ...WINERY, ...over }) })
const rules = (over: Partial<DayConstraints> = {}): DayConstraints =>
  ({ pinned: [], minStops: 4, maxStops: 4, destination: null, originLabel: null, ...over })
const mild = (over: Partial<DayWeather> = {}): DayWeather =>
  ({ tempMaxC: 20, tempMinC: 10, precipMm: 0, precipProb: 0, gustsKmh: 15, prevPrecipMm: 0, sunrise: '06:35', sunset: '16:42', weatherCode: 1, ...over })

/** ~15 places scattered around the Carmel and the valley. */
const AREA = Array.from({ length: 15 }, (_, i) => poi(i + 1, {
  lat: 32.66 + (i % 5) * 0.035, lng: 35.02 + Math.floor(i / 5) * 0.06,
  category: ['אתר היסטורי', 'יער', 'מצפה', 'שמורת טבע', 'מעיין'][i % 5], durationMinutes: [60, 60, 30, 90, 60][i % 5],
}))

const plan = (c: DayConstraints, places = AREA, over: object = {}): Promise<DayPlan> =>
  runPlannerAgent({ intent: { start_time: '08:00', end_time: '17:00', max_stops: c.maxStops, origin: KIRYAT_ATA, constraints: c, ...over }, places: places.map(ok), sunset: '16:42' })
const problems = (p: DayPlan, c: DayConstraints) => constraintProblems(
  p.stops.map((s) => ({ id: s.place.id, arrival: s.arrivalTime, departure: s.departureTime, minutes: s.visitMinutes, drive: s.driveMinutesFromPrev })), c, !!p.shortfall)

describe('the day around a pinned stop', () => {
  const home = { ...KIRYAT_ATA, label: 'קרית אתא' }

  it('Kiryat Ata at 08:00, a winery pinned at 12:00 for an hour, 4 stops, and back', async () => {
    const c = rules({ pinned: [pin('w', '12:00', 60)], destination: home, originLabel: 'קרית אתא' })
    const p = await plan(c)
    expect(problems(p, c)).toEqual([])
    expect(p.stops).toHaveLength(4)
    const w = p.stops.find((s) => s.pinnedKey === 'w')!
    expect([w.arrivalTime, w.departureTime, w.visitMinutes]).toEqual(['12:00', '13:00', 60])
    expect(p.stops.indexOf(w)).toBeGreaterThan(0) // the morning is used
    expect(p.departure).toMatchObject({ label: 'קרית אתא', time: '08:00' })
    expect(p.stops[0].driveMinutesFromPrev).toBeGreaterThan(0)
    expect(p.arrivalHome!.driveMinutes).toBeGreaterThan(0)
    expect(parseTime(p.arrivalHome!.time)).toBe(parseTime(p.stops.at(-1)!.departureTime) + p.arrivalHome!.driveMinutes)
    expect(parseTime(p.endTime)).toBeLessThanOrEqual(parseTime('17:00'))
  })

  it('keeps several pins, and never lists a pinned place twice', async () => {
    const c = rules({ minStops: 3, maxStops: 5, pinned: [pin('b', '14:00', 45, AREA[1]), pin('a', '10:00', 30, AREA[6])] })
    const p = await plan(c)
    expect(problems(p, c)).toEqual([])
    expect(p.stops.filter((s) => s.pinnedKey).map((s) => s.pinnedKey)).toEqual(['a', 'b'])
    expect(new Set(p.stops.map((s) => s.place.id)).size).toBe(p.stops.length)
  })

  it('finds the pinned day for every hour it is possible at', async () => {
    for (let h = 9; h <= 15; h++) {
      const c = rules({ minStops: 2, maxStops: 5, pinned: [pin('w', `${String(h).padStart(2, '0')}:15`, 50)], destination: home })
      const p = await plan(c)
      expect(problems(p, c)).toEqual([])
      expect(p.stops.length).toBeGreaterThanOrEqual(2)
    }
  })
})

describe('number of stops', () => {
  it.each([[2, 2], [3, 3], [3, 5], [5, 5]])('gives %i-%i stops', async (minStops, maxStops) => {
    const p = await plan(rules({ minStops, maxStops }))
    expect(p.shortfall).toBeUndefined()
    expect(p.stops.length).toBeGreaterThanOrEqual(minStops)
    expect(p.stops.length).toBeLessThanOrEqual(maxStops)
  })

  it('says why when the number is impossible, with a change that really works', async () => {
    const c = rules({ minStops: 5, maxStops: 5 })
    const p = await plan(c, AREA, { end_time: '11:00' })
    expect(p.stops.length).toBeLessThan(5)
    expect(p.shortfall).toMatchObject({ min: 5, max: 5, actual: p.stops.length })
    const end = /לסיים ב-(\d\d:\d\d)/.exec(p.shortfall!.message)
    if (end) expect((await plan(c, AREA, { end_time: end[1] })).stops).toHaveLength(5)
    expect(problems({ ...p, shortfall: undefined }, c)).toHaveLength(1)
  })

  it('says so when there are too few places', async () => {
    const p = await plan(rules(), AREA.slice(0, 2))
    expect(p.shortfall!.message).toContain('אין מספיק מקומות')
  })

  it('the "shorter" tweak lowers the number but never below the pins', () => {
    const intent = { max_stops: 2, constraints: rules({ minStops: 2, maxStops: 2, pinned: [pin('a', '10:00', 30), pin('b', '12:00', 30)] }) }
    expect(applyTweak(intent as never, 'shorter').max_stops).toBe(2)
    expect(applyTweak({ max_stops: 4, constraints: rules() } as never, 'shorter').constraints).toMatchObject({ minStops: 3, maxStops: 3 })
  })
})

describe('impossible pins', () => {
  const day = { dayStart: '08:00', dayEnd: '17:00', origin: KIRYAT_ATA }
  const codes = (pinned: PinnedStop[], over: Partial<DayConstraints> = {}) => findPinConflicts(rules({ pinned, ...over }), day).map((c) => c.code)
  const EILAT = { id: -2, lat: 29.55, lng: 34.95 }

  it('names each clash, and is silent when the pins work', () => {
    expect(codes([pin('a', '12:00', 60)])).toEqual([])
    expect(codes([pin('a', '12:00', 60), pin('b', '12:30', 60, { id: -2 })])).toEqual(['overlap'])
    expect(codes([pin('a', '12:00', 60), pin('b', '13:10', 60, EILAT)])).toEqual(['no_travel_time'])
    expect(codes([pin('a', '08:05', 60)])).toEqual(['too_far_from_start'])
    expect(codes([pin('a', '07:00', 60)])).toEqual(['outside_day'])
    expect(codes([pin('a', '16:00', 55)], { destination: { ...KIRYAT_ATA, label: 'הבית' } })).toEqual(['too_late_to_return'])
    expect(codes([pin('a', '10:00', 30), pin('b', '12:00', 30)])).toEqual(['duplicate'])
    expect(codes([pin('a', '10:00', 30), pin('b', '12:00', 30, { id: -2 })], { maxStops: 1 })).toEqual(['too_many_pinned'])
  })

  it('the planner refuses instead of moving a pin', async () => {
    await expect(plan(rules({ pinned: [pin('a', '12:00', 60), pin('b', '12:30', 60, { id: -2 })] }))).rejects.toBeInstanceOf(PinConflictError)
  })
})

describe('constraintProblems', () => {
  const c = rules({ minStops: 1, pinned: [pin('w', '12:00', 60)] })
  const s = (over = {}) => ({ id: -1, arrival: '12:00', departure: '13:00', minutes: 60, drive: 0, ...over })
  it('catches a moved, shortened or missing pin and an impossible drive', () => {
    expect(constraintProblems([s()], c, false)).toEqual([])
    expect(constraintProblems([s({ arrival: '12:15', departure: '13:15' })], c, false)).toHaveLength(1)
    expect(constraintProblems([s({ minutes: 45, departure: '12:45' })], c, false)).toHaveLength(1)
    expect(constraintProblems([s({ id: 5 })], c, false)).toHaveLength(1)
    expect(constraintProblems([s(), { id: 2, arrival: '13:05', departure: '14:00', minutes: 55, drive: 20 }], c, false)).toHaveLength(1)
  })
})

describe('stricter weather rules', () => {
  const code = (p: Partial<PoiCandidate>, w: Partial<DayWeather>) => assessPlaceStrict(poi(1, p), mild(w)).filter((n) => n.severity === 'reject').map((n) => n.code)

  it('rain rules out springs and streams, not a historic site', () => {
    expect(code({ category: 'מעיין' }, { precipMm: 6 })).toEqual(['rain_water_site'])
    expect(code({ category: 'נחל' }, { precipProb: 70 })).toEqual(['rain_water_site'])
    expect(code({ category: 'אתר היסטורי' }, { precipMm: 6 })).toEqual([])
  })
  it('strong wind rules out lookouts and beaches; a thunderstorm every exposed place', () => {
    expect(code({ category: 'מצפה' }, { gustsKmh: 70 })).toEqual(['wind_exposed'])
    expect(code({ category: 'חוף' }, { gustsKmh: 70 })).toEqual(['wind_exposed'])
    expect(code({ category: 'מסלול' }, { weatherCode: 95 })).toEqual(['storm'])
  })
  it('heavy heat rules out long walks without shade', () => {
    expect(code({ category: 'מסלול', durationMinutes: 180 }, { tempMaxC: 36 })).toEqual(['extreme_heat_exposed'])
    expect(code({ category: 'מסלול', durationMinutes: 180, hasShade: true }, { tempMaxC: 36 })).toEqual([])
    expect(code({ category: 'מסלול', durationMinutes: 45 }, { tempMaxC: 36 })).toEqual([])
  })
  it('puts shade and water first in the heat, sheltered places first in the rain', () => {
    const hot = mild({ tempMaxC: 34 })
    expect(weatherFit(poi(1, { category: 'יער' }), hot)).toBeGreaterThan(weatherFit(poi(1, { category: 'מסלול' }), hot))
    const wet = mild({ precipProb: 55 })
    expect(weatherFit(poi(1), wet)).toBeGreaterThan(weatherFit(poi(1, { category: 'מסלול' }), wet))
    expect(weatherFit(poi(1, { category: 'מסלול' }), mild())).toBe(0)
  })
})

describe('checkDayWeather', () => {
  const area = { lat: 32.75, lng: 35.1 }
  const spring = pin('s', '12:00', 60, { category: 'מעיין', name: 'עין' })

  it('gives the forecast with advice, and warns about a pinned spring in the rain', async () => {
    const r = await checkDayWeather(area, '2026-12-26', [spring], { today: '2026-12-25', fetchWeather: async (ps) => ps.map(() => mild({ precipMm: 8, precipProb: 80 })) })
    expect(r.weather).toMatchObject({ available: true, tempMaxC: 20, rainMm: 8 })
    expect(r.weather.advice).toContain('גשום')
    expect(r.pinRisks).toMatchObject([{ key: 's', codes: ['rain_water_site'] }])
  })
  it('makes nothing up when the date is too far or the source fails', async () => {
    const fetchWeather = vi.fn(async () => { throw new Error('down') })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect((await checkDayWeather(area, '2027-03-01', [], { today: '2026-12-25', fetchWeather })).weather).toMatchObject({ available: false, reason: 'too_far', tempMaxC: null })
    expect(fetchWeather).not.toHaveBeenCalled()
    expect((await checkDayWeather(area, '2026-12-26', [], { today: '2026-12-25', fetchWeather })).weather).toMatchObject({ available: false, reason: 'failed', tempMaxC: null })
  })
})

describe('request → constraints → route', () => {
  const body = {
    region: 'כרמל', groupType: 'couple', styles: ['history'], startTime: '08:00', endTime: '17:00', date: '2026-12-26',
    userLocation: KIRYAT_ATA, startLabel: 'קרית אתא', endPoint: 'start', stopsRange: { min: 4, max: 4 },
    pinned: [{ key: 'w', name: 'יקב', ...WINERY, start: '12:00', minutes: 60 }],
  }
  const parse = (over = {}) => parseRouteRequest({ ...body, ...over })
  async function ready(over = {}): Promise<ParsedRouteRequest> {
    const r = parse(over)
    if (!r.ok) throw new Error(r.message)
    return { ...r.value, constraints: await resolveConstraints(r.value.rules!, async () => null) }
  }
  beforeEach(() => { vi.spyOn(console, 'info').mockImplementation(() => {}) })

  it('rejects bad rules', () => {
    expect(parse({ stopsRange: { min: 5, max: 3 } }).ok).toBe(false)
    expect(parse({ userLocation: null }).ok).toBe(false)
    expect(parse({ pinned: [{ ...body.pinned[0], lat: 48, lng: 2 }] }).ok).toBe(false)
    expect(parse({ pinned: [{ ...body.pinned[0], minutes: 0 }] }).ok).toBe(false)
  })

  it('takes a pinned place\'s facts from the DB, not from the client', async () => {
    const r = parse({ pinned: [{ ...body.pinned[0], locationId: 9, name: 'fake' }] })
    if (!r.ok) throw new Error(r.message)
    const c = await resolveConstraints(r.value.rules!, async () => ({ id: 9, name: 'עין אמיתי', category: 'מעיין', latitude: '32.7', longitude: '35.1', has_water: true }) as never)
    expect(c.pinned[0].place).toMatchObject({ id: 9, name: 'עין אמיתי', category: 'מעיין', lat: 32.7 })
  })

  it('the backup keeps the pin when it rains, warns about it, and leaves springs out', async () => {
    const input = await ready()
    input.constraints!.pinned[0].place.category = 'מעיין'
    const route = await planConstrainedBackup(input, { id: 1, name: 'כרמל', slug: 'carmel_emek' },
      { now: NOW, places: async () => AREA, fetchWeather: async (ps) => ps.map(() => mild({ precipMm: 7 })) })
    const w = route.stops.find((s) => s.pinned_key === 'w')!
    expect(w).toMatchObject({ arrival_time: '12:00', duration_minutes: 60, location_id: null })
    expect(route.stops).toHaveLength(4)
    expect(route.stops.filter((s) => !s.pinned_key).every((s) => s.category !== 'מעיין')).toBe(true)
    expect(route.plan!.pinRisks).toMatchObject([{ key: 'w' }])
    expect(route.plan!.departure!.label).toBe('קרית אתא')
    expect(route.plan!.arrivalHome!.label).toBe('קרית אתא')
  })

  it('the review model cannot remove a pinned stop', async () => {
    const input = await ready()
    const intent = wizardIntent(input, 'carmel_emek', NOW)
    const approved = AREA.map(ok)
    const pinned = input.constraints!.pinned.map((p) => ok(p.place))
    const first = await runPlannerAgent({ intent, places: approved, sunset: '16:42', pinned })
    const create = vi.fn(async () => ({
      stop_reason: 'tool_use', usage: { input_tokens: 1, output_tokens: 1 },
      content: [{ type: 'tool_use', id: 't', name: 'submit_review', input: { verdict: 'revise', remove_ids: first.stops.map((s) => s.place.id), add_ids: [15], notes: 'x' } }],
    }))
    const r = await runReviewAgent({
      query: 'q', intent, plan: first, pool: AREA, today: '2026-12-25',
      conditions: { date: '2026-12-26', forecastAvailable: false, approved, approvedSpares: [], rejected: [], pinned, sunrise: null, sunset: '16:42' },
    }, { client: { messages: { create } } as never, fetchWeather: async (ps) => ps.map(() => null) })
    expect(problems(r.plan, input.constraints!)).toEqual([])
    expect((create.mock.calls as unknown[][])[0][0]).toMatchObject({ messages: [{ content: expect.stringContaining('fixed_by_user') }] })
  })
})

describe('a day that can really be done', () => {
  const home = { ...KIRYAT_ATA, label: 'קרית אתא' }

  it('stops at what the hours hold: 5-7 asked in eight hours gives 5, with a break from noon on', async () => {
    const c = rules({ minStops: 5, maxStops: 7, destination: home })
    const p = await plan(c, AREA, { start_time: '08:00', end_time: '16:00', sunset: '19:00' })
    expect(problems(p, c)).toEqual([])
    expect(p.stops).toHaveLength(5)
    expect(p.stops.some((s) => s.waitMinutes >= 30 && s.arrivalTime >= '12:30')).toBe(true)
  })

  it('leaves room to spare in 3-5 stops over six hours', async () => {
    const p = await plan(rules({ minStops: 3, maxStops: 5 }), AREA, { start_time: '09:00', end_time: '15:00' })
    expect(p.stops).toHaveLength(4)
  })

  it('never cuts a visit under 45 minutes to fit more in: it says fewer stops fit', async () => {
    const c = rules({ minStops: 6, maxStops: 6, destination: home })
    const p = await plan(c, AREA, { start_time: '12:00', end_time: '16:30' })
    expect(p.stops.length).toBeLessThan(6)
    expect(p.shortfall!.message).toContain('ביקשת 6 עצירות')
    for (const s of p.stops) expect(s.visitMinutes).toBeGreaterThanOrEqual(s.place.category === 'מצפה' ? 20 : 45)
  })
})
