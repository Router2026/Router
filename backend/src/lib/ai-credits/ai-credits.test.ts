import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/db/raw-client', () => ({ rawDb: { query: vi.fn(), getClient: vi.fn() } }))
vi.mock('@/lib/notifications/notification-service', () => ({ notifyAdmins: vi.fn(), notifyUser: vi.fn() }))

import { rawDb } from '@/lib/db/raw-client'
import { notifyAdmins } from '@/lib/notifications/notification-service'
import { creditDelta } from './contributions'
import { startPlan } from './plans'
import { costUsd, maxCostUsd } from './pricing'
import { cleanSettings } from './settings'
import { AiBudgetError, aiAvailable, reserveSpend, withinBudget } from './spend'

const query = rawDb.query as ReturnType<typeof vi.fn>
beforeEach(() => { vi.clearAllMocks(); query.mockReset() })

/** Answers each statement by what it contains; anything else gets no rows. */
const db = (answers: [string, object[]][]) =>
  query.mockImplementation(async (sql: string) => ({ rows: answers.find(([part]) => sql.includes(part))?.[1] ?? [] }))
const ran = (part: string) => query.mock.calls.some(([sql]) => (sql as string).includes(part))

describe('what a call costs', () => {
  it('counts input, output and the cache at their own prices', () => {
    expect(costUsd('claude-haiku-5-5', { input_tokens: 10_000, output_tokens: 2_000 })).toBeCloseTo(0.002)
    expect(costUsd('claude-haiku-5-5', { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 10_000, cache_read_input_tokens: 10_000 })).toBeCloseTo(0.00135)
  })
  it('a long prompt and an unknown model cost more, never less', () => {
    expect(costUsd('claude-haiku-5-5', { input_tokens: 200_000, output_tokens: 0 })).toBeCloseTo(0.1)
    expect(costUsd('some-new-model', { input_tokens: 1000, output_tokens: 0 })).toBeGreaterThan(costUsd('claude-opus-5', { input_tokens: 1000, output_tokens: 0 }))
  })
  it('the reservation covers the real cost', () => {
    expect(maxCostUsd('claude-haiku-5-5', 4000, 1000)).toBeGreaterThanOrEqual(costUsd('claude-haiku-5-5', { input_tokens: 0, cache_creation_input_tokens: 4000, output_tokens: 1000 }))
  })
})

describe('the daily cap', () => {
  it('refuses the call that would pass it, and tells the admins once', async () => {
    db([['SET stopped_at', [{ day: '2026-12-31' }]]])
    await expect(reserveSpend(1)).rejects.toBeInstanceOf(AiBudgetError)
    expect(notifyAdmins).toHaveBeenCalledTimes(1)
    db([])
    await expect(reserveSpend(1)).rejects.toBeInstanceOf(AiBudgetError)
    expect(notifyAdmins).toHaveBeenCalledTimes(1)
  })
  it('warns the admins before it is reached', async () => {
    db([['SET    reserved_usd', [{ day: '2026-12-31', used: '1.7', cap: '2', warn_now: true }]], ['SET warned_at', [{ day: '2026-12-31' }]]])
    expect(await reserveSpend(0.1)).toBe('2026-12-31')
    expect(notifyAdmins).toHaveBeenCalledWith('ai_budget', expect.stringContaining('$1.70'))
  })
  it('makes no paid call when the counter cannot be read', async () => {
    query.mockRejectedValue(new Error('db down'))
    const call = vi.fn()
    await expect(withinBudget(0.01, call)).rejects.toThrow()
    expect(call).not.toHaveBeenCalled()
    expect(await aiAvailable()).toBe(false)
  })
})

