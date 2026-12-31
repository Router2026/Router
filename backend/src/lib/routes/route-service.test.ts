import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/db/raw-client', () => ({
  rawDb: { query: vi.fn() },
}))

import { rawDb } from '@/lib/db/raw-client'
import { getRoutes, getRouteById, createRoute, deleteRoute, canViewRoute, withShareKey, forOutsiders, frameFor } from './route-service'
import { routeNameProblem } from './route-name'
import { shareKey } from './share-link'

process.env.JWT_SECRET ??= 'test-secret'

const mockDb = rawDb as unknown as { query: ReturnType<typeof vi.fn> }

const sampleRoute = {
  id: 1, name: 'Galilee Loop', description: null, region_id: 1,
  region: 'צפון', user_id: 5, total_duration_hours: '6',
  difficulty: 'בינוני', group_type: 'משפחה', style: 'טבע',
  created_at: new Date(),
}

const sampleStop = {
  id: 10, route_id: 1, location_id: 100, poi_name: 'Ein Gedi',
  order_index: 0, arrival_time: '09:00', duration_minutes: 90,
  smart_insight: null, location_name: 'Ein Gedi',
}

beforeEach(() => {
  vi.resetAllMocks()
})

describe('getRoutes', () => {
  it('returns all routes without userId filter', async () => {
    mockDb.query
      .mockResolvedValueOnce({ rows: [sampleRoute] })
      .mockResolvedValueOnce({ rows: [sampleStop] })
    const result = await getRoutes()
    expect(result).toHaveLength(1)
    expect(result[0].name).toBe('Galilee Loop')
    expect(result[0].total_duration_hours).toBe(6)
    // First query should not have WHERE clause
    const [sql] = mockDb.query.mock.calls[0]
    expect(sql).not.toContain('WHERE r.user_id')
  })

  it('filters by userId when provided', async () => {
    mockDb.query
      .mockResolvedValueOnce({ rows: [sampleRoute] })
      .mockResolvedValueOnce({ rows: [] })
    await getRoutes(5)
    const [sql] = mockDb.query.mock.calls[0]
    expect(sql).toContain('WHERE r.user_id = $1')
  })

  it('attaches stops to their routes', async () => {
    mockDb.query
      .mockResolvedValueOnce({ rows: [sampleRoute] })
      .mockResolvedValueOnce({ rows: [sampleStop] })
    const result = await getRoutes()
    expect(result[0].stops).toHaveLength(1)
    expect(result[0].stops[0].poi_name).toBe('Ein Gedi')
  })

  it('returns empty array when no routes', async () => {
    mockDb.query.mockResolvedValueOnce({ rows: [] })
    const result = await getRoutes()
    expect(result).toEqual([])
  })
})

describe('getRouteById', () => {
  it('returns route with stops', async () => {
    mockDb.query
      .mockResolvedValueOnce({ rows: [sampleRoute] })
      .mockResolvedValueOnce({ rows: [sampleStop] })
    const result = await getRouteById(1)
    expect(result).not.toBeNull()
    expect(result!.id).toBe(1)
    expect(result!.stops).toHaveLength(1)
  })

  it('returns null when not found', async () => {
    mockDb.query.mockResolvedValueOnce({ rows: [] })
    const result = await getRouteById(999)
    expect(result).toBeNull()
  })
})

describe('deleteRoute', () => {
  it('calls DELETE query with correct id', async () => {
    mockDb.query.mockResolvedValue({ rows: [] })
    await deleteRoute(42)
    const [sql, params] = mockDb.query.mock.calls[0]
    expect(sql).toContain('DELETE FROM routes')
    expect(params).toContain(42)
  })
})

