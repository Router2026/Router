import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/db/raw-client', () => ({ rawDb: { query: vi.fn() } }))

import { didYouMean, durationBucket, parseQuery, queryTopics, searchRoutes, suggestRoutes } from './route-search'
import type { PublicTrip, PublicTripLocation } from './public-trips-service'

const stop = (name: string, over: Partial<PublicTripLocation> = {}): PublicTripLocation =>
  ({ id: 1, location_id: 1, name, category: 'טבע', latitude: 33, longitude: 35.7, main_image: null, order_index: 0, ...over })
let day = 0
const trip = (id: number, title: string, over: Partial<PublicTrip> = {}): PublicTrip => ({
  id, user_id: 1, title, description: null, route_geojson: null, is_public: true, created_at: new Date(2026, 0, ++day),
  creator_username: 'dana1', creator_name: 'דנה כהן', creator_avatar: null, creator_badge: null, location_count: 1, locations: [],
  views_count: 0, saves_count: 0, ...over,
})

const golanFalls = trip(1, 'יום רטוב ברמת הגולן', { region: 'רמת הגולן', region_slug: 'golan_hermon', group_type: 'זוג', difficulty: 'קל', style: 'מים', total_duration_hours: 6, total_distance_km: 40, locations: [stop('מפל סער'), stop('הבניאס', { category: 'נחל' })] })
const golanView = trip(2, 'תצפיות בגולן', { region: 'רמת הגולן', region_slug: 'golan_hermon', group_type: 'חברים', difficulty: 'בינוני', style: 'נוף', total_duration_hours: 4, locations: [stop('הר בנטל', { category: 'מצפה' })] })
const familyEasy = trip(3, 'פארק הירקון', { region: 'חוף והשרון', region_slug: 'coast_sharon', group_type: 'משפחה', difficulty: 'קל', style: 'טבע', total_duration_hours: 2, average_rating: 5, ratings_count: 1, locations: [stop('ראש ציפור', { latitude: 32.1, longitude: 34.8 })] })
const familyHard = trip(4, 'נחל כזיב עם הילדים', { region: 'גליל מערבי', region_slug: 'galil_w', group_type: 'משפחה', difficulty: 'קשה', style: 'מים', total_duration_hours: 7, creator_name: 'הסייר', creator_username: 'hasayir', locations: [stop('מבצר מונפור', { category: 'אתר היסטורי' }), stop('עין תמיר', { category: 'מעיין' })] })
const coupleNegev = trip(5, 'שקיעה במכתש', { region: 'נגב', region_slug: 'negev', group_type: 'זוג', difficulty: 'קל', style: 'נוף, שקיעה', likes_count: 9, locations: [stop('מצפה רמון', { latitude: 30.6, longitude: 34.8 })] })
const all = [golanFalls, golanView, familyEasy, familyHard, coupleNegev]
const find = (q: string, over = {}) => searchRoutes(all, { q, limit: 10, offset: 0, ...over })
const ids = (q: string, over = {}) => find(q, over).items.map((t) => t.id)

describe('free text over the community routes', () => {
  it('"זוג" finds the couples routes, though no title says it', () => {
    expect(ids('זוג').sort()).toEqual([1, 5])
    expect(find('זוג').total).toBe(2)
    expect(ids('מסלול זוגי').sort()).toEqual([1, 5])
  })

  it('"מפלים בגולן" finds the one with a waterfall, and stays in the Golan', () => {
    expect(ids('מפלים בגולן')).toEqual([1])
    expect(ids('מפלים בגולן לזוג')).toEqual([1])
  })

  it('shows another audience only when there is nothing for the one asked for', () => {
    expect(ids('נוף לזוג')).toEqual([5, 1]) // not 2: a view, but for friends
    expect(ids('מפלים בגולן למשפחה')).toEqual([1])
  })

  it('"משפחה קל" puts the one that is both first', () => {
    const r = ids('משפחה קל')
    expect(r[0]).toBe(3)
    expect(r).toContain(4) // a family route, but hard: lower
    expect(r).not.toContain(1) // easy, but for a couple
  })

  it('finds by title, stop, region, creator and difficulty', () => {
    expect(ids('ירקון')).toEqual([3])
    expect(ids('בניאס')).toEqual([1])
    expect(ids('מונפור')).toEqual([4])
    expect(ids('בנגב')).toEqual([5])
    expect(ids('הסייר')).toEqual([4])
    expect(ids('hasayir')).toEqual([4])
    expect(ids('קשה')).toEqual([4])
    expect(ids('שקיעה')).toEqual([5])
  })

  it('the sea is not water, and a word that means nothing finds nothing', () => {
    const sea = trip(9, 'טיול', { locations: [stop('ים המלח')] })
    expect(searchRoutes([sea], { q: 'מפלים', limit: 5, offset: 0 }).total).toBe(0)
    expect(find('קסדגכ')).toMatchObject({ total: 0, items: [], suggestion: null })
  })

  it('offers matches elsewhere, and says so, when the region has none', () => {
    expect(find('זוג בכרמל')).toMatchObject({ relaxed: true, total: 2 })
    expect(find('זוג בגולן').relaxed).toBe(false)
  })

  it('understands a sentence', () => {
    const q = parseQuery('אני מחפשת טיול של חצי יום לזוג בגולן עם מפלים')
    expect(q).toMatchObject({ audience: ['זוג'], topics: ['מפלים'], duration: 'half', words: [] })
    expect(q.regions.slugs).toEqual(['golan_hermon'])
    // Only known topics are counted for "popular searches", never a name someone typed.
    expect(queryTopics(parseQuery('זוג בגולן עם משה'))).toEqual(['זוג', 'גולן'])
  })
})

