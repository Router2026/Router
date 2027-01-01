import { describe, expect, it, vi } from 'vitest'
import type { DayWeather } from './conditions-agent'
import { checkTripDay, type SavedRoute, type TripDayDeps } from './trip-day-check'

const mild: DayWeather = { tempMaxC: 20, tempMinC: 10, precipMm: 0, precipProb: 0, gustsKmh: 15, prevPrecipMm: 0, sunrise: '06:35', sunset: '16:42', weatherCode: 1 }
const DATE = '2026-12-27' // Sunday
const route = (over: Partial<SavedRoute> = {}): SavedRoute => ({
  created_at: '2026-12-24T10:00:00Z', conditions: { date: DATE, warnings: [] },
  stops: [{ location_id: 1, poi_name: 'עין גדי', arrival_time: '10:00', duration_minutes: 60, latitude: 31.46, longitude: 35.39, category: 'נחל' }, { location_id: null, poi_name: 'סבתא', arrival_time: '12:00', latitude: 32, longitude: 35, category: null }], ...over,
})
const deps = (over: TripDayDeps = {}): TripDayDeps => ({ now: new Date('2026-12-26T08:00:00Z'), notices: async () => [], hours: async () => new Map(), facts: async () => new Map(), fetchWeather: async (p) => p.map(() => mild), ...over })

describe('checkTripDay', () => {
  it('says nothing when nothing changed', async () => {
    expect(await checkTripDay(route(), DATE, deps())).toEqual({ date: DATE, alerts: [], weatherChecked: true })
  })

  it('reports a closure since the planning, not one the plan already showed', async () => {
    const notice = (date: string) => ({ notices: async () => [{ locationId: 1, content: 'השביל סגור', date, danger: true }] })
    expect((await checkTripDay(route(), DATE, deps(notice('2026-12-25')))).alerts).toMatchObject([{ kind: 'report', locationId: 1 }])
    expect((await checkTripDay(route(), DATE, deps(notice('2026-12-20')))).alerts).toEqual([])
  })

  it('reports a stop that is closed at its hour', async () => {
    const hours = async () => new Map([[1, { periods: [{ open: { day: 0, hour: 12 }, close: { day: 0, hour: 16 } }] }]])
    expect((await checkTripDay(route(), DATE, deps({ hours }))).alerts[0]).toMatchObject({ kind: 'closed', message: expect.stringContaining('12:00–16:00') })
  })

  it('reports worse weather once, and not what the plan said already', async () => {
    const wet = { fetchWeather: async (p: unknown[]) => p.map(() => ({ ...mild, precipMm: 30, precipProb: 90 })) }
    const [first] = (await checkTripDay(route({ stops: [route().stops[0]] }), DATE, deps(wet))).alerts
    expect(first.kind).toBe('weather')
    const labels = first.message.split(': ')[1].split(',').slice(0, -1).join(' ')
    expect((await checkTripDay(route({ stops: [route().stops[0]], conditions: { date: DATE, warnings: [`עין גדי: ${labels}`] } }), DATE, deps(wet))).alerts).toEqual([])
  })

  it('a forecast that does not answer is said, not guessed', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await checkTripDay(route(), DATE, deps({ fetchWeather: async () => { throw new Error('down') } }))).toMatchObject({ alerts: [], weatherChecked: false })
  })
})