describe('createRoute', () => {
  it('inserts route and stops, returns created route', async () => {
    const newRoute = { ...sampleRoute, id: 2 }
    mockDb.query
      .mockResolvedValueOnce({ rows: [newRoute] })  // INSERT route
      .mockResolvedValueOnce({ rows: [] })           // INSERT stop
      .mockResolvedValueOnce({ rows: [newRoute] })   // getRouteById query 1
      .mockResolvedValueOnce({ rows: [] })           // getRouteById query 2 (stops)

    const result = await createRoute({
      name: 'Test Route',
      stops: [{ order_index: 0, arrival_time: '09:00', duration_minutes: 60, poi_name: 'Stop 1' }],
    })
    expect(result).not.toBeNull()
    const insertCall = mockDb.query.mock.calls[0]
    expect(insertCall[0]).toContain('INSERT INTO routes')
  })

  it('creates route with no stops', async () => {
    const newRoute = { ...sampleRoute, id: 3 }
    mockDb.query
      .mockResolvedValueOnce({ rows: [newRoute] })
      .mockResolvedValueOnce({ rows: [newRoute] })
      .mockResolvedValueOnce({ rows: [] })
    const result = await createRoute({ name: 'Empty Route' })
    expect(result).not.toBeNull()
    expect(mockDb.query).toHaveBeenCalledTimes(3) // INSERT + 2x getRouteById
  })

  it('names a route, and does not claim a difficulty or an audience nobody gave', async () => {
    const newRoute = { ...sampleRoute, id: 4 }
    mockDb.query
      .mockResolvedValueOnce({ rows: [newRoute] })
      .mockResolvedValueOnce({ rows: [newRoute] })
      .mockResolvedValueOnce({ rows: [] })
    await createRoute({})
    const [, params] = mockDb.query.mock.calls[0]
    expect(params[0]).toBe('מסלול חדש')   // default name
    expect(params.slice(4, 6)).toEqual([null, null])
    expect(mockDb.query.mock.calls[0][0]).toContain('planned_by')
    expect(params).toContain('manual')
  })

  it('throws when getRouteById returns null after insert', async () => {
    mockDb.query
      .mockResolvedValueOnce({ rows: [{ ...sampleRoute, id: 5 }] }) // INSERT
      .mockResolvedValueOnce({ rows: [] })                           // getRouteById → null
    await expect(createRoute({ name: 'Broken' })).rejects.toThrow('Failed to retrieve created route')
  })

  it('inserts multiple stops with correct order_index', async () => {
    const newRoute = { ...sampleRoute, id: 6 }
    const stops = [
      { order_index: 0, arrival_time: '09:00', duration_minutes: 60 },
      { order_index: 1, arrival_time: '11:00', duration_minutes: 90, reason: 'מים בצהריים' },
    ]
    mockDb.query
      .mockResolvedValueOnce({ rows: [newRoute] })  // INSERT route
      .mockResolvedValueOnce({ rows: [] })           // Bulk INSERT both stops (single query)
      .mockResolvedValueOnce({ rows: [newRoute] })   // getRouteById routes
      .mockResolvedValueOnce({ rows: [] })           // getRouteById stops
    await createRoute({ name: 'Multi-stop', stops })
    // call 0 = INSERT route, call 1 = single bulk INSERT for all stops
    // params layout per stop (8 each): [routeId, loc_id, poi_name, order_index, arrival, duration, insight, reason]
    const bulkParams = mockDb.query.mock.calls[1][1] as unknown[]
    expect(bulkParams[3]).toBe(0)   // first stop order_index (param index 3)
    expect(bulkParams[11]).toBe(1)  // second stop order_index (param index 11)
    expect(bulkParams[7]).toBeNull()             // no reason on a hand-built stop
    expect(bulkParams[15]).toBe('מים בצהריים')   // second stop reason
  })
})

describe('stop poi_name fallback branches', () => {
  it('getRoutes: uses location_name when poi_name is null', async () => {
    const stopWithNoPoiName = { ...sampleStop, poi_name: null, location_name: 'Fallback Name' }
    mockDb.query
      .mockResolvedValueOnce({ rows: [sampleRoute] })
      .mockResolvedValueOnce({ rows: [stopWithNoPoiName] })
    const result = await getRoutes()
    expect(result[0].stops[0].poi_name).toBe('Fallback Name')
  })

  it('getRoutes: uses empty string when both poi_name and location_name are null', async () => {
    const stopBothNull = { ...sampleStop, poi_name: null, location_name: null }
    mockDb.query
      .mockResolvedValueOnce({ rows: [sampleRoute] })
      .mockResolvedValueOnce({ rows: [stopBothNull] })
    const result = await getRoutes()
    expect(result[0].stops[0].poi_name).toBe('')
  })

  it('getRouteById: uses location_name when poi_name is null', async () => {
    const stopWithNoPoiName = { ...sampleStop, poi_name: null, location_name: 'Named via loc', latitude: null, longitude: null }
    mockDb.query
      .mockResolvedValueOnce({ rows: [sampleRoute] })
      .mockResolvedValueOnce({ rows: [stopWithNoPoiName] })
    const result = await getRouteById(1)
    expect(result!.stops[0].poi_name).toBe('Named via loc')
  })
})

