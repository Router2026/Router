import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockDb = vi.hoisted(() => ({ query: vi.fn() }))
vi.mock('@/lib/db/raw-client', () => ({ rawDb: mockDb }))

import { getPublicTripById, getPublicTrips, rescheduleFrom, stopFacts, withDrives, type PublicTripLocation } from './public-trips-service'

describe('the creator of a public route', () => {
  beforeEach(() => mockDb.query.mockReset())
  const row = { id: 1, user_id: 2, name: 'x', stops: [], creator_username: 'dana1', creator_name: 'דנה כהן' }

  it('is sent by display name, with the badge and never an email', async () => {
    mockDb.query.mockResolvedValueOnce({ rows: [{ ...row, creator_badge: 'router', creator_username: null }] })
    expect((await getPublicTrips())[0]).toMatchObject({ creator_name: 'דנה כהן', creator_username: null, creator_badge: 'router' })
    expect(mockDb.query.mock.calls[0][0]).toMatch(/CASE WHEN u\.username NOT LIKE '%@%' THEN u\.username END AS creator_username/)
  })
})

describe('a route by id', () => {
  beforeEach(() => mockDb.query.mockReset())
  const row = { id: 1, user_id: 2, name: 'x', stops: [], creator_name: 'דנה', review_status: 'pending' }
  const read = (is_public: boolean, viewer: { id: number; is_admin?: boolean } | null) => {
    mockDb.query.mockResolvedValueOnce({ rows: [{ ...row, is_public }] }).mockResolvedValue({ rows: [] })
    return getPublicTripById(1, viewer)
  }

  it('a private route is there only for its owner and admins', async () => {
    expect(await read(false, null)).toBeNull()
    expect(await read(false, { id: 9 })).toBeNull()
    expect(await read(false, { id: 2 })).toMatchObject({ is_public: false })
    expect(await read(false, { id: 9, is_admin: true })).toMatchObject({ is_public: false })
  })
  it('its review status is nobody else\'s business', async () => {
    expect((await read(true, { id: 9 }))!.review_status).toBeUndefined()
    expect((await read(true, { id: 2 }))!.review_status).toBe('pending')
  })
})

describe('what the stops say about the route', () => {
  const stop = (over: Partial<PublicTripLocation>) => ({ id: 1, location_id: 1, name: 'x', category: 'טבע', latitude: 32, longitude: 35, main_image: null, order_index: 0, ...over }) as PublicTripLocation

  it('circular only when a real day ends where it began', () => {
    const far = stop({ latitude: 32.2 })
    expect(stopFacts([stop({}), far, stop({ latitude: 32.001 })]).endsAtStart).toBe(true)
    expect(stopFacts([stop({}), stop({})]).endsAtStart).toBe(false)
    expect(stopFacts([stop({}), stop({}), far]).endsAtStart).toBe(false)
    expect(stopFacts([stop({ latitude: 0, longitude: 0 }), far, stop({ latitude: 0, longitude: 0 })]).endsAtStart).toBe(false)
  })
  it('accessible: all, some, or nothing said', () => {
    expect([[true, true], [true, undefined], [undefined, undefined]].map((l) => stopFacts(l.map((accessible) => stop({ accessible }))).accessible)).toEqual(['all', 'some', undefined])
  })
  it('estimates the drive between stops, and skips a stop with no position', () => {
    const [, b, c] = withDrives([stop({}), stop({ latitude: 32.1 }), stop({ latitude: 0, longitude: 0 })])
    expect(b.drive_km).toBeCloseTo(14.5, 0)
    expect(b.drive_minutes).toBeGreaterThan(10)
    expect(c.drive_minutes).toBeUndefined()
  })
  it('a new order keeps the start and moves the rest', () => {
    const at = (id: number, latitude: number, duration_minutes: number | null) => ({ id, latitude, longitude: 35, duration_minutes, category: 'מצפה' })
    const times = rescheduleFrom('08:30', [at(2, 32.1, 60), at(1, 32, 30)])
    expect(times[0]).toEqual({ id: 2, arrival: '08:30', minutes: 60 })
    expect(times[1].arrival > '09:30').toBe(true)
  })
})