describe('filters and order', () => {
  const list = (over = {}) => searchRoutes(all, { limit: 10, offset: 0, ...over }).items.map((t) => t.id)
  it('filters by difficulty, length of the day and of the route', () => {
    expect(list({ difficulty: 'קל' }).sort()).toEqual([1, 3, 5])
    expect(list({ difficulty: 'קל - משפחות' }).sort()).toEqual([1, 3, 5]) // an old link
    expect(list({ duration: 'short' })).toEqual([3])
    expect(list({ duration: 'half' })).toEqual([2])
    expect(list({ duration: 'full' }).sort()).toEqual([1, 4])
    expect(list({ max_km: 50 })).toEqual([1]) // unknown length isn't "short"
    expect([durationBucket(undefined), durationBucket(2), durationBucket(2.5), durationBucket(5.5)]).toEqual([null, 'short', 'half', 'full'])
  })
  it('a route with several styles is found by each, under either planner\'s name', () => {
    expect(list({ style: 'שקיעה' })).toEqual([5])
    expect(searchRoutes([trip(8, 'x', { style: 'צילום' })], { style: 'נוף', limit: 5, offset: 0 }).total).toBe(1)
  })
  it('orders by new, rating, duration and distance; what is unknown goes last', () => {
    expect(list({ sort: 'new' })).toEqual([5, 4, 3, 2, 1])
    expect(list({ sort: 'rating' })[0]).toBe(3)
    expect(list({ sort: 'duration' })).toEqual([3, 2, 1, 4, 5])
    expect(list({ sort: 'near', from: { lat: 30.7, lng: 34.8 } })[0]).toBe(5)
    expect(list({ from: { lat: 30.7, lng: 34.8 }, within_km: 50 })).toEqual([5])
  })
  it('counts everything and pages', () => {
    const r = searchRoutes(all, { limit: 2, offset: 2 })
    expect(r).toMatchObject({ total: 5, has_more: true })
    expect(searchRoutes(all, { limit: 2, offset: 4 }).has_more).toBe(false)
  })
})

describe('completion and correction', () => {
  it('suggests a fix only when it finds something', () => {
    expect(didYouMean('מפלימ', all)).toBe('מפלים')
    expect(didYouMean('מפילם', all)).toBe('מפלים') // two letters swapped
    expect(find('בניאוס').suggestion).toBe('הבניאס')
    expect(didYouMean('זוג', all)).toBeNull()
  })
  it('completes topics, routes, places and creators that exist', () => {
    expect(suggestRoutes(all, 'הב')).toEqual([{ type: 'place', text: 'הבניאס' }])
    expect(suggestRoutes(all, 'בני')[0]).toMatchObject({ type: 'place', text: 'הבניאס' })
    expect(suggestRoutes(all, 'זו')[0]).toEqual({ type: 'topic', text: 'זוג' })
    expect(suggestRoutes(all, 'הסי')).toEqual([{ type: 'creator', text: 'הסייר' }])
    expect(suggestRoutes(all, 'תצפיות')).toEqual([{ type: 'route', text: 'תצפיות בגולן', route_id: 2 }])
    expect(suggestRoutes(all, 'א')).toEqual([])
  })
})
