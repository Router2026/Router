import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/db/raw-client', () => ({ rawDb: { query: vi.fn() } }))
vi.mock('./store', () => ({ saveProgress: vi.fn(), isRunning: vi.fn(), settleJob: vi.fn() }))
vi.mock('@/lib/notifications/notification-service', () => ({ notifyPlan: vi.fn() }))
vi.mock('@/lib/email/mailer', () => ({ canSendEmail: vi.fn(() => true), sendPlanReadyEmail: vi.fn() }))

import { sendPlanReadyEmail } from '@/lib/email/mailer'
import { notifyPlan } from '@/lib/notifications/notification-service'
import { runJob } from './run-job'
import { saveProgress, settleJob } from './store'

const job = { id: 'j', userId: 7 }
const finish = vi.fn()
const run = { id: 'r', track: <T,>(fn: () => Promise<T>) => fn(), finish }
const settled = (email: string | null = null) => vi.mocked(settleJob).mockResolvedValue({ title: 'יום בגליל', email })
const tick = () => new Promise((r) => setTimeout(r, 5))

beforeEach(() => {
  vi.clearAllMocks(); vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.mocked(saveProgress).mockResolvedValue(true); settled()
})

describe('a plan in the background', () => {
  it('saves the steps and the draft as they come, then the day; charges it and tells the user', async () => {
    await runJob(job, run, async (r, send) => {
      send({ type: 'step', step: 'search', phase: 'start' }); await tick()
      send({ type: 'step', step: 'search', phase: 'done', detail: 'מצאתי 8' }); send({ type: 'draft', data: { plan: 1 } }); await tick()
      await r!.finish(true)
      expect(finish).not.toHaveBeenCalled() // not before it is saved
      send({ type: 'result', data: { plan: { title: 'יום בגליל' } } })
    })
    const [, steps, draft] = vi.mocked(saveProgress).mock.calls.at(-1)!
    expect(steps).toMatchObject([{ step: 'search', phase: 'start' }, { phase: 'done', detail: 'מצאתי 8' }])
    expect(draft).toEqual({ plan: 1 })
    expect(settleJob).toHaveBeenCalledWith('j', { status: 'ready', title: 'יום בגליל', result: { plan: { title: 'יום בגליל' } } })
    expect(finish.mock.calls).toEqual([[true]])
    expect(notifyPlan).toHaveBeenCalledWith(7, 'j', 'plan_ready', expect.stringContaining('יום בגליל'))
    expect(sendPlanReadyEmail).not.toHaveBeenCalled()
  })

  it('emails only when the store says who wants it', async () => {
    settled('a@b.c')
    await runJob(job, run, async (_r, send) => send({ type: 'result', data: { name: 'x' } }))
    expect(sendPlanReadyEmail).toHaveBeenCalledWith('a@b.c', 'j', 'יום בגליל')
  })

  it('a day from the backup planner is delivered and not charged', async () => {
    await runJob(job, run, async (r, send) => { await r!.finish(false); send({ type: 'result', data: { name: 'x' } }) })
    expect(finish.mock.calls).toEqual([[false]])
    expect(notifyPlan).toHaveBeenCalledWith(7, 'j', 'plan_ready', expect.anything())
  })

  it.each([
    ['an error line', async (_r: unknown, send: (o: unknown) => void) => send({ type: 'error', code: 'NO_PLACES', message: 'אין מקומות' }), 'NO_PLACES'],
    ['a crash', async () => { throw new Error('secret') }, 'GENERATION_ERROR'],
    ['a question', async (_r: unknown, send: (o: unknown) => void) => send({ type: 'needs_input', data: { issue: { message: 'השעות לא מספיקות' } } }), 'NEEDS_INPUT'],
  ])('%s is a failure with a reason, and is not charged', async (_n, work, code) => {
    await runJob(job, run, work)
    expect(settleJob).toHaveBeenCalledWith('j', expect.objectContaining({ status: 'failed', code }))
    expect(JSON.stringify(vi.mocked(settleJob).mock.calls)).not.toContain('secret')
    expect(finish.mock.calls).toEqual([[false]])
    expect(notifyPlan).toHaveBeenCalledWith(7, 'j', 'plan_failed', expect.any(String))
  })

  it('canceled while it runs: the agents stop at the next step, nothing is charged or announced', async () => {
    vi.mocked(saveProgress).mockResolvedValue(false)
    const later = vi.fn()
    await runJob(job, run, async (r, send) => {
      send({ type: 'step', step: 'search', phase: 'start' }); await tick()
      send({ type: 'step', step: 'search', phase: 'done' })
      later(); await r!.finish(true)
    })
    expect(later).not.toHaveBeenCalled()
    expect(settleJob).not.toHaveBeenCalled()
    expect(finish.mock.calls).toEqual([[false]])
    expect(notifyPlan).not.toHaveBeenCalled()
  })

  it('canceled at the very end: the finished day loses the race, and is not charged', async () => {
    vi.mocked(settleJob).mockResolvedValue(null)
    await runJob(job, run, async (r, send) => { await r!.finish(true); send({ type: 'result', data: { name: 'x' } }) })
    expect(finish.mock.calls).toEqual([[false]])
    expect(notifyPlan).not.toHaveBeenCalled()
  })
})
