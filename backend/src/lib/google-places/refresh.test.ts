import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('@/lib/db/raw-client', () => ({
  rawDb: { query: vi.fn() },
}))

import { rawDb } from '@/lib/db/raw-client'
import { buildDetailsFieldMask, distanceMeters } from './places-service'
import { refreshLocation, refreshRows, selectBatch, type RefreshRow } from './refresh'

const mockDb = rawDb as unknown as { query: ReturnType<typeof vi.fn> }
/** DB calls other than the "who else holds this Google place" lookup. */
const writes = () => mockDb.query.mock.calls.filter((c) => !String(c[0]).includes('WHERE google_place_id = $1'))
const fetchMock = vi.fn()

const row = (over: Partial<RefreshRow> = {}): RefreshRow => ({
  id: 7, name: 'עין גדי', latitude: '31.4600', longitude: '35.3880',
  google_place_id: 'PID_OLD', has_images: true, ...over,
})

const json = (body: unknown, status = 200) =>
  ({ ok: status >= 200 && status < 300, status, json: async () => body }) as Response

const detailsBody = {
  id: 'PID_OLD', location: { latitude: 31.4605, longitude: 35.3885 }, rating: 4.7, userRatingCount: 1234, googleMapsUri: 'https://maps.google.com/?cid=1',
  websiteUri: 'https://parks.org.il', nationalPhoneNumber: '08-1234567',
  regularOpeningHours: { weekdayDescriptions: ['יום ראשון: 08:00–17:00'] },
  photos: [{ name: 'places/PID_OLD/photos/p1', authorAttributions: [{ displayName: 'Dana' }] }],
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('fetch', fetchMock)
  process.env.GOOGLE_PLACES_API_KEY = 'test-key'
  mockDb.query.mockResolvedValue({ rows: [{ id: 7 }] })
})
afterEach(() => vi.unstubAllGlobals())

describe('buildDetailsFieldMask', () => {
  it('asks only for the fields of the requested parts', () => {
    expect(buildDetailsFieldMask(['rating'], false)).toBe('id,location,googleMapsUri,rating,userRatingCount')
    const all = buildDetailsFieldMask(['rating', 'details'], true).split(',')
    expect(all).toEqual(expect.arrayContaining(['websiteUri', 'nationalPhoneNumber', 'regularOpeningHours', 'photos']))
  })
})

describe('distanceMeters', () => {
  it('is about 111 km per degree of latitude', () => {
    expect(distanceMeters(31, 35, 32, 35)).toBeGreaterThan(110_000)
    expect(distanceMeters(31, 35, 32, 35)).toBeLessThan(112_000)
  })
})

