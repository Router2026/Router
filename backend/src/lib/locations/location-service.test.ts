import { describe, it, expect, vi, beforeEach } from 'vitest'

// Mock rawDb and cache
vi.mock('@/lib/db/raw-client', () => ({
  rawDb: { query: vi.fn() },
}))
vi.mock('@/lib/cache/mem-cache', () => ({
  cacheGet: vi.fn().mockReturnValue(null),
  cacheSet: vi.fn(),
  cacheDeletePrefix: vi.fn(),
}))
vi.mock('@/lib/location-images/location-media-service', () => ({
  deleteStoredMediaFile: vi.fn().mockResolvedValue(undefined),
  deleteStoredMediaFiles: vi.fn().mockResolvedValue(undefined),
}))

import { rawDb } from '@/lib/db/raw-client'
import { cacheGet, cacheSet, cacheDeletePrefix } from '@/lib/cache/mem-cache'
import { deleteStoredMediaFile, deleteStoredMediaFiles } from '@/lib/location-images/location-media-service'
import {
  getLocations, getLocationById, getLocationsInBounds, upsertLocation,
  getFilteredCount, getLocationMeta, getNearbyLocations, getFeaturedLocations,
  getNearbyUserLocations, getLocationClusters, getTotalCount,
  updateLocation, deleteLocation, removedImageUrls, LIST_COLUMNS,
} from './location-service'

const mockDb = rawDb as unknown as { query: ReturnType<typeof vi.fn> }
const mockCacheGet = cacheGet as ReturnType<typeof vi.fn>
const mockCacheSet = cacheSet as ReturnType<typeof vi.fn>

const sampleRow = {
  id: 1, name: 'Ein Gedi', description: 'Nature reserve', category: 'טבע',
  region_id: 2, region_name: 'Dead Sea', latitude: '31.46', longitude: '35.39',
  images: '[]', main_image: null, source: 'manual', source_id: null,
  difficulty: 'בינוני', duration_minutes: 120, has_water: true, has_shade: true,
  accessible: false, average_rating: '4.8', created_at: new Date(), updated_at: new Date(),
}

beforeEach(() => {
  vi.clearAllMocks()
  mockCacheGet.mockReturnValue(null)
})

describe('getLocations', () => {
  it('returns locations from DB and caches result', async () => {
    mockDb.query.mockResolvedValue({ rows: [sampleRow] })
    const result = await getLocations({})
    expect(result).toHaveLength(1)
    expect(result[0].name).toBe('Ein Gedi')
    expect(result[0].latitude).toBe(31.46)
    expect(mockCacheSet).toHaveBeenCalled()
  })

  it('returns cached result without hitting DB', async () => {
    const cached = [{ ...sampleRow, id: 99 }]
    mockCacheGet.mockReturnValue(cached)
    const result = await getLocations({})
    expect(result).toBe(cached)
    expect(mockDb.query).not.toHaveBeenCalled()
  })

  it('passes region filter to query', async () => {
    mockDb.query.mockResolvedValue({ rows: [] })
    await getLocations({ region: 'north' })
    const [sql, params] = mockDb.query.mock.calls[0]
    expect(params).toContainEqual(['north'])  // region is passed as an array
    expect(sql).toContain('slug')
  })

  it('passes search filter to query', async () => {
    mockDb.query.mockResolvedValue({ rows: [] })
    await getLocations({ search: 'waterfall' })
    const [sql, params] = mockDb.query.mock.calls[0]
    expect(params).toContain('%waterfall%')
    expect(sql).toContain('ILIKE')
  })
})

describe('getLocationById', () => {
  it('returns location when found', async () => {
    mockDb.query.mockResolvedValue({ rows: [sampleRow] })
    const result = await getLocationById(1)
    expect(result).not.toBeNull()
    expect(result!.name).toBe('Ein Gedi')
  })

  it('returns null when not found', async () => {
    mockDb.query.mockResolvedValue({ rows: [] })
    const result = await getLocationById(999)
    expect(result).toBeNull()
  })

  it('always reads the DB, never a cached copy (edits must show at once)', async () => {
    mockCacheGet.mockReturnValue(sampleRow)
    mockDb.query.mockResolvedValue({ rows: [{ ...sampleRow, name: 'Fresh' }] })
    const result = await getLocationById(1)
    expect(mockDb.query).toHaveBeenCalled()
    expect(result!.name).toBe('Fresh')
    mockCacheGet.mockReturnValue(null)
  })
})

