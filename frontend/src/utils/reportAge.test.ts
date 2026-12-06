import { describe, it, expect } from 'vitest'
import { formatReportAge, isRecentReport } from './reportAge'

const now = new Date('2026-12-06T12:00:00').getTime()
const ago = (ms: number) => new Date(now - ms).toISOString()
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR

describe('formatReportAge', () => {
  it('uses relative words for the first week', () => {
    expect(formatReportAge(ago(5 * MIN), now)).toBe('לפני 5 דקות')
    expect(formatReportAge(ago(3 * HOUR), now)).toBe('לפני 3 שעות')
    expect(formatReportAge(ago(1.5 * DAY), now)).toBe('אתמול')
    expect(formatReportAge(ago(4 * DAY), now)).toBe('לפני 4 ימים')
  })

  it('shows the date for older reports, not "לפני 175 ימים"', () => {
    expect(formatReportAge(new Date('2026-06-14T09:00:00').toISOString(), now)).toBe('14.06.2026')
  })

  it('is empty for a bad date', () => {
    expect(formatReportAge('nope', now)).toBe('')
  })
})

describe('isRecentReport', () => {
  it('two weeks is the line', () => {
    expect(isRecentReport(ago(13 * DAY), now)).toBe(true)
    expect(isRecentReport(ago(15 * DAY), now)).toBe(false)
    expect(isRecentReport('nope', now)).toBe(false)
  })
})