describe('refreshLocation', () => {
  it('refuses a Google place another location (different name) already holds, and clears ours', async () => {
    fetchMock.mockResolvedValueOnce(json(detailsBody))
    mockDb.query.mockImplementation(async (sql: string) =>
      sql.includes('WHERE google_place_id = $1') ? { rows: [{ id: 99, name: 'מצפור כרמית' }] } : { rows: [] })
    const res = await refreshLocation(row(), ['rating'])

    expect(res).toMatchObject({ status: 'not_found', placeIdCleared: true, sharedWith: { id: 99, name: 'מצפור כרמית' } })
    const sqls = mockDb.query.mock.calls.map((c) => c[0] as string)
    expect(sqls.some((q) => q.includes('google_rating = NULL'))).toBe(true)
    expect(sqls.some((q) => q.includes('google_rating = $'))).toBe(false)
  })

  it('lets a same-name duplicate row share the Google place', async () => {
    fetchMock.mockResolvedValueOnce(json(detailsBody))
    mockDb.query.mockImplementation(async (sql: string) =>
      sql.includes('WHERE google_place_id = $1') ? { rows: [{ id: 99, name: 'עין  גדי' }] } : { rows: [] })
    const res = await refreshLocation(row(), ['rating'])
    expect(res.status).toBe('updated')
  })

  it('writes the Google rating for a place with a stored id, without photos', async () => {
    fetchMock.mockResolvedValueOnce(json(detailsBody))
    const res = await refreshLocation(row(), ['rating'])

    expect(res).toMatchObject({ status: 'updated', rating: 4.7, ratingCount: 1234, photosAdded: 0, placeIdChanged: false })
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toContain('/places/PID_OLD?languageCode=he')
    expect(init.headers['X-Goog-FieldMask']).not.toContain('photos')
    const [sql, params] = writes()[0]
    expect(sql).toContain('google_rating = $4')
    expect(sql).not.toContain('google_website')
    expect(params).toEqual([7, 'PID_OLD', 'https://maps.google.com/?cid=1', 4.7, 1234])
  })

  it('never fetches photos for a place that already has images', async () => {
    fetchMock.mockResolvedValueOnce(json(detailsBody))
    const res = await refreshLocation(row({ has_images: true }), ['photos'])
    expect(res.photosAdded).toBe(0)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0][1].headers['X-Goog-FieldMask']).not.toContain('photos')
  })

  it('fills photos only when the place has none, guarded in SQL', async () => {
    fetchMock
      .mockResolvedValueOnce(json(detailsBody))
      .mockResolvedValueOnce(json({ photoUri: 'https://lh3.googleusercontent.com/p1' }))
    const res = await refreshLocation(row({ has_images: false }), ['photos', 'details'])

    expect(res).toMatchObject({ status: 'updated', photosAdded: 1 })
    expect(String(fetchMock.mock.calls[1][0])).toContain('places/PID_OLD/photos/p1/media')
    const [photoSql, photoParams] = writes()[1]
    expect(photoSql).toContain("main_image IS NULL")
    expect(photoParams).toEqual([7, JSON.stringify(['https://lh3.googleusercontent.com/p1']), 'https://lh3.googleusercontent.com/p1', 'Dana'])
    // details part writes website / phone / opening hours
    expect(writes()[0][0]).toContain('google_opening_hours = $6::jsonb')
  })

  it('re-searches when the stored id is gone, and stores the new id', async () => {
    fetchMock
      .mockResolvedValueOnce(json({}, 404))
      .mockResolvedValueOnce(json({ places: [{ id: 'PID_NEW', location: { latitude: 31.461, longitude: 35.389 } }] }))
      .mockResolvedValueOnce(json({ ...detailsBody, id: 'PID_NEW' }))
    const res = await refreshLocation(row(), ['rating'])
    expect(res).toMatchObject({ status: 'updated', placeIdChanged: true })
    expect(writes()[0][1][1]).toBe('PID_NEW')
  })

  it('does not trust a stored id that points at a far-away place: re-searches instead', async () => {
    fetchMock
      .mockResolvedValueOnce(json({ ...detailsBody, location: { latitude: 30.6, longitude: 34.8 } }))
      .mockResolvedValueOnce(json({ places: [{ id: 'PID_NEW', location: { latitude: 31.461, longitude: 35.389 } }] }))
      .mockResolvedValueOnce(json({ ...detailsBody, id: 'PID_NEW' }))
    const res = await refreshLocation(row(), ['rating'])
    expect(res).toMatchObject({ status: 'updated', placeIdChanged: true })
    expect(writes()[0][1][1]).toBe('PID_NEW')
  })

  it('clears a wrong stored id and its Google data when no nearby place is found', async () => {
    fetchMock
      .mockResolvedValueOnce(json({ ...detailsBody, location: { latitude: 30.6, longitude: 34.8 } }))
      .mockResolvedValueOnce(json({ places: [{ id: 'PID_OLD', location: { latitude: 30.6, longitude: 34.8 } }] }))
    const res = await refreshLocation(row(), ['rating'])
    expect(res).toMatchObject({ status: 'not_found', placeIdCleared: true })
    const [sql, params] = writes()[0]
    expect(sql).toContain('google_place_id = NULL')
    expect(sql).toContain('google_rating = NULL')
    expect(sql).not.toContain('images')
    expect(params).toEqual([7])
  })

  it('does not clear anything when the search itself fails', async () => {
    fetchMock
      .mockResolvedValueOnce(json({}, 404))
      .mockResolvedValueOnce(json({ error: { message: 'boom' } }, 500))
    const res = await refreshLocation(row(), ['rating'])
    expect(res.status).toBe('error')
    expect(mockDb.query).not.toHaveBeenCalled()
  })

  it('rejects a search hit that is too far away', async () => {
    fetchMock.mockResolvedValueOnce(json({ places: [{ id: 'FAR', location: { latitude: 32.8, longitude: 35.0 } }] }))
    const res = await refreshLocation(row({ google_place_id: null }), ['rating'])
    expect(res.status).toBe('not_found')
    // only the attempt time is recorded, nothing else changes
    expect(mockDb.query).toHaveBeenCalledTimes(1)
    expect(mockDb.query.mock.calls[0][0]).toBe('UPDATE locations SET google_synced_at = NOW() WHERE id = $1')
  })

  it('reports Google errors per row instead of throwing', async () => {
    fetchMock.mockResolvedValueOnce(json({ error: { message: 'quota exceeded' } }, 429))
    const res = await refreshLocation(row(), ['rating'])
    expect(res).toMatchObject({ status: 'error', error: 'quota exceeded' })
  })
})

describe('refreshRows', () => {
  it('keeps result order', async () => {
    fetchMock.mockImplementation(async (url: string) => json({ ...detailsBody, id: url.split('/places/')[1].split('?')[0] }))
    const rows = [1, 2, 3, 4, 5].map(id => row({ id, google_place_id: `P${id}` }))
    const res = await refreshRows(rows, ['rating'])
    expect(res.map(r => r.id)).toEqual([1, 2, 3, 4, 5])
  })
})

describe('selectBatch', () => {
  it('pages by id and filters stale rows', async () => {
    await selectBatch({ scope: 'stale', staleDays: 30, afterId: 100, batchSize: 25 })
    const [sql, params] = mockDb.query.mock.calls[0]
    expect(sql).toContain('id > $1')
    expect(sql).toContain('make_interval(days => $3)')
    expect(params).toEqual([100, 25, 30])
  })

  it('selects one location by id', async () => {
    await selectBatch({ locationId: 9, scope: 'all', staleDays: 30, afterId: 0, batchSize: 25 })
    expect(mockDb.query.mock.calls[0][1]).toEqual([9])
  })
})