describe('canViewRoute', () => {
  const priv = { id: 1, user_id: 5, is_public: false, link_shared: false, share_version: 1 }
  const shared = { ...priv, link_shared: true }

  it('opens published and ownerless routes to anyone', async () => {
    expect(await canViewRoute({ ...priv, is_public: true }, null)).toBe(true)
    expect(await canViewRoute({ ...priv, user_id: undefined }, null)).toBe(true)
    expect(mockDb.query).not.toHaveBeenCalled()
  })

  it('opens a shared route to anyone with the link key', async () => {
    expect(await canViewRoute(shared, null, shareKey(1, 1))).toBe(true)
    expect(mockDb.query).not.toHaveBeenCalled()
  })

  it('keeps a shared route closed without the key, or with another route\'s key', async () => {
    // The old hole: shared routes were readable by counting ids.
    expect(await canViewRoute(shared, null)).toBe(false)
    expect(await canViewRoute(shared, null, shareKey(2, 1))).toBe(false)
    expect(await canViewRoute(shared, null, 'x'.repeat(22))).toBe(false)
  })

  it('rejects a key from before "stop sharing" and any key while sharing is off', async () => {
    expect(await canViewRoute({ ...shared, share_version: 2 }, null, shareKey(1, 1))).toBe(false)
    expect(await canViewRoute(priv, null, shareKey(1, 1))).toBe(false)
  })

  it('lets the owner and admins see a private route without a lookup', async () => {
    expect(await canViewRoute(priv, { id: 5 })).toBe(true)
    expect(await canViewRoute(priv, { id: 9, is_admin: true })).toBe(true)
    expect(mockDb.query).not.toHaveBeenCalled()
  })

  it('hides a private route from strangers and the signed out', async () => {
    expect(await canViewRoute(priv, null)).toBe(false)
    mockDb.query.mockResolvedValueOnce({ rows: [] })
    expect(await canViewRoute(priv, { id: 9 })).toBe(false)
  })

  it('lets members who joined see it', async () => {
    mockDb.query.mockResolvedValueOnce({ rows: [{ '?column?': 1 }] })
    expect(await canViewRoute(priv, { id: 9 })).toBe(true)
    expect(mockDb.query.mock.calls[0][1]).toEqual([1, 9])
  })
})

describe('share key in responses', () => {
  it('gives the route\'s people the key and never the version', () => {
    const out = withShareKey({ id: 1, share_version: 3, name: 'x' })
    expect(out).toEqual({ id: 1, name: 'x', share_key: shareKey(1, 3) })
  })

  it('gives everyone else neither', () => {
    expect(forOutsiders({ id: 1, share_version: 3, name: 'x' })).toEqual({ id: 1, name: 'x' })
  })
})

describe('routeNameProblem', () => {
  it('rejects missing, blank and one-letter names', () => {
    expect(routeNameProblem(undefined)).not.toBeNull()
    expect(routeNameProblem('   ')).not.toBeNull()
    expect(routeNameProblem(' א ')).not.toBeNull()
  })
  it('rejects names over the limit', () => {
    expect(routeNameProblem('א'.repeat(121))).not.toBeNull()
  })
  it('accepts a normal name, ignoring outer spaces', () => {
    expect(routeNameProblem('  טיול בגליל  ')).toBeNull()
  })
})

