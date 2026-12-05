import { describe, it, expect, vi } from 'vitest'
import { makeCandidate } from '@/lib/ai-route/test-fixtures'
import { checkCandidatesWeather, fallbackRouteConditions } from './fallback-weather'
import type { DayWeather, WeatherFetcher } from './conditions-agent'

const day = (over: Partial<DayWeather>): DayWeather => ({
  tempMaxC: 22, precipMm: 0, precipProb: 0, gustsKmh: 10, prevPrecipMm: 0, sunrise: '06:30', sunset: '16:45', ...over,
})

describe('checkCandidatesWeather (backup planner)', () => {
  // A stream in the desert on a stormy day, and a spring up north where it only rains a little.
  const zeelim = makeCandidate({ key: 'L1', locationId: 1, name: 'נחל צאלים', category: 'נחל', lat: 31.2, lng: 35.35 })
  const banias = makeCandidate({ key: 'L2', locationId: 2, name: 'בניאס', category: 'מעיין', lat: 33.25, lng: 35.69 })

  it('drops places the weather rules out and keeps warnings for the rest', async () => {
    const fetchWeather = vi.fn<WeatherFetcher>(async (points) =>
      points.map((p) => (p.lat < 32 ? day({ precipMm: 20, precipProb: 90 }) : day({ precipMm: 3, precipProb: 70 }))))
    const check = await checkCandidatesWeather([zeelim, banias], '2026-12-08', { today: '2026-12-05', fetchWeather })

    expect(fetchWeather.mock.calls[0][1]).toBe('2026-12-08')
    expect(check.kept.map((c) => c.locationId)).toEqual([2])
    expect(check.rejected).toEqual([{ name: 'נחל צאלים', codes: ['flash_flood_risk'] }])

    const c = fallbackRouteConditions(check, [{ location_id: 2, poi_name: 'בניאס' }])
    expect(c).toMatchObject({ date: '2026-12-08', forecast_available: true, note: null })
    expect(c.warnings[0]).toBe('נחל צאלים הוצא מהמסלול: סכנת שיטפונות בנחל מדברי')
    expect(c.safety).toBeTruthy()
  })

  it('keeps every place, and says the weather was not checked, when there is no forecast yet', async () => {
    const fetchWeather = vi.fn<WeatherFetcher>()
    const check = await checkCandidatesWeather([zeelim, banias], '2027-03-01', { today: '2026-12-05', fetchWeather })
    expect(fetchWeather).not.toHaveBeenCalled() // beyond the forecast range
    expect(check.kept).toHaveLength(2)
    expect(fallbackRouteConditions(check, []).warnings[0]).toContain('אין תחזית')
  })
})