describe('starting an AI plan', () => {
  const user = { id: 7 }
  const open: [string, object[]] = ['AS open', [{ open: true }]]
  const usage = (over: object): [string, object[]] => ['AS account', [{ account: 7, used: 5, resets_at: new Date('2027-01-31T22:00:00Z'), ...over }]]

  it('takes a free plan first', async () => {
    db([open, ['INSERT INTO ai_free_usage', [{ used: 1 }]]])
    expect(await startPlan(user, 'plan_form')).toHaveProperty('run')
    expect(ran('UPDATE credit_wallets')).toBe(false)
  })
  it('then a credit', async () => {
    db([open, usage({}), ['UPDATE credit_wallets', [{ id: 1 }]]])
    expect(await startPlan(user, 'plan_form')).toHaveProperty('run')
    expect(query.mock.calls.find(([sql]) => (sql as string).includes('INSERT INTO ai_runs'))![1][3]).toBe('credit')
  })
  it('then says no: how many are left, when they renew, how to earn more, and nothing about buying', async () => {
    db([open, usage({})])
    const out = await startPlan(user, 'plan_text')
    if (!('refused' in out)) throw new Error('should be refused')
    expect(out.refused).toMatchObject({ status: 429, code: 'AI_QUOTA', allowance: { free_left: 0, credits: 0 } })
    expect(out.refused.message).toMatch(/נשארו 0.*1 בפברואר.*להרוויח קרדיטים/)
    expect(out.refused.message).not.toMatch(/לקנות|לרכוש|תשלום|₪|\$/)
    expect(ran('INSERT INTO ai_runs')).toBe(false)
  })
  it('needs a verified account', async () => {
    db([open, usage({ account: null, used: null })])
    expect(await startPlan(user, 'plan_form')).toMatchObject({ refused: { status: 403, code: 'UNVERIFIED' } })
  })
  it('in the background: takes nothing at the start, one plan when it is ready, nothing when it is not', async () => {
    db([open, usage({ used: 0 }), ['AS free', [{ free: 5 }]], ['INSERT INTO ai_free_usage', [{ used: 1 }]]])
    const taken = () => query.mock.calls.filter(([sql]) => /INTO ai_free_usage|UPDATE credit_wallets/.test(sql as string)).length
    const begin = async () => { const out = await startPlan(user, 'plan_text', true); if (!('run' in out)) throw new Error('refused'); return out.run }
    await (await begin()).finish(false)
    expect(taken()).toBe(0)
    expect(ran('ai_plan_refund')).toBe(false)
    const run = await begin()
    expect(taken()).toBe(0)
    await run.finish(true); await run.finish(true)
    expect(taken()).toBe(1)
    expect(query.mock.calls.filter(([sql]) => (sql as string).includes('UPDATE ai_runs')).at(-1)![1].at(-1)).toBe('free')
  })
  it('in the background: refused at the start when there is nothing to pay with', async () => {
    db([open, usage({})])
    expect(await startPlan(user, 'plan_text', true)).toMatchObject({ refused: { code: 'AI_QUOTA' } })
  })
  it('stops for everyone past the daily cap, admins too, without taking a plan', async () => {
    db([['AS open', [{ open: false }]]])
    expect(await startPlan({ id: 1, is_admin: true }, 'plan_form')).toMatchObject({ refused: { status: 503, code: 'AI_PAUSED' } })
    expect(ran('ai_free_usage')).toBe(false)
  })
})

describe('credits for contributions', () => {
  it('gives the difference, up to what is left this month', () => {
    expect(creditDelta(2, 0, 10)).toBe(2)
    expect(creditDelta(2, 2, 10)).toBe(0)
    expect(creditDelta(2, 0, 1)).toBe(1)
    expect(creditDelta(2, 0, -3)).toBe(0)
  })
  it('takes back what was given, whatever the month cap', () => {
    expect(creditDelta(0, 2, 0)).toBe(-2)
  })
})

describe('settings', () => {
  it('accepts known keys with sane numbers only', () => {
    expect(cleanSettings({ free_monthly_plans: 3, daily_cap_usd: 1.5 })).toEqual({ free_monthly_plans: 3, daily_cap_usd: 1.5 })
    for (const bad of [null, {}, { free_monthly_plans: 1.5 }, { daily_cap_usd: -1 }, { daily_cap_usd: '5' }, { other: 1 }, { daily_cap_usd: Infinity }]) expect(cleanSettings(bad)).toBeNull()
  })
})
