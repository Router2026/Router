import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/db/raw-client', () => ({ rawDb: { query: vi.fn() } }))

import { aiSearchRoutes } from './route-ai-search'
import type { PublicTrip } from './public-trips-service'

const trip = (id: number, title: string, group_type: string) => ({ id, title, group_type, created_at: new Date(id), locations: [], views_count: 0, saves_count: 0 }) as unknown as PublicTrip
const all = [trip(1, 'מפלים', 'זוג'), trip(2, 'יער', 'משפחה')]
const client = (matches: unknown, stop_reason = 'end_turn') => ({ messages: { parse: vi.fn(async () => ({ stop_reason, usage: {}, parsed_output: { matches } })) } }) as never

describe('AI search over community routes', () => {
  it('returns only routes that exist, once each, with the reason', async () => {
    const r = await aiSearchRoutes(all, 'יום רומנטי', true, { client: client([{ id: 1, reason: 'מסלול לזוג' }, { id: 1, reason: 'שוב' }, { id: 777, reason: 'המצאה' }]) })
    expect(r).toMatchObject({ used_ai: true, matches: [{ trip: { id: 1 }, reason: 'מסלול לזוג' }] })
    expect(r.matches).toHaveLength(1)
  })
  it('sends the request as data', async () => {
    const c = client([]) as unknown as { messages: { parse: ReturnType<typeof vi.fn> } }
    await aiSearchRoutes(all, 'זוג', true, { client: c as never })
    expect(c.messages.parse.mock.calls[0][0].messages[0].content).toContain('<request>זוג</request>')
  })
  it('without a model (budget spent) or when it fails, the plain search answers', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await aiSearchRoutes(all, 'זוג', false)).toMatchObject({ used_ai: false, matches: [{ trip: { id: 1 }, reason: null }] })
    expect(await aiSearchRoutes(all, 'זוג', true, { client: client([], 'refusal') })).toMatchObject({ used_ai: false, matches: [{ trip: { id: 1 } }] })
  })
})
