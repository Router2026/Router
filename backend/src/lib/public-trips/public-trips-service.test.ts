import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockDb = vi.hoisted(() => ({ query: vi.fn() }))
vi.mock('@/lib/db/raw-client', () => ({ rawDb: mockDb }))

import { getPublicTrips } from './public-trips-service'

describe('the style filter', () => {
  it('finds a route that has the style among others, under either planner\'s name', async () => {
    mockDb.query.mockReset()
    mockDb.query.mockResolvedValue({ rows: [] })
    await getPublicTrips({ style: 'נוף' })
    const [sql, params] = mockDb.query.mock.calls[0]
    expect(sql).toMatch(/regexp_split_to_array\(r\.style, '\\s\*,\\s\*'\) && \$1::text\[\]/)
    expect(params[0]).toEqual(['נוף', 'צילום'])
  })
})

describe('the creator of a public route', () => {
  beforeEach(() => mockDb.query.mockReset())
  const row = { id: 1, user_id: 2, name: 'x', stops: [], creator_username: 'dana1' }

  it('is sent by display name, with the username next to it', async () => {
    mockDb.query.mockResolvedValueOnce({ rows: [{ ...row, creator_name: 'דנה כהן' }, row] })
    expect((await getPublicTrips()).map((t) => [t.creator_name, t.creator_username])).toEqual([['דנה כהן', 'dana1'], ['dana1', 'dana1']])
  })

  it('is found by the name people see', async () => {
    mockDb.query.mockResolvedValueOnce({ rows: [] })
    await getPublicTrips({ q: 'דנה' })
    expect(mockDb.query.mock.calls[0][0]).toMatch(/u\.full_name[\s\S]*ILIKE \$1/)
  })
})
