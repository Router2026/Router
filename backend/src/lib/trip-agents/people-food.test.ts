import { describe, expect, it, vi } from 'vitest'
vi.mock('@/lib/db/raw-client', () => ({ rawDb: { query: vi.fn() } }))
import { attempt } from './attempt'
import { opensOnSaturday, toFood } from './osm-food'
import { isAvoided, NOBODY, suitPeople } from './people'
import { sunTimes } from './sun'
import { withoutPrices } from './summary-agent'
import type { TripIntent } from './intent-agent'
import type { PoiCandidate } from './types'

const poi = (id: number, over: Partial<PoiCandidate> = {}): PoiCandidate => ({
  id, name: `p${id}`, category: 'יער', regionName: null, lat: 32.5 + id / 50, lng: 35.1, durationMinutes: 60, difficulty: 'קל', hasWater: false, hasShade: true, accessible: true,
  rating: 4, description: '', mainImage: null, sources: [], ...over,
})
const intent = (over: Partial<TripIntent>) => ({ date: '2026-06-01', max_stops: 2, styles: [], difficulty: 'any', people: NOBODY, ...over }) as unknown as TripIntent

describe('who is going', () => {
  it('small children never get a hard trail', () => {
    const out = suitPeople([poi(1, { difficulty: 'מאתגר' }), poi(2), poi(3)], intent({ people: { ...NOBODY, small_kids: true } }), 1)
    expect(out.map((p) => p.id)).not.toContain(1)
  })
  it('a refused place is out by its id, its name or its kind', () => {
    const avoid = { ids: [1], names: ['עין חמד'], categories: ['מצפה'] } as TripIntent['avoid']
    expect([{ id: 1, name: 'x' }, { id: 9, name: 'עין חמד' }, { id: 8, name: 'y', category: 'מצפה' }, { id: 7, name: 'z', category: 'יער' }].map((p) => isAvoided(p, avoid))).toEqual([true, true, true, false])
  })
})

describe('food from the map', () => {
  const el = (id: number, tags: Record<string, string>, lat = 32) => ({ type: 'node', id, lat, lon: 35, tags: { amenity: 'cafe', ...tags } }) as never
  it('kosher only takes places marked kosher, nearest first, and never one without a name', () => {
    const all = [el(1, { name: 'רחוק', 'diet:kosher': 'yes' }, 32.05), el(2, { name: 'קרוב', 'diet:kosher': 'yes' }), el(3, { name: 'לא ידוע' }), el(4, { 'diet:kosher': 'yes' })]
    expect(toFood(all, [{ lat: 32, lng: 35 }], true).map((p) => p.name)).toEqual(['קרוב', 'רחוק'])
  })
  it('knows from the hours whether a place opens on Shabbat', () => {
    expect(['Su-Th 08:00-22:00', 'Mo-Su 08:00-22:00', '24/7', 'Su-Fr 08:00-15:00; Sa off', ''].map(opensOnSaturday)).toEqual([false, true, true, false, false])
  })
})

it('sunset in the north is right to a few minutes, winter and summer', () => {
  const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3))
  expect(Math.abs(mins(sunTimes('2026-12-25', { lat: 32.8, lng: 35 }).sunset) - mins('16:40'))).toBeLessThanOrEqual(5)
  expect(Math.abs(mins(sunTimes('2026-06-21', { lat: 32.8, lng: 35 }).sunset) - mins('19:50'))).toBeLessThanOrEqual(5)
})

describe('attempt', () => {
  it('tries once more, then gives up; a hung call does not hang the plan', async () => {
    const flaky = vi.fn().mockRejectedValueOnce(new Error('x')).mockResolvedValue('ok')
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(await attempt('t', 500, flaky)).toBe('ok')
    const hung = vi.fn(() => new Promise(() => {}))
    await expect(attempt('t', 20, hung)).rejects.toThrow()
    expect(hung).toHaveBeenCalledTimes(2)
  })
})

it('never claims the day fits a budget: there are no prices in our data', () => {
  expect(withoutPrices('המסלול מתאים למשפחות. הוא גם נשאר בתקציב של 200 שקל ומסתיים לפני 18:00. יש בו מים.')).toBe('המסלול מתאים למשפחות. יש בו מים.')
})
