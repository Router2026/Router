/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/db/raw-client', () => ({ rawDb: { query: vi.fn(async () => ({ rows: [] })) } }))
vi.mock('@/lib/trip-bucket/mapbox-matrix', () => ({ fetchMapboxMatrix: vi.fn(async () => null) }))

import type { DayWeather } from './conditions-agent'
import type { FoundPlace } from './resolve-place'
import { mustKey, settle, toIntent, understand, wasRejected, type UnderstandDeps, type Understanding } from './understanding'

const NOW = new Date('2026-12-25T06:00:00Z') // Friday morning
const ID = '3f0e4c1e-7a53-4d0b-8f54-0f6c8a5c1a11'
const mild: DayWeather = { tempMaxC: 20, tempMinC: 10, precipMm: 0, precipProb: 0, gustsKmh: 15, prevPrecipMm: 0, sunrise: '06:35', sunset: '16:42', weatherCode: 1 }
const found = (name: string, over: Partial<FoundPlace> = {}): FoundPlace => ({ name, lat: 33.0, lng: 35.6, locationId: 40, category: 'מעיין', detail: 'גליל עליון', ...over })
const row = (id: number, name: string, over = {}) => ({ id, name, category: 'מעיין', region_name: 'גליל עליון', latitude: 33.0, longitude: 35.6, duration_minutes: 60, difficulty: 'קל', has_water: true, has_shade: true, accessible: true, description: '', main_image: null, ...over })
const near = (id: number, name: string) => ({ id, name, category: 'יער', regionName: null, lat: 33.02 + (id - 71) / 50, lng: 35.6, durationMinutes: 60, difficulty: 'קל', hasWater: false, hasShade: true, accessible: true, rating: 4, description: '', mainImage: null, sources: [] })

const deps = (over: Partial<UnderstandDeps> = {}): UnderstandDeps => ({
  now: NOW, useModel: false,
  resolve: async (name) => ({ found: found(name), others: [] }), geocode: async () => null,
  load: (async (id: number) => row(id, id === 40 ? "עין ג'ונס" : `מקום ${id}`)) as any,
  fetchWeather: async (pts) => pts.map(() => mild), notices: async () => [], hours: async () => new Map(), around: (async () => [near(71, 'חורשה'), near(72, 'יער')]) as any,
  lastStart: async () => null, ...over,
})
const say = (message: string, current: Understanding | null = null, over: Partial<UnderstandDeps> = {}) => understand(current, { message }, ID, deps(over))
const press = (value: string, current: Understanding, over: Partial<UnderstandDeps> = {}) => understand(current, { answer: { value, label: '' } }, ID, deps(over))

beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}) })

describe('the conversation before the plan', () => {
  it('takes a named entrance as a hard stop and a return hour as a hard end, and says both back', async () => {
    const r = await say("מסלול באזור עין ג'ונס עם כניסה לעין ג'ונס, לחזור עד 18:00")
    expect(r.items.find((i) => i.kind === 'must')?.text).toContain("עין ג'ונס")
    expect(r.recap).toContain('18:00')
    expect(r.ready).toBe(true)
    const intent = toIntent(r.understanding, await settle(r.understanding, deps()))
    expect(intent.constraints!.must).toMatchObject([{ place: { id: 40 } }])
    expect(intent.end_time).toBe('18:00')
  })

  it('asks for an area when there is none, with buttons, and the button fills it in', async () => {
    const r = await say('בא לי לטייל')
    expect(r.ready).toBe(false)
    expect(r.question?.id).toBe('area')
    const next = await press('area:north', r.understanding)
    expect(next.understanding.reading.regions).toContain('galil_u')
    expect(next.ready).toBe(true)
  })

  it('asks at most two questions, and never one that was answered', async () => {
    let r = await say('בא לי לטייל')
    const asked = [r.question!.id]
    for (const a of ['area:north', 'return:16:00', 'start:any', 'start:any']) { r = await press(a, r.understanding); if (r.question) asked.push(r.question.id) }
    expect(new Set(asked).size).toBe(asked.length)
    expect(asked.length).toBeLessThanOrEqual(2)
  })

  it('stops on a place that does not exist, offers real ones nearby, and the user decides', async () => {
    const none = { resolve: async (name: string) => ({ found: name.includes('בלופ') ? null : found(name), others: [] }) }
    const r = await say('טיול באזור צפת עם כניסה לעין בלופ', null, none)
    const issue = r.issues.find((i) => i.id.startsWith('missing:'))!
    expect(r.ready).toBe(false)
    expect(issue.message).toContain('עין בלופ')
    expect(issue.options.map((o) => o.value)).toEqual([expect.stringMatching(/^swap:.*:71$/), expect.stringMatching(/^swap:.*:72$/), expect.stringMatching(/^drop:/)])
    const swapped = await press(issue.options[0].value, r.understanding, none)
    expect(swapped.ready).toBe(true)
    expect(swapped.items.find((i) => i.kind === 'must')?.text).toContain('מקום 71')
  })

  it('a reported danger or a closed day at the wanted place waits for a decision; "keep" is remembered', async () => {
    const closed = { hours: async () => new Map([[40, { periods: [{ open: { day: 0, hour: 9 }, close: { day: 0, hour: 16 } }] }]]) }
    const r = await say("להיכנס לעין ג'ונס היום", null, closed)
    const issue = r.issues.find((i) => i.id.startsWith('closed:'))!
    expect(issue).toMatchObject({ blocking: true })
    expect((await press(`keep:${issue.id}`, r.understanding, closed)).ready).toBe(true)

    const danger = { notices: async () => [{ locationId: 40, content: 'המים מזוהמים', date: '2026-12-24', danger: true }] }
    expect((await say("להיכנס לעין ג'ונס", null, danger)).issues[0]).toMatchObject({ blocking: true, message: expect.stringContaining('המים מזוהמים') })
  })

  it('a refused place becomes "avoid" and is never offered to the planner again', async () => {
    const r = await say("להיכנס לעין ג'ונס ליד צפת")
    const key = mustKey(r.understanding.reading.places.find((p) => p.role === 'must')!.name)
    const next = (await press(`drop:${key}`, r.understanding)).understanding
    expect(next.reading.places.some((p) => p.role === 'must')).toBe(false)
    expect(wasRejected(next, { id: 40, name: "עין ג'ונס" })).toBe(true)
  })

  it('a source that fails does not stop the conversation', async () => {
    const down = async () => { throw new Error('down') }
    const r = await say("להיכנס לעין ג'ונס ולחזור עד 18:00", null, { notices: down, hours: down, fetchWeather: down })
    expect(r.ready).toBe(true)
    expect(r.weather).toBeNull()
  })
})
