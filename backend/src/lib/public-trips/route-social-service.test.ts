import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/db/raw-client', () => ({ rawDb: { query: vi.fn() } }))

import { rawDb } from '@/lib/db/raw-client'
import { toggleRouteLike, addRouteComment, setRouteRating, deleteRouteRating } from './route-social-service'

const mockDb = rawDb as unknown as { query: ReturnType<typeof vi.fn> }

beforeEach(() => { vi.clearAllMocks() })

describe('toggleRouteLike', () => {
  it('refuses a like on your own route', async () => {
    mockDb.query.mockResolvedValueOnce({ rows: [{ user_id: 7 }] })
    await expect(toggleRouteLike(1, 7)).rejects.toMatchObject({ code: 'SELF_LIKE' })
    expect(mockDb.query).toHaveBeenCalledTimes(1)
  })

  it('likes when there was no like, and returns the new count', async () => {
    mockDb.query
      .mockResolvedValueOnce({ rows: [{ user_id: 7 }] }) // owner
      .mockResolvedValueOnce({ rows: [] })               // nothing to unlike
      .mockResolvedValueOnce({ rows: [] })               // insert
      .mockResolvedValueOnce({ rows: [{ likes_count: 3 }] })
    expect(await toggleRouteLike(1, 8)).toEqual({ liked: true, likes_count: 3 })
  })

  it('unlikes when a like existed', async () => {
    mockDb.query
      .mockResolvedValueOnce({ rows: [{ user_id: 7 }] })
      .mockResolvedValueOnce({ rows: [{ id: 4 }] })
      .mockResolvedValueOnce({ rows: [{ likes_count: 2 }] })
    expect(await toggleRouteLike(1, 8)).toEqual({ liked: false, likes_count: 2 })
  })

  it('404s a missing route', async () => {
    mockDb.query.mockResolvedValueOnce({ rows: [] })
    await expect(toggleRouteLike(1, 8)).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })
})

describe('addRouteComment', () => {
  it('inserts, bumps the count and returns the author in one query', async () => {
    const comment = { id: 9, route_id: 1, user_id: 8, username: 'dana', author_name: 'דנה', avatar_url: null, content: 'יפה', created_at: new Date() }
    mockDb.query.mockResolvedValueOnce({ rows: [comment] })
    expect(await addRouteComment(1, 8, '  יפה  ')).toEqual(comment)
    expect(mockDb.query).toHaveBeenCalledTimes(1)
    const [sql, params] = mockDb.query.mock.calls[0]
    expect(sql).toContain('INSERT INTO route_comments')
    expect(sql).toContain('comments_count')
    expect(sql).toContain('AS author_name')
    expect(params).toEqual([1, 8, 'יפה'])
  })
})

describe('route ratings', () => {
  it('setRouteRating returns numbers even when the average is NULL', async () => {
    mockDb.query
      .mockResolvedValueOnce({ rows: [{ route_id: 1 }] })
      .mockResolvedValueOnce({ rows: [{ average_rating: null, ratings_count: '0' }] })
    expect(await setRouteRating(1, 8, 4)).toEqual({ average_rating: 0, ratings_count: 0, user_rating: 4 })
  })

  it('does not take a rating from the creator of the route', async () => {
    mockDb.query.mockResolvedValueOnce({ rows: [] })
    await expect(setRouteRating(1, 7, 5)).rejects.toMatchObject({ code: 'SELF_RATE' })
    expect(mockDb.query).toHaveBeenCalledTimes(1)
  })

  it('deleteRouteRating removes this user\'s rating and refreshes the stats', async () => {
    mockDb.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ average_rating: '3.50', ratings_count: 2 }] })
    expect(await deleteRouteRating(1, 8)).toEqual({ average_rating: 3.5, ratings_count: 2, user_rating: null })
    expect(mockDb.query.mock.calls[0][1]).toEqual([1, 8])
  })
})
