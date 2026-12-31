import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/db/raw-client', () => ({
  rawDb: { query: vi.fn() },
}))

import { rawDb } from '@/lib/db/raw-client'
import { getReviews, createReview, deleteReview } from './review-service'

const mockDb = rawDb as unknown as { query: ReturnType<typeof vi.fn> }

const sampleReview = {
  id: 1, user_id: 5, location_id: 10, poi_name: 'Ein Gedi',
  reviewer_name: 'Alice', rating: 5, content: 'Amazing!', created_at: new Date(),
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('getReviews', () => {
  it('returns all reviews without filter', async () => {
    mockDb.query.mockResolvedValue({ rows: [sampleReview] })
    const result = await getReviews()
    expect(result).toHaveLength(1)
    const [sql] = mockDb.query.mock.calls[0]
    expect(sql).not.toContain('WHERE')
  })

  it('filters by locationId when provided', async () => {
    mockDb.query.mockResolvedValue({ rows: [sampleReview] })
    await getReviews(10)
    const [sql, params] = mockDb.query.mock.calls[0]
    expect(sql).toContain('WHERE location_id = $1')
    expect(params).toContain(10)
  })

  it('returns empty array when no reviews', async () => {
    mockDb.query.mockResolvedValue({ rows: [] })
    const result = await getReviews()
    expect(result).toEqual([])
  })
})

describe('createReview', () => {
  it('inserts review and returns it', async () => {
    mockDb.query.mockResolvedValue({ rows: [sampleReview] })
    const result = await createReview({
      user_id: 5, location_id: 10, reviewer_name: 'Alice', rating: 5, content: 'Amazing!',
    })
    expect(result).toEqual(sampleReview)
    const [sql] = mockDb.query.mock.calls[0]
    expect(sql).toContain('INSERT INTO reviews')
  })

  it('counts the review on the user', async () => {
    mockDb.query.mockResolvedValue({ rows: [sampleReview] })
    await createReview({
      user_id: 5, location_id: 10, reviewer_name: 'Alice', rating: 4, content: 'Good',
    })
    expect(mockDb.query).toHaveBeenCalledTimes(3)
    const [sql, params] = mockDb.query.mock.calls[2]
    expect(sql).toContain('reviews_count = reviews_count + 1')
    expect(sql).not.toContain('xp')
    expect(params).toContain(5)
  })

  it('upserts on (user_id, location_id) so a second rating replaces the first', async () => {
    mockDb.query.mockResolvedValue({ rows: [{ ...sampleReview, inserted: true }] })
    const result = await createReview({ user_id: 5, location_id: 10, rating: 5, content: 'x' })
    const [sql] = mockDb.query.mock.calls[0]
    expect(sql).toContain('ON CONFLICT (user_id, location_id) WHERE location_id IS NOT NULL')
    expect(result).not.toHaveProperty('inserted')
  })

  it('does not count it again when the review replaced an earlier one', async () => {
    mockDb.query.mockResolvedValue({ rows: [{ ...sampleReview, rating: 2, inserted: false }] })
    const result = await createReview({ user_id: 5, location_id: 10, rating: 2, content: 'changed my mind' })
    expect(mockDb.query).toHaveBeenCalledTimes(2) // review + location rating, no counter
    expect(result.rating).toBe(2)
  })

  it("writes the review's stars as the user's location rating", async () => {
    mockDb.query.mockResolvedValue({ rows: [{ ...sampleReview, inserted: true }] })
    await createReview({ user_id: 5, location_id: 10, rating: 4, content: 'nice' })
    const [sql, params] = mockDb.query.mock.calls[1]
    expect(sql).toContain('INSERT INTO location_ratings')
    expect(sql).toContain('ON CONFLICT (location_id, user_id) DO UPDATE SET rating = EXCLUDED.rating')
    expect(params).toEqual([10, 5, 4])
  })

  it('does not write a location rating for a review without a location', async () => {
    mockDb.query.mockResolvedValue({ rows: [{ ...sampleReview, location_id: null, inserted: true }] })
    await createReview({ user_id: 5, location_id: null, poi_name: 'somewhere', rating: 4, content: 'nice' })
    expect(mockDb.query.mock.calls.some(([sql]) => String(sql).includes('location_ratings'))).toBe(false)
  })

  it('touches no user when user_id is null', async () => {
    mockDb.query.mockResolvedValue({ rows: [sampleReview] })
    await createReview({
      location_id: 10, reviewer_name: 'Anonymous', rating: 3, content: 'OK',
    })
    expect(mockDb.query).toHaveBeenCalledTimes(1)
  })
})

describe('deleteReview', () => {
  it('lets the author delete and removes the rating the review gave', async () => {
    mockDb.query
      .mockResolvedValueOnce({ rows: [{ user_id: 5, location_id: 10 }] })
      .mockResolvedValue({ rows: [] })
    expect(await deleteReview(1, 5, false)).toBe(true)
    const [delSql, delParams] = mockDb.query.mock.calls[0]
    expect(delSql).toContain('AND user_id = $2')
    expect(delParams).toEqual([1, 5])
    expect(mockDb.query.mock.calls[1][0]).toContain('DELETE FROM location_ratings')
    expect(mockDb.query.mock.calls[1][1]).toEqual([10, 5])
  })

  it('returns false when the review is someone else\'s', async () => {
    mockDb.query.mockResolvedValueOnce({ rows: [] })
    expect(await deleteReview(1, 6, false)).toBe(false)
    expect(mockDb.query).toHaveBeenCalledTimes(1)
  })

  it('an admin may delete any review', async () => {
    mockDb.query
      .mockResolvedValueOnce({ rows: [{ user_id: 5, location_id: null }] })
      .mockResolvedValue({ rows: [] })
    expect(await deleteReview(1, 99, true)).toBe(true)
    expect(mockDb.query.mock.calls[0][0]).not.toContain('AND user_id')
    expect(mockDb.query.mock.calls[0][1]).toEqual([1])
  })
})
