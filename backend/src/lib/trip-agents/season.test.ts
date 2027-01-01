import { describe, expect, it, vi } from 'vitest'
vi.mock('@/lib/db/raw-client', () => ({ rawDb: { query: vi.fn() } }))
import { runConditionsAgent } from './conditions-agent'
import type { TripIntent } from './intent-agent'
import { NOBODY, suitPeople } from './people'
import { stopReasons } from './reasons'
import { isColdWater, needsColdNote, withoutBathing, withoutColdWater } from './season'
import { runSummaryAgent } from './summary-agent'
import type { DayPlan } from './planner-agent'
import type { PoiCandidate } from './types'

const WINTER = '2027-01-02'
const SUMMER = '2027-07-02'
const poi = (id: number, category: string, over: Partial<PoiCandidate> = {}): PoiCandidate => ({
  id, name: `מקום ${id}`, category, regionName: null, lat: 32.5 + id / 50, lng: 35.1, durationMinutes: 60, difficulty: null, hasWater: false, hasShade: false, accessible: false,
  rating: null, description: '', mainImage: null, sources: [], ...over,
})
const intent = (over: Partial<TripIntent> = {}) => ({ date: WINTER, max_stops: 3, styles: ['nature'], difficulty: 'any', needs_water: false, language: 'he', people: NOBODY, ...over }) as unknown as TripIntent
const places = [poi(1, 'מעיין', { hasWater: true }), poi(2, 'מים'), poi(3, 'נחל', { hasWater: true }), poi(4, 'יער'), poi(5, 'שמורת טבע', { hasWater: true }), poi(6, 'נחל'), poi(7, 'חוף')]
const ids = (ps: PoiCandidate[]) => ps.map((p) => p.id)

describe('springs and pools in winter', () => {
  it('are not picked, and everything else is', () => {
    expect(ids(suitPeople(places, intent()))).toEqual([4, 5, 6, 7])
  })
  it('are picked in summer, and in winter when the user asked for water', () => {
    expect(suitPeople(places, intent({ date: SUMMER }))).toHaveLength(7)
    expect(suitPeople(places, intent({ needs_water: true }))).toHaveLength(7)
    expect(suitPeople(places, intent({ styles: ['water'] }))).toHaveLength(7)
  })
  it('stay in the backup planner when too little else is left', () => {
    expect(withoutColdWater(places, intent(), 4)).toHaveLength(4)
    expect(withoutColdWater(places, intent(), 5)).toHaveLength(7)
  })
  it('the season is November to March, and a hot spring is fine in it', () => {
    expect(['10-31', '11-01', '12-15', '03-31', '04-01'].map((d) => isColdWater(places[0], `2026-${d}`))).toEqual([false, true, true, true, false])
    expect(needsColdNote({ name: 'חמי מזור', category: 'מעיין' }, WINTER)).toBe(false)
  })
  it('one the user insisted on stays, with a warning not to go in', async () => {
    const constraints = { pinned: [], must: [{ key: 'm', place: places[0], minutes: null }], minStops: 1, maxStops: 3 }
    const codes = async (date: string) => (await runConditionsAgent(intent({ date, constraints } as never), [], [], { today: date, fetchWeather: async (p) => p.map(() => null) })).pinned![0]
    const winter = await codes(WINTER)
    expect(winter.rejected).toBe(false)
    expect(winter.notes.map((n) => n.code)).toContain('cold_water')
    expect((await codes(SUMMER)).notes.map((n) => n.code)).not.toContain('cold_water')
  })
})

describe('what is said about water in winter', () => {
  const plan = (place: PoiCandidate, cold = true) => ({
    stops: [{ place, slot: 'midday', arrivalTime: '12:00', departureTime: '13:00', visitMinutes: 60, driveMinutesFromPrev: 30, waitMinutes: 0, conditions: cold ? [{ code: 'cold_water', severity: 'warning', detail: '' }] : [] }],
    sunset: '16:45', orderStrategy: 'time_of_day', startTime: '12:00', endTime: '13:00', totalDriveMinutes: 30, dropped: [],
  }) as unknown as DayPlan

  it('no sentence sends people into the water, but a warning stays', () => {
    const p = plan(places[0])
    expect(withoutBathing('נעלי מים יעזרו לילדים בזמן המשחק במים. כדאי להביא כובע.', p, WINTER)).toBe('כדאי להביא כובע.')
    expect(withoutBathing('אפשר לטבול במעיין.', p, WINTER)).toBe('')
    expect(withoutBathing('אפשר לטבול במקום.', p, WINTER)).toBe('')
    expect(withoutBathing('מתאים למשפחות, מגבעה לגבעה.', p, WINTER)).toContain('למשפחות')
    expect(withoutBathing('נהנים מהנוף, ולא להיכנס למים.', p, WINTER)).toContain('להיכנס')
    expect(withoutBathing('כדאי להביא כובע ומים.', p, WINTER)).toBe('כדאי להביא כובע ומים.')
    expect(withoutBathing('אפשר לטבול במעיין.', p, SUMMER)).toBe('אפשר לטבול במעיין.')
  })
  it('the reason is a visit beside the water', () => {
    expect(stopReasons(plan(places[0]), false, WINTER)[0]).toContain('בלי להיכנס')
    expect(stopReasons(plan(places[4], false), false, WINTER)[0]).not.toContain('מים')
    expect(stopReasons(plan(places[3], false), false, WINTER)[0]).not.toMatch(/חום|חמות|מוצל/)
    expect(stopReasons(plan(places[0], false), false, SUMMER)[0]).toContain('מים')
  })
  it('a bathing tip from the model is replaced, and the prompt says it is winter', async () => {
    const parse = vi.fn().mockResolvedValue({
      stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 },
      parsed_output: { title: 'יום', overview: 'תכננתי לך יום ירוק. נטבול במעיין.', why_this_route: 'קרוב.', stop_tips: [{ id: 1, tip: 'כדאי להביא נעלי מים ובגד ים.' }], conditions_note: null },
    })
    const out = await runSummaryAgent('', intent(), plan(places[0]), { client: { messages: { parse } } as never, model: 'm' })
    expect(out.tips[1]).toContain('המים קרים')
    expect(out.overview).not.toContain('נטבול')
    const prompt = parse.mock.calls[0][0].messages[0].content
    expect(prompt).toContain('WINTER')
    expect(prompt).not.toContain('water shoes for water sites')
  })
})