describe('day frame, pinned stops and own positions (migration 0035)', () => {
  const frame = { departure: { label: 'קרית אתא', lat: 32.8, lng: 35.1, time: '08:00', junk: 1 }, arrival: { label: 'x', lat: 'no', lng: 35, time: '17:00' } }
  const saved = () => mockDb.query
    .mockResolvedValueOnce({ rows: [{ ...sampleRoute, id: 7 }] })
    .mockResolvedValueOnce({ rows: [] })
    .mockResolvedValueOnce({ rows: [{ ...sampleRoute, id: 7 }] })
    .mockResolvedValueOnce({ rows: [] })

  it('saves them, keeping only known valid fields', async () => {
    saved()
    await createRoute({
      name: 'x', day_frame: frame as never,
      stops: [
        { order_index: 0, arrival_time: '09:00', duration_minutes: 60, location_id: 5, latitude: 1, longitude: 2 },
        { order_index: 1, arrival_time: '12:00', duration_minutes: 60, poi_name: 'יקב', latitude: 32.7, longitude: 35.13, is_pinned: true },
      ],
    })
    const [routeSql, routeParams] = mockDb.query.mock.calls[0]
    expect(routeSql).toContain('day_frame')
    expect(JSON.parse(routeParams.find((p: unknown) => typeof p === 'string' && p.startsWith('{')))).toEqual({ departure: { label: 'קרית אתא', lat: 32.8, lng: 35.1, time: '08:00' }, arrival: null })
    const [stopSql, params] = mockDb.query.mock.calls[1]
    expect(stopSql).toContain('custom_lat, custom_lng, is_pinned')
    expect(params.slice(8, 11)).toEqual([null, null, false]) // a DB place keeps its own position
    expect(params.slice(19, 22)).toEqual([32.7, 35.13, true])
  })

  it('does not name the new columns for a trip that does not use them', async () => {
    saved()
    await createRoute({ name: 'x', stops: [{ order_index: 0, arrival_time: '09:00', duration_minutes: 60, location_id: 5 }] })
    expect(mockDb.query.mock.calls[0][0]).not.toContain('day_frame')
    expect(mockDb.query.mock.calls[1][0]).not.toContain('is_pinned')
  })

  it('reads an own position back, not that of a place with the same name', async () => {
    mockDb.query
      .mockResolvedValueOnce({ rows: [sampleRoute] })
      .mockResolvedValueOnce({ rows: [{ ...sampleStop, location_id: null, latitude: 1, longitude: 2, main_image: 'other.jpg', custom_lat: 32.7, custom_lng: 35.13 }] })
    expect((await getRouteById(1))!.stops[0]).toMatchObject({ latitude: 32.7, longitude: 35.13, main_image: null })
  })

  it('never shows the start and end point to people outside the route', () => {
    expect(forOutsiders({ id: 1, share_version: 2, day_frame: frame })).toEqual({ id: 1 })
  })

  it('gives the place to the owner only; members and admins get the times', async () => {
    const full = { departure: { label: 'קרית אתא', lat: 32.8, lng: 35.1, time: '08:00' }, arrival: { label: 'קרית אתא', lat: 32.8, lng: 35.1, time: '16:00', drive_minutes: 40 } }
    const route = { user_id: 5, day_frame: full }
    const times = { departure: { time: '08:00' }, arrival: { time: '16:00' } }
    expect(frameFor(route, 5).day_frame).toEqual(full)
    expect(frameFor(route, 6).day_frame).toEqual(times)
    expect(frameFor(route, null).day_frame).toEqual(times)
    expect(frameFor({ user_id: null, day_frame: full }, null).day_frame).toEqual(times)

    const list = (userId?: number, viewerId?: number) => {
      mockDb.query.mockResolvedValueOnce({ rows: [{ ...sampleRoute, user_id: 5, day_frame: full }] }).mockResolvedValueOnce({ rows: [] })
      return getRoutes(userId, viewerId)
    }
    expect((await list(5))[0].day_frame).toEqual(full)
    expect((await list(6))[0].day_frame).toEqual(times) // a trip they joined
    expect((await list(undefined, 9))[0].day_frame).toEqual(times) // an admin's list of everyone's trips
  })
})
