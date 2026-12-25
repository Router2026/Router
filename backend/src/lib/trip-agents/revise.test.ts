import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/db/raw-client', () => ({ rawDb: { query: vi.fn() } }))
vi.mock('@/lib/trip-bucket/mapbox-matrix', () => ({ fetchMapboxMatrix: vi.fn(async () => null) }))

import { parseRouteRequest, type ApiRoute, type ParsedRouteRequest } from '@/lib/ai-route/http'
import type { DayWeather } from './conditions-agent'
import { planConstrainedBackup } from './constrained-backup'
import { EditConflictError } from './day-scheduler'
import { resolveConstraints } from './day-request'
import { ReviseSchema, reviseRoute, stayText, type Proposal } from './revise'
import type { PoiCandidate } from './types'

const NOW = new Date('2026-12-25T06:00:00Z')
const REGION = { id: 1, name: 'כרמל', slug: 'carmel_emek' }
const mild: DayWeather = { tempMaxC: 20, tempMinC: 10, precipMm: 0, precipProb: 0, gustsKmh: 15, prevPrecipMm: 0, sunrise: '06:35', sunset: '16:42', weatherCode: 1 }
const fetchWeather = async (ps: unknown[]) => ps.map(() => mild)

const AREA: PoiCandidate[] = Array.from({ length: 15 }, (_, i) => ({
  id: i + 1, name: `מקום ${i + 1}`, category: ['אתר היסטורי', 'יער', 'מצפה', 'שמורת טבע', 'מעיין'][i % 5], regionName: null,
  lat: 32.66 + (i % 5) * 0.035, lng: 35.02 + Math.floor(i / 5) * 0.06, durationMinutes: [60, 60, 30, 90, 60][i % 5],
  difficulty: 'קל', hasWater: false, hasShade: false, accessible: false, rating: 4, description: '', mainImage: null, sources: ['postgis'],
}))
const load = async (id: number) => {
  const p = AREA.find((x) => x.id === id)
  return (p ? { id: p.id, name: p.name, category: p.category, latitude: p.lat, longitude: p.lng, duration_minutes: p.durationMinutes, difficulty: 'קל' } : null) as never
}

const body = {
  region: 'כרמל', groupType: 'couple', styles: ['history'], startTime: '08:00', endTime: '17:00', date: '2026-12-26',
  userLocation: { lat: 32.806, lng: 35.106 }, startLabel: 'קרית אתא', endPoint: 'start', stopsRange: { min: 4, max: 4 },
  pinned: [{ key: 'w', name: 'יקב', lat: 32.72, lng: 35.13, start: '12:00', minutes: 60 }],
}
type Stop = { key: string; locationId: number | null; name: string; lat: number; lng: number; start: string; minutes: number; pinned: boolean; edits: string[]; tip?: string }

async function request(): Promise<ParsedRouteRequest> {
  const r = parseRouteRequest(body)
  if (!r.ok) throw new Error(r.message)
  return { ...r.value, constraints: await resolveConstraints(r.value.rules!, load) }
}
const toStops = (route: ApiRoute): Stop[] => route.stops.map((s, i) => ({
  key: s.pinned_key ?? `s${i}`, locationId: s.location_id, name: s.poi_name, lat: s.latitude, lng: s.longitude,
  start: s.arrival_time, minutes: s.duration_minutes, pinned: !!s.pinned_key, edits: [], tip: `טיפ ${i}`,
}))

const model = (p: Partial<Proposal>) => {
  const parse = vi.fn<(req: { messages: { content: string }[] }) => Promise<unknown>>(async () => ({
    stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 },
    parsed_output: { remove: [], add: [], minutes: [], reorder: false, overview: 'סקירה', note: 'הערה', ...p },
  }))
  return { parse, client: { messages: { parse } } as never }
}
async function revise(stops: Stop[], over: { removed?: object[]; instruction?: string; client?: never; useModel?: boolean; places?: PoiCandidate[]; anyPlaces?: PoiCandidate[] } = {}) {
  const day = ReviseSchema.parse({ title: 'היום שלי', overview: 'תיאור קודם', stops, removed: over.removed ?? [], instruction: over.instruction ?? '' })
  const input = await request()
  const all = await resolveConstraints({ ...input.rules!, pinned: day.stops.map((s) => ({ ...s, locationId: s.locationId ?? null })) }, load)
  return reviseRoute({ ...input, constraints: { ...all, pinned: [] } }, day, all.pinned, REGION,
    { places: async () => over.places ?? AREA, anyPlaces: async () => over.anyPlaces ?? [], fetchWeather, now: NOW, client: over.client, useModel: over.useModel })
}
const ids = (r: ApiRoute) => r.stops.map((s) => s.location_id)

