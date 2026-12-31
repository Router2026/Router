import { beforeEach, expect, it, vi } from 'vitest'

const mockDb = vi.hoisted(() => ({ query: vi.fn() }))
vi.mock('@/lib/db/raw-client', () => ({ rawDb: mockDb }))
vi.mock('@/lib/public-trips/public-trips-service', () => ({ getPublicTrips: vi.fn(async () => [{ id: 9, title: 'x', creator_avatar: 'data:big' }]) }))

import { findUserIdByUsername, getPublicUserPage } from './public-profile'

beforeEach(() => { mockDb.query.mockReset() })

it('shows no email and no admin flag, even when the names are emails', async () => {
  mockDb.query.mockImplementation(async (sql: string) => {
    if (sql.includes('LIVE') || sql.includes('u.favorite_regions')) return { rows: [{ id: 3, username: 'dana@x.com', full_name: 'dana@x.com', is_admin: true, xp: '10', trips_count: 25, places_count: 9 }] }
    if (sql.includes('AS name FROM users')) return { rows: [{ name: 'dana@x.com' }] }
    if (sql.includes('COUNT(*)::int AS n')) return { rows: [{ n: 4 }] }
    return { rows: [] }
  })
  const page = await getPublicUserPage(3)
  expect(JSON.stringify(page)).not.toContain('@')
  expect(page!.profile).toMatchObject({ name: 'מטייל', username: null, reports_count: 4, trips_count: 1, places_count: 0 })
  expect(page!.profile).not.toHaveProperty('is_admin')
  expect(page!.trips).toEqual([{ id: 9, title: 'x' }])
  const sent = mockDb.query.mock.calls.map((c) => c[0] as string)
  expect(sent.find((s) => s.includes('FROM   community_pois'))).not.toMatch(/admin_note|\*/)
  expect(sent.filter((s) => s.includes("reporter_name <> 'אנונימי'"))).toHaveLength(2)
})

it('finds a user by name, never by an email', async () => {
  mockDb.query.mockResolvedValue({ rows: [{ id: 5 }] })
  expect(await findUserIdByUsername('Hasayir')).toBe(5)
  mockDb.query.mockClear()
  expect(await findUserIdByUsername('dana@x.com')).toBeNull()
  expect(mockDb.query).not.toHaveBeenCalled()
})
