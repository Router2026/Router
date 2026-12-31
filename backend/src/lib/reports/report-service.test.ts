import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/db/raw-client', () => ({
  rawDb: { query: vi.fn() },
}))

vi.mock('@/lib/ai-credits/contributions', () => ({ syncReportCredits: vi.fn() }))
vi.mock('@/lib/notifications/notification-service', () => ({ notifyFollowers: vi.fn(), notifyUser: vi.fn() }))

import { rawDb } from '@/lib/db/raw-client'
import { syncReportCredits } from '@/lib/ai-credits/contributions'
import { notifyFollowers, notifyUser } from '@/lib/notifications/notification-service'
import { getReports, createReport, confirmReport, deleteReport } from './report-service'

const mockDb = rawDb as unknown as { query: ReturnType<typeof vi.fn> }

const sampleReport = {
  id: 1, user_id: 3, location_id: 7, poi_name: 'Banias',
  report_type: 'trail', severity: 'בינונית', content: 'Path is muddy',
  reporter_name: 'Bob', upvotes: 2, created_at: new Date(),
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('getReports', () => {
  it('returns all reports without filter', async () => {
    mockDb.query.mockResolvedValue({ rows: [sampleReport] })
    const result = await getReports()
    expect(result).toHaveLength(1)
    const [sql] = mockDb.query.mock.calls[0]
    expect(sql).not.toContain('location_id = $')
  })

  it('filters by locationId when provided', async () => {
    mockDb.query.mockResolvedValue({ rows: [sampleReport] })
    await getReports({ locationId: 7 })
    const [sql, params] = mockDb.query.mock.calls[0]
    expect(sql).toContain('location_id = $1')
    expect(params).toContain(7)
  })
})

describe('createReport', () => {
  it('inserts report and returns it', async () => {
    mockDb.query.mockResolvedValue({ rows: [sampleReport] })
    const result = await createReport({
      user_id: 3, location_id: 7, report_type: 'trail',
      content: 'Path is muddy', reporter_name: 'Bob',
    })
    expect(result).toEqual(sampleReport)
    const [sql] = mockDb.query.mock.calls[0]
    expect(sql).toContain('INSERT INTO community_reports')
  })

  it("counts it on the user and tells their followers, without XP", async () => {
    mockDb.query.mockResolvedValue({ rows: [sampleReport] })
    await createReport({ user_id: 3, report_type: 'danger', content: 'Hazard ahead' })
    expect(mockDb.query).toHaveBeenCalledTimes(2)
    const [sql, params] = mockDb.query.mock.calls[1]
    expect(sql).toContain('reports_count = reports_count + 1')
    expect(sql).not.toContain('xp')
    expect(params).toContain(3)
    expect(notifyFollowers).toHaveBeenCalledWith(3, { report: sampleReport.id })
  })

  it('an unsigned report is not announced under its writer', async () => {
    mockDb.query.mockResolvedValue({ rows: [{ ...sampleReport, reporter_name: 'אנונימי' }] })
    await createReport({ user_id: 3, report_type: 'crowd', content: 'Very busy' })
    expect(notifyFollowers).not.toHaveBeenCalled()
  })

  it('touches no user when user_id is null', async () => {
    mockDb.query.mockResolvedValue({ rows: [sampleReport] })
    await createReport({ report_type: 'crowd', content: 'Very busy' })
    expect(mockDb.query).toHaveBeenCalledTimes(1)
  })
})

describe('confirmReport', () => {
  it('confirms once, thanks the reporter and settles their credit', async () => {
    mockDb.query.mockResolvedValueOnce({ rows: [{ user_id: 3 }] }).mockResolvedValueOnce({ rows: [{ upvotes: 3, changed: 1 }] })
    expect(await confirmReport(1, 8, true)).toEqual({ upvotes: 3, confirmed: true })
    expect(mockDb.query.mock.calls[1][0]).toContain('ON CONFLICT DO NOTHING')
    expect(syncReportCredits).toHaveBeenCalledWith(1, 3)
    expect(notifyUser).toHaveBeenCalledWith(3, 'report_confirmed', { actor: 8, report: 1 })
  })

  it('a second confirmation by the same person changes nothing', async () => {
    mockDb.query.mockResolvedValueOnce({ rows: [{ user_id: 3 }] }).mockResolvedValueOnce({ rows: [{ upvotes: 3, changed: 0 }] })
    await confirmReport(1, 8, true)
    expect(syncReportCredits).not.toHaveBeenCalled()
    expect(notifyUser).not.toHaveBeenCalled()
  })

  it('refuses your own report, and a missing one', async () => {
    mockDb.query.mockResolvedValueOnce({ rows: [{ user_id: 8 }] })
    await expect(confirmReport(1, 8, true)).rejects.toMatchObject({ code: 'SELF_CONFIRM' })
    mockDb.query.mockResolvedValueOnce({ rows: [] })
    expect(await confirmReport(999, 8, true)).toBeNull()
  })
})
describe('deleteReport', () => {
  it('lets the reporter delete their report', async () => {
    mockDb.query.mockResolvedValueOnce({ rows: [{ user_id: 5 }] }).mockResolvedValue({ rows: [] })
    expect(await deleteReport(3, 5, false)).toBe(true)
    expect(mockDb.query.mock.calls[0][1]).toEqual([3, 5])
  })

  it('returns false for someone else\'s report', async () => {
    mockDb.query.mockResolvedValueOnce({ rows: [] })
    expect(await deleteReport(3, 6, false)).toBe(false)
  })
})