let day: Stop[]
beforeEach(async () => {
  vi.spyOn(console, 'info').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  day = toStops(await planConstrainedBackup(await request(), REGION, { now: NOW, places: async () => AREA, fetchWeather }))
})

describe('the whole flow: plan, one edit by hand, partial update', () => {
  it('keeps the winery, the edit and the accepted stops; replaces what was removed; reports it', async () => {
    expect(day).toHaveLength(4)
    const gone = day.findIndex((s) => !s.pinned)
    const removed = day[gone]
    const stops = day.filter((_, i) => i !== gone)
    const unused = AREA.find((p) => p.category === 'אתר היסטורי' && !day.some((s) => s.locationId === p.id))!
    const m = model({ add: [{ id: unused.id, why: 'קרוב ומתאים', tip: 'כובע' }], note: 'הוספתי מקום אחד' })
    const r = await revise(stops, { removed: [{ locationId: removed.locationId, name: removed.name }], instruction: 'תשלים מקום היסטורי', client: m.client })

    expect(r.stops).toHaveLength(4)
    expect(r.stops.find((s) => s.pinned_key === 'w')).toMatchObject({ arrival_time: '12:00', duration_minutes: 60 })
    expect(ids(r)).toEqual(expect.arrayContaining(stops.map((s) => s.locationId))) // nothing accepted was lost
    expect(ids(r)).toContain(unused.id)
    expect(ids(r)).not.toContain(removed.locationId)
    expect(r.revision.changes.filter((c) => c.type === 'added')).toMatchObject([{ name: unused.name, why: 'קרוב ומתאים' }])
    expect(r.revision.note).toBe('הוספתי מקום אחד')
    expect(r.name).toBe('היום שלי')
    expect(r.plan!.stops.find((s) => s.id === stops.find((x) => !x.pinned)!.locationId)!.tip).toMatch(/^טיפ/)

    const prompt = m.parse.mock.calls[0][0].messages[0].content
    expect(prompt).toContain('"locked":true,"because":["pinned"]')
    expect(prompt).toContain(removed.name)
    expect(m.parse).toHaveBeenCalledTimes(1)
  })

  it('changes nothing when nothing needs to change', async () => {
    const r = await revise(day, { client: model({}).client })
    expect(ids(r)).toEqual(day.map((s) => s.locationId))
    expect(r.stops.map((s) => s.arrival_time)).toEqual(day.map((s) => s.start))
    expect(r.revision.changes).toEqual([])
    expect(r.description).toBe('תיאור קודם')
  })
})

describe('locks', () => {
  it('ignores a model that touches pinned, edited or removed places', async () => {
    const edited = day.find((s) => !s.pinned)!
    edited.edits = ['duration']
    edited.minutes = 40
    const back = AREA.find((p) => !day.some((s) => s.locationId === p.id))!
    const r = await revise(day, {
      removed: [{ locationId: back.id, name: back.name }],
      client: model({ remove: [{ id: edited.locationId!, why: 'x' }, { id: -1, why: 'x' }, { id: -2, why: 'x' }, { id: -3, why: 'x' }], add: [{ id: back.id, why: 'x', tip: 'x' }, { id: 9999, why: 'x', tip: 'x' }], minutes: [{ id: edited.locationId!, minutes: 200, why: 'x' }] }).client,
    })
    expect(r.stops.find((s) => s.location_id === edited.locationId)!.duration_minutes).toBe(40)
    expect(r.stops.find((s) => s.pinned_key === 'w')!.arrival_time).toBe('12:00')
    expect(ids(r)).not.toContain(back.id)
    expect(ids(r)).not.toContain(9999)
  })

  it('keeps a time the user set, exactly', async () => {
    const last = day.at(-1)!
    const [h, m] = last.start.split(':').map(Number)
    last.start = `${String(h).padStart(2, '0')}:${String(Math.min(59, m + 10)).padStart(2, '0')}`
    last.edits = ['time']
    const r = await revise(day, { client: model({}).client })
    expect(r.stops.find((s) => s.location_id === last.locationId)!.arrival_time).toBe(last.start)
  })

  it("keeps the user's order, even when the model wants another", async () => {
    const free = day.filter((s) => !s.pinned)
    const w = day.find((s) => s.pinned)!
    const stops = [free[1], w, free[0], free[2]].map((s) => ({ ...s, edits: s === free[1] ? ['moved'] : s.edits }))
    const r = await revise(stops, { client: model({ reorder: true }).client })
    expect(ids(r)).toEqual(stops.map((s) => s.locationId))
  })

  it('a stop the user added may pass the range; the others stay', async () => {
    const extra = AREA.find((p) => p.category === 'מצפה' && !day.some((s) => s.locationId === p.id))!
    const stops = [...day, { key: 'x', locationId: extra.id, name: extra.name, lat: extra.lat, lng: extra.lng, start: '15:00', minutes: 20, pinned: false, edits: ['added'] }]
    const r = await revise(stops, { client: model({}).client })
    expect(ids(r)).toContain(extra.id)
    // Another stop goes only if there is truly no time for it, and then it is reported.
    const lost = stops.filter((s) => !ids(r).includes(s.locationId))
    expect(r.revision.changes.filter((c) => c.type === 'removed').map((c) => c.name)).toEqual(lost.map((s) => s.name))
  })
})

