import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('@/lib/db/raw-client', () => ({ rawDb: { query: vi.fn(), getClient: vi.fn() } }))
vi.mock('./plans', async (orig) => ({ ...(await orig<typeof import('./plans')>()), PAID_FEATURES: ['ai_planner'] }))

import { rawDb } from '@/lib/db/raw-client'
import { canUse, getBillingStatus, getUserPlan, applySubscriptionEvent } from './entitlements'

const query = rawDb.query as unknown as ReturnType<typeof vi.fn>
const getClient = rawDb.getClient as unknown as ReturnType<typeof vi.fn>

beforeEach(() => { vi.clearAllMocks(); delete process.env.PAYMENTS_ENABLED })
afterEach(() => { delete process.env.PAYMENTS_ENABLED })

describe('payments off (the default)', () => {
  it('allows every feature without reading the database', async () => {
    expect(await canUse(1, 'ai_planner')).toBe(true)
    expect(await canUse(null, 'ai_planner')).toBe(true)
    expect(query).not.toHaveBeenCalled()
  })
  it('reports free and no paid features', async () => {
    expect(await getBillingStatus(1)).toEqual({ payments_enabled: false, checkout_available: false, plan: 'free', paid_features: [] })
    expect(query).not.toHaveBeenCalled()
  })
})

describe('payments on', () => {
  beforeEach(() => { process.env.PAYMENTS_ENABLED = 'true' })
  it('keeps features that are not paid open', async () => {
    expect(await canUse(null, 'group_plans')).toBe(true)
  })
  it('locks a paid feature for free users and guests', async () => {
    query.mockResolvedValue({ rows: [{ plan: 'free', plan_expires_at: null }] })
    expect(await canUse(1, 'ai_planner')).toBe(false)
    expect(await canUse(null, 'ai_planner')).toBe(false)
  })
  it('opens it for an active pro plan', async () => {
    query.mockResolvedValue({ rows: [{ plan: 'pro', plan_expires_at: new Date(Date.now() + 86_400_000) }] })
    expect(await canUse(1, 'ai_planner')).toBe(true)
  })
  it('treats an expired pro plan as free', async () => {
    query.mockResolvedValue({ rows: [{ plan: 'pro', plan_expires_at: new Date(Date.now() - 1000) }] })
    expect(await getUserPlan(1)).toBe('free')
  })
  it('has no checkout without a provider', async () => {
    query.mockResolvedValue({ rows: [{ plan: 'free', plan_expires_at: null }] })
    expect((await getBillingStatus(1)).checkout_available).toBe(false)
  })
})

describe('applySubscriptionEvent', () => {
  it('upserts the subscription and sets the plan in one transaction', async () => {
    const q = vi.fn().mockResolvedValue({ rows: [] })
    const release = vi.fn()
    getClient.mockResolvedValue({ query: q, release })
    const end = new Date('2027-01-31T00:00:00Z')
    await applySubscriptionEvent({ provider: 'test', providerSubscriptionId: 's1', userId: 7, plan: 'pro', status: 'active', currentPeriodEnd: end })
    expect(q.mock.calls.map(c => String(c[0]).trim().split(/\s/)[0])).toEqual(['BEGIN', 'INSERT', 'UPDATE', 'COMMIT'])
    expect(q.mock.calls[2][1]).toEqual([7, 'pro', end])
    expect(release).toHaveBeenCalled()
  })
  it('drops to free when the subscription is canceled, and rolls back on error', async () => {
    const q = vi.fn().mockResolvedValueOnce({}).mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('db')).mockResolvedValue({})
    getClient.mockResolvedValue({ query: q, release: vi.fn() })
    await expect(applySubscriptionEvent({ provider: 'test', providerSubscriptionId: 's1', userId: 7, plan: 'pro', status: 'canceled', currentPeriodEnd: null })).rejects.toThrow('db')
    expect(q.mock.calls[2][1]).toEqual([7, 'free', null])
    expect(q.mock.calls[3][0]).toBe('ROLLBACK')
  })
})
