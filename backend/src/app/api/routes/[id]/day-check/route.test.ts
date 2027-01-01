import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth/tokens', () => ({ getUserFromRequest: vi.fn(async () => null) }))
vi.mock('@/lib/auth/rate-limit', () => ({ checkRateLimit: vi.fn(async () => true), clientIp: () => '1.1.1.1' }))
vi.mock('@/lib/routes/route-service', () => ({ getRouteById: vi.fn(), canViewRoute: vi.fn() }))
vi.mock('@/lib/trip-agents/trip-day-check', () => ({ checkTripDay: vi.fn(async () => ({ date: '2026-12-27', alerts: [], weatherChecked: true })) }))

import { GET } from './route'
import { canViewRoute, getRouteById } from '@/lib/routes/route-service'
import { checkTripDay } from '@/lib/trip-agents/trip-day-check'

const call = (q = '', id = '5') => GET(new NextRequest(`http://localhost/api/routes/${id}/day-check${q}`), { params: Promise.resolve({ id }) })

beforeEach(() => { vi.clearAllMocks(); vi.mocked(getRouteById).mockResolvedValue({ id: 5, stops: [] } as never) })

describe('GET /api/routes/:id/day-check', () => {
  it('answers 404 to whoever may not open the route', async () => {
    vi.mocked(canViewRoute).mockResolvedValue(false)
    expect((await call()).status).toBe(404)
    expect(checkTripDay).not.toHaveBeenCalled()
  })
  it('checks the day asked for, with a share key', async () => {
    vi.mocked(canViewRoute).mockResolvedValue(true)
    expect((await call('?date=2026-12-27&s=KEY')).status).toBe(200)
    expect(vi.mocked(canViewRoute).mock.calls[0][2]).toBe('KEY')
    expect(vi.mocked(checkTripDay).mock.calls[0][1]).toBe('2026-12-27')
  })
  it('refuses a bad date or id', async () => {
    expect((await call('?date=tomorrow')).status).toBe(400)
    expect((await call('', 'x')).status).toBe(400)
  })
})
