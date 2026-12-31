import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/db/raw-client', () => ({
  rawDb: { query: vi.fn() },
}))

import { rawDb } from '@/lib/db/raw-client'
import { getCurrentUser, getLeaderboard, getStats } from './user-service'

const mockDb = rawDb as unknown as { query: ReturnType<typeof vi.fn> }

const sampleUser = {
  id: 1, email: 'alice@test.com', full_name: 'Alice', display_name: 'Alice',
  badge_type: null, reports_count: 3, reviews_count: 5, trips_count: 2,
  created_at: new Date(),
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('getCurrentUser', () => {
  it('returns user when found', async () => {
    mockDb.query.mockResolvedValue({ rows: [sampleUser] })
    const result = await getCurrentUser()
    expect(result).not.toBeNull()
    expect(result!.email).toBe('alice@test.com')
  })

  it('returns null when no user found', async () => {
    mockDb.query.mockResolvedValue({ rows: [] })
    const result = await getCurrentUser()
    expect(result).toBeNull()
  })
})

describe('getLeaderboard', () => {
  const contributor = { id: 1, name: 'דנה', username: 'dana', badge_type: null, published_count: 2, reports_count: 1, verified_reports: 1, likes_received: 3 }

  it('ranks by real contributions, not by XP', async () => {
    mockDb.query.mockResolvedValue({ rows: [contributor] })
    expect(await getLeaderboard()).toEqual([contributor])
    const sql = mockDb.query.mock.calls[0][0].replace(/\s+/g, ' ')
    expect(sql).toContain('ORDER BY published_count + verified_reports DESC')
    expect(sql).not.toContain('xp')
  })

  it('never returns an email address: the list is public', async () => {
    mockDb.query.mockResolvedValue({ rows: [] })
    await getLeaderboard()
    const sql = mockDb.query.mock.calls[0][0]
    expect(sql).not.toMatch(/u\.email/)
    expect(sql.match(/u\.username NOT LIKE '%@%'/g)).toHaveLength(2) // the name and the username
  })

  it('is empty, not made up, when nobody contributed yet', async () => {
    mockDb.query.mockResolvedValue({ rows: [] })
    expect(await getLeaderboard()).toEqual([])
  })
})

describe('getStats', () => {
  it('returns aggregate stats', async () => {
    mockDb.query.mockResolvedValue({
      rows: [{ total_locations: 200, total_regions: 8 }],
    })
    const result = await getStats()
    expect(result).toEqual({ total_locations: 200, total_regions: 8 })
  })

  it('returns zeros, never a made-up rating, when the DB is empty', async () => {
    mockDb.query.mockResolvedValue({
      rows: [{ total_locations: null, total_regions: null }],
    })
    const result = await getStats()
    expect(result).toEqual({ total_locations: 0, total_regions: 0 })
    expect(result).not.toHaveProperty('average_rating')
  })
})

describe('rowToUser edge cases', () => {
  it('falls back to username as display_name when full_name is absent', async () => {
    mockDb.query.mockResolvedValue({
      rows: [{ ...sampleUser, full_name: null, username: 'alice123' }],
    })
    const result = await getCurrentUser()
    expect(result!.display_name).toBe('alice123')
  })
})