describe('getLocationsInBounds', () => {
  it('queries with bounds params', async () => {
    mockDb.query.mockResolvedValue({ rows: [] })
    await getLocationsInBounds({ north: 33, south: 31, east: 36, west: 34 })
    const [sql, params] = mockDb.query.mock.calls[0]
    expect(params).toContain(34) // west
    expect(params).toContain(31) // south
    expect(sql).toContain('ST_Within')
  })
})

describe('upsertLocation', () => {
  it('calls insert with ON CONFLICT', async () => {
    mockDb.query.mockResolvedValue({ rows: [{ id: 10 }] })
    const id = await upsertLocation({
      name: 'New Place', latitude: 32, longitude: 35, source: 'manual',
    })
    expect(id).toBe(10)
    const [sql] = mockDb.query.mock.calls[0]
    expect(sql).toContain('ON CONFLICT')
  })
})

describe('getLocations (filters)', () => {
  it('applies category filter', async () => {
    mockDb.query.mockResolvedValue({ rows: [] })
    await getLocations({ category: 'hiking_trail,attraction' })
    const [sql, params] = mockDb.query.mock.calls[0]
    expect(sql).toContain('ANY(')
    expect(params).toContainEqual(['hiking_trail', 'attraction'])
  })

  it('applies difficulty filter', async () => {
    mockDb.query.mockResolvedValue({ rows: [] })
    await getLocations({ difficulty: 'easy' })
    const [sql] = mockDb.query.mock.calls[0]
    expect(sql).toContain('difficulty')
  })

  it('applies boolean feature flags', async () => {
    mockDb.query.mockResolvedValue({ rows: [] })
    await getLocations({ has_water: true, has_shade: true, accessible: true })
    const [sql] = mockDb.query.mock.calls[0]
    expect(sql).toContain('has_water = TRUE')
    expect(sql).toContain('has_shade = TRUE')
    expect(sql).toContain('accessible = TRUE')
  })

  it('adds distance column and proximity sort when coords provided', async () => {
    mockDb.query.mockResolvedValue({ rows: [{ ...sampleRow, distance_meters: '1500.5' }] })
    const result = await getLocations({ user_lat: 31.5, user_lng: 35 })
    const [sql] = mockDb.query.mock.calls[0]
    expect(sql).toContain('ST_Distance')
    expect(sql).toContain('distance_meters ASC')
    expect(result[0].distance_meters).toBe(1500.5)
  })

  it('adds radius filter when coords and radius provided', async () => {
    mockDb.query.mockResolvedValue({ rows: [] })
    await getLocations({ user_lat: 31.5, user_lng: 35, radius: 5000 })
    const [sql] = mockDb.query.mock.calls[0]
    expect(sql).toContain('ST_DWithin')
  })

  it('sorts by ratings enough people gave, and lists only full places when asked', async () => {
    mockDb.query.mockResolvedValue({ rows: [] })
    await getLocations({})
    await getLocations({ complete: true })
    const [all, complete] = mockDb.query.mock.calls.map((c) => c[0] as string)
    expect(all).toContain('COALESCE(l.google_rating_count, 0) >= 5')
    expect(all).not.toContain('LENGTH(TRIM')
    expect(complete).toMatch(/WHERE[\s\S]*IS NOT NULL AND LENGTH\(TRIM/)
  })

  it('applies multi-word search split condition', async () => {
    mockDb.query.mockResolvedValue({ rows: [] })
    await getLocations({ search: 'מעיין ירושלים' })
    const [sql] = mockDb.query.mock.calls[0]
    expect(sql).toContain('AND')
  })
})

describe('getFilteredCount', () => {
  it('returns count from DB', async () => {
    mockDb.query.mockResolvedValue({ rows: [{ n: '42' }] })
    const result = await getFilteredCount({})
    expect(result).toBe(42)
  })

  it('returns cached count without hitting DB', async () => {
    mockCacheGet.mockReturnValue(10)
    const result = await getFilteredCount({})
    expect(result).toBe(10)
    expect(mockDb.query).not.toHaveBeenCalled()
  })

  it('applies radius filter to count query', async () => {
    mockDb.query.mockResolvedValue({ rows: [{ n: '5' }] })
    await getFilteredCount({ user_lat: 31.5, user_lng: 35, radius: 3000 })
    const [sql] = mockDb.query.mock.calls[0]
    expect(sql).toContain('ST_DWithin')
  })
})

describe('getLocationMeta', () => {
  it('returns categories, difficulties, and total count', async () => {
    mockDb.query.mockResolvedValue({
      rows: [{ categories: ['טבע', 'מורשת'], difficulties: ['easy', 'moderate'], total_count: 150 }],
    })
    const result = await getLocationMeta()
    expect(result.categories).toContain('טבע')
    expect(result.total_count).toBe(150)
    expect(mockCacheSet).toHaveBeenCalled()
  })

  it('returns cached result', async () => {
    const cached = { categories: [], difficulties: [], total_count: 0 }
    mockCacheGet.mockReturnValue(cached)
    const result = await getLocationMeta()
    expect(result).toBe(cached)
    expect(mockDb.query).not.toHaveBeenCalled()
  })
})

describe('getNearbyLocations', () => {
  it('throws NOT_FOUND when location does not exist', async () => {
    mockDb.query.mockResolvedValue({ rows: [] }) // getLocationById returns null
    await expect(getNearbyLocations(999)).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('returns nearby locations with distance', async () => {
    mockDb.query
      .mockResolvedValueOnce({ rows: [sampleRow] }) // getLocationById
      .mockResolvedValueOnce({ rows: [{ ...sampleRow, id: 2, distance_meters: '800' }] })
    mockCacheGet.mockReturnValueOnce(null)
    const result = await getNearbyLocations(1)
    expect(result).toHaveLength(1)
    expect(result[0].distance_meters).toBe(800)
  })

  it('returns cached nearby result', async () => {
    const cached = [{ ...sampleRow, distance_meters: 500 }]
    mockCacheGet.mockReturnValueOnce(cached)
    const result = await getNearbyLocations(1)
    expect(result).toBe(cached)
    expect(mockDb.query).not.toHaveBeenCalled()
  })
})

describe('getFeaturedLocations', () => {
  it('returns featured locations', async () => {
    mockDb.query.mockResolvedValue({ rows: [sampleRow] })
    const result = await getFeaturedLocations()
    expect(result).toHaveLength(1)
    const [sql] = mockDb.query.mock.calls[0]
    expect(sql).toContain('is_featured = TRUE')
  })

  it('falls back to top-rated when is_featured column missing', async () => {
    const colError = Object.assign(new Error('column missing'), { code: '42703' })
    mockDb.query
      .mockRejectedValueOnce(colError)
      .mockResolvedValueOnce({ rows: [sampleRow] })
    const result = await getFeaturedLocations()
    expect(result).toHaveLength(1)
    expect(mockDb.query).toHaveBeenCalledTimes(2)
  })

  it('rethrows non-column errors', async () => {
    mockDb.query.mockRejectedValue(new Error('connection error'))
    await expect(getFeaturedLocations()).rejects.toThrow('connection error')
  })

  it('returns cached result', async () => {
    mockCacheGet.mockReturnValue([sampleRow])
    await getFeaturedLocations()
    expect(mockDb.query).not.toHaveBeenCalled()
  })
})

describe('getNearbyUserLocations', () => {
  it('returns locations near user coordinates', async () => {
    mockDb.query.mockResolvedValue({ rows: [{ ...sampleRow, distance_meters: '2000' }] })
    const result = await getNearbyUserLocations(31.5, 35)
    expect(result).toHaveLength(1)
    expect(result[0].distance_meters).toBe(2000)
    const [sql] = mockDb.query.mock.calls[0]
    expect(sql).toContain('ST_DWithin')
  })

  it('returns cached result', async () => {
    const cached = [{ ...sampleRow, distance_meters: 100 }]
    mockCacheGet.mockReturnValue(cached)
    const result = await getNearbyUserLocations(31.5, 35)
    expect(result).toBe(cached)
    expect(mockDb.query).not.toHaveBeenCalled()
  })
})

describe('getLocationClusters', () => {
  it('returns clusters without bounds', async () => {
    mockDb.query.mockResolvedValue({
      rows: [{ lat: '31.5', lng: '35.0', count: '5', ids: [1, 2, 3, 4, 5], category: 'טבע' }],
    })
    const result = await getLocationClusters()
    expect(result).toHaveLength(1)
    expect(result[0].count).toBe(5)
    expect(result[0].lat).toBe(31.5)
    const [sql] = mockDb.query.mock.calls[0]
    expect(sql).not.toContain('WHERE')
  })

  it('adds WHERE clause when bounds provided', async () => {
    mockDb.query.mockResolvedValue({ rows: [] })
    await getLocationClusters({ north: 33, south: 31, east: 36, west: 34 })
    const [sql] = mockDb.query.mock.calls[0]
    expect(sql).toContain('WHERE ST_Within')
  })
})

describe('getTotalCount', () => {
  it('returns total count of locations', async () => {
    mockDb.query.mockResolvedValue({ rows: [{ count: '350' }] })
    const result = await getTotalCount()
    expect(result).toBe(350)
  })
})

describe('updateLocation', () => {
  it('updates allowed fields and returns location', async () => {
    mockDb.query.mockResolvedValue({ rows: [sampleRow] })
    const result = await updateLocation(1, { name: 'Updated Name', difficulty: 'easy' })
    expect(result.name).toBe('Ein Gedi')
    const [sql] = mockDb.query.mock.calls[0]
    expect(sql).toContain('UPDATE locations')
    expect(sql).toContain('name = $')
  })

  it('throws VALIDATION_ERROR when no fields provided', async () => {
    await expect(updateLocation(1, {})).rejects.toMatchObject({ code: 'VALIDATION_ERROR' })
  })

  it('throws NOT_FOUND when location does not exist', async () => {
    mockDb.query.mockResolvedValue({ rows: [] })
    await expect(updateLocation(999, { name: 'X' })).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('serializes images array to JSON', async () => {
    mockDb.query.mockResolvedValue({ rows: [sampleRow] })
    await updateLocation(1, { images: ['img1.jpg', 'img2.jpg'] })
    const [, params] = mockDb.query.mock.calls[0]
    expect(params).toContain(JSON.stringify(['img1.jpg', 'img2.jpg']))
  })

  it('rebuilds geom from the NEW coordinates when latitude/longitude change', async () => {
    mockDb.query.mockResolvedValue({ rows: [sampleRow] })
    await updateLocation(1, { latitude: 31.5, longitude: 35.1 })
    const [sql, params] = mockDb.query.mock.calls[0]
    expect(sql).toMatch(/geom = ST_SetSRID\(ST_MakePoint\(COALESCE\(\$(\d+)::float8, longitude::float8\), COALESCE\(\$(\d+)::float8, latitude::float8\)\), 4326\)::geography/)
    const [, lngIdx, latIdx] = /COALESCE\(\$(\d+)::float8, longitude.*COALESCE\(\$(\d+)::float8, latitude/.exec(sql)!
    expect(params[Number(lngIdx) - 1]).toBe(35.1)
    expect(params[Number(latIdx) - 1]).toBe(31.5)
    expect(params.at(-1)).toBe(1) // id stays last
    expect(sql).toContain('coords_verified = TRUE') // a person placed the point
  })

  it('clears description_source when a person edits the description', async () => {
    mockDb.query.mockResolvedValue({ rows: [sampleRow] })
    await updateLocation(1, { description: 'נכתב ידנית' })
    const [sql] = mockDb.query.mock.calls[0]
    expect(sql).toContain('description_source = NULL')
    expect(sql).toContain('description_source_url = NULL')

    mockDb.query.mockClear()
    await updateLocation(1, { name: 'x' })
    expect(mockDb.query.mock.calls[0][0]).not.toContain('description_source')
  })

  it('maps description_source fields from the row', async () => {
    mockDb.query.mockResolvedValue({ rows: [{ ...sampleRow, description_source: 'wikipedia', description_source_url: 'https://he.wikipedia.org/wiki/x' }] })
    const loc = await updateLocation(1, { name: 'x' })
    expect(loc.description_source).toBe('wikipedia')
    expect(loc.description_source_url).toBe('https://he.wikipedia.org/wiki/x')
  })

  it('keeps the other coordinate when only one changes, and leaves geom alone otherwise', async () => {
    mockDb.query.mockResolvedValue({ rows: [sampleRow] })
    await updateLocation(1, { latitude: 31.5 })
    const [sql, params] = mockDb.query.mock.calls[0]
    expect(sql).toContain('geom = ')
    expect(params).toContain(null) // longitude param → COALESCE falls back to the current column

    mockDb.query.mockClear()
    await updateLocation(1, { name: 'x' })
    expect(mockDb.query.mock.calls[0][0]).not.toContain('geom')
  })
})

describe('deleteLocation', () => {
  it('returns true when location was deleted', async () => {
    mockDb.query.mockResolvedValue({ rows: [{ id: 1 }] })
    const result = await deleteLocation(1)
    expect(result).toBe(true)
  })

  it('returns false when location not found', async () => {
    mockDb.query.mockResolvedValue({ rows: [] })
    const result = await deleteLocation(999)
    expect(result).toBe(false)
  })

  it('deletes the files of the place, its community media and its submission', async () => {
    const del = deleteStoredMediaFiles as ReturnType<typeof vi.fn>
    del.mockClear()
    mockDb.query.mockResolvedValue({ rows: [{
      main_image: 'https://m/a.jpg', images: ['https://m/a.jpg', 'https://m/b.jpg'],
      media: ['https://m/c.jpg'], cp_photos: ['https://m/a.jpg', 'https://m/d.jpg'],
    }] })
    await deleteLocation(5)
    const sql = mockDb.query.mock.calls.at(-1)![0] as string
    expect(sql).toContain('DELETE FROM locations')
    expect(sql).toContain("UPDATE community_pois c SET photos = '[]'::jsonb")
    expect(del).toHaveBeenCalledWith(['https://m/a.jpg', 'https://m/a.jpg', 'https://m/b.jpg', 'https://m/c.jpg', 'https://m/a.jpg', 'https://m/d.jpg'])
  })
})

describe('rowToLocation image/main_image branches', () => {
  it('uses images array directly when already an array', async () => {
    const rowWithArrayImages = {
      ...sampleRow,
      images: ['img1.jpg', 'img2.jpg'],  // already an array — covers Array.isArray branch
      main_image: null,
    }
    mockDb.query.mockResolvedValue({ rows: [rowWithArrayImages] })
    const result = await getLocationById(1)
    expect(result!.main_image).toBe('img1.jpg')   // covers images[0] fallback
    expect(result!.images).toEqual(['img1.jpg', 'img2.jpg'])
  })

  it('falls back to empty string when images is empty and main_image is null', async () => {
    mockDb.query.mockResolvedValue({ rows: [{ ...sampleRow, images: '[]', main_image: null }] })
    const result = await getLocationById(1)
    expect(result!.main_image).toBe('')
  })
})

describe('place images', () => {
  it('removedImageUrls lists only the URLs the place no longer uses', () => {
    expect(removedImageUrls('a', ['a', 'b', 'c'], 'b', ['b'])).toEqual(['a', 'c'])
    expect(removedImageUrls('a', '["a","b"]', 'b', '["a","b"]')).toEqual([])
    expect(removedImageUrls(null, [], '', [])).toEqual([])
  })

  it('updateLocation cleans up the files of images taken off the place', async () => {
    const del = deleteStoredMediaFile as ReturnType<typeof vi.fn>
    del.mockClear()
    mockDb.query.mockResolvedValue({ rows: [{
      ...sampleRow, main_image: 'https://m/b.jpg', images: ['https://m/b.jpg'],
      old_main_image: 'https://m/a.jpg', old_images: ['https://m/a.jpg', 'https://m/b.jpg'],
    }] })
    const result = await updateLocation(1, { main_image: 'https://m/b.jpg', images: ['https://m/b.jpg'] })
    expect(mockDb.query.mock.calls.at(-1)![0]).toContain('WITH old AS')
    expect(cacheDeletePrefix).toHaveBeenCalledWith('locations:')
    expect(del).toHaveBeenCalledTimes(1)
    expect(del).toHaveBeenCalledWith('https://m/a.jpg')
    expect(result.main_image).toBe('https://m/b.jpg')
  })

  it('list cards fall back to the newest community photo, without the place photo credit', () => {
    expect(LIST_COLUMNS).toContain('FROM location_media m')
    expect(LIST_COLUMNS).toMatch(/CASE WHEN .* IS NULL THEN NULL ELSE l.photo_credit END AS photo_credit/)
  })
})