describe('when it cannot work', () => {
  it('says so instead of dropping an edit', async () => {
    const stops = day.map((s) => (s.pinned ? s : { ...s, minutes: 300, edits: ['duration'] }))
    await expect(revise(stops, { client: model({}).client })).rejects.toBeInstanceOf(EditConflictError)
  })

  it('names the two stops when the order contradicts the times', async () => {
    const free = day.find((s) => !s.pinned)!
    const w = day.find((s) => s.pinned)!
    await expect(revise([{ ...free, start: '14:30', edits: ['time', 'moved'] }, w], { client: model({}).client })).rejects.toThrow(/הסדר לא מתאים לשעות/)
  })

  it('without a model applies the edits, still reaches the count, and says the agent was not there', async () => {
    const r = await revise(day.slice(0, 3), { useModel: false, removed: [{ locationId: day[3].locationId, name: day[3].name }] })
    expect(r.stops).toHaveLength(4)
    expect(ids(r)).not.toContain(day[3].locationId)
    expect(r.revision).toMatchObject({ usedModel: false, note: expect.stringContaining('לא היה זמין') })
  })

  it('does not repeat the model\'s claim about a place that did not fit', async () => {
    const far = { ...AREA[0], id: 77, name: 'רחוק', lat: 31.0, lng: 35.0 }
    AREA.push(far)
    try {
      const r = await revise(day.slice(0, 3), { client: model({ add: [{ id: 77, why: 'x', tip: 'x' }], note: 'הוספתי את רחוק', overview: 'ונסיים ברחוק' }).client })
      expect(ids(r)).not.toContain(77)
      expect(r.revision.note).not.toContain('רחוק')
      expect(r.description).not.toContain('ברחוק')
    } finally { AREA.pop() }
  })
})

describe('a written request', () => {
  const spring: PoiCandidate = { ...AREA[4], id: 90, name: 'מעיין קרוב', category: 'מעיין', hasWater: true, lat: 32.715, lng: 35.125 }

  it('may use a place outside the chosen styles, and says how close it is', async () => {
    const out = day.find((s) => !s.pinned)!
    const m = model({ remove: [{ id: out.locationId!, why: 'ביקשת מים' }], add: [{ id: 90, why: 'מים ליד היקב', tip: 'מגבת' }], note: 'החלפתי במעיין' })
    const r = await revise(day, { instruction: 'משהו עם מים ליד היקב', client: m.client, places: [], anyPlaces: [spring] })
    expect(m.parse.mock.calls[0][0].messages[0].content).toMatch(/"name":"מעיין קרוב".*"water":true.*"km":0\.\d/)
    expect(ids(r)).toContain(90)
    expect(ids(r)).not.toContain(out.locationId)
    expect(r.revision.note).toBe('החלפתי במעיין')
  })

  it('without one, other styles are neither fetched into the prompt nor used', async () => {
    const m = model({ add: [{ id: 90, why: 'x', tip: 'x' }] })
    const r = await revise(day, { client: m.client, anyPlaces: [spring] })
    expect(m.parse.mock.calls[0][0].messages[0].content).not.toContain('מעיין קרוב')
    expect(ids(r)).not.toContain(90)
  })

  it('gets an answer of its own when nothing changed', async () => {
    const none = await revise(day, { instruction: 'משהו עם מים', client: model({ note: 'לא מצאתי מקום עם מים באזור' }).client })
    expect(none.revision).toMatchObject({ changes: [], note: 'לא מצאתי מקום עם מים באזור' })
    const locked = day.find((s) => s.pinned)!
    const refused = await revise(day.map((s) => ({ ...s, edits: ['duration'] })), { instruction: 'תוריד הכל', client: model({ remove: [{ id: day.find((s) => s !== locked)!.locationId!, why: 'x' }], note: 'הסרתי' }).client })
    expect(refused.revision.changes).toEqual([])
    expect(refused.revision.note).toContain('לא הצלחתי')
    expect((await revise(day, { client: model({ note: 'הערה' }).client })).revision.note).toContain('לא היה צריך')
  })
})

it('says how long a visit is in hours', () => {
  expect([20, 45, 60, 90, 120, 200].map(stayText)).toEqual(["20 דק'", 'שלושת רבעי שעה', 'שעה', 'שעה וחצי', 'שעתיים', "3 שעות ו-20 דק'"])
})
