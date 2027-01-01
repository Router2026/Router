import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/db/raw-client', () => ({ rawDb: { query: vi.fn() } }))

import { checkReading, readByRules, readRequest, readReturn, type Reading } from './reading'

const TODAY = '2027-01-01' // Friday
const read = (...said: string[]) => checkReading(readByRules(said, TODAY), said, TODAY)
const roles = (r: Reading) => r.places.map((p) => `${p.role}:${p.name}`).sort()

describe('reading without a model', () => {
  it('a place to go into is a must; "באזור" alone is only where the trip is', () => {
    expect(roles(read("טיול באזור עין ג'ונס עם כניסה לעין ג'ונס, לחזור עד 18:00"))).toEqual(["area:עין ג'ונס", "must:עין ג'ונס"])
    expect(roles(read("טיול באזור עין ג'ונס"))).toEqual(["area:עין ג'ונס"])
    expect(roles(read('טיול בגולן כולל את נחל יהודיה ולחזור בשש'))).toEqual(['must:נחל יהודיה'])
    expect(roles(read('רוצה לעבור בגן השלושה ואז חוף'))).toEqual(['must:גן השלושה'])
  })

  it.each([
    ['לחזור עד 18:00', '18:00'], ['להיות בבית בשש', '18:00'], ['עד הצהריים', '13:00'], ['לחזור ב-5', '17:00'], ['לסיים ב 16:30', '16:30'],
  ])('%s → %s', (text, time) => { expect(readReturn([text]).return_time).toBe(time) })

  it('day length in words', () => {
    expect(readReturn(['חצי יום בכרמל']).day_hours).toBe(5)
    expect(readReturn(['יום מלא עד החושך']).until_dark).toBe(true)
    expect(readReturn(['לחזור עד 18:00', 'בעצם עד החושך'])).toMatchObject({ return_time: null, until_dark: true })
    // Numbers that aren't hours.
    expect(readReturn(['עד 4 עצירות'])).toEqual({ return_time: null, until_dark: false, day_hours: null })
  })

  it('people, date, food and stops', () => {
    const r = read('טיול מחר עם ילדים ועגלה וכלב, 3-4 עצירות, תקציב 200 שקל, אוכל כשר, יוצאים מקריית אתא ב-8')
    expect(r).toMatchObject({ date: '2027-01-02', small_kids: true, stroller: true, dog: true, kosher: true, food: true, budget: 200, min_stops: 3, max_stops: 4, start_time: '08:00', needs_accessible: true })
    expect(roles(r)).toEqual(['start:קריית אתא'])
  })
})

describe('checking what the model read', () => {
  const base = readByRules([''], TODAY)
  const place = (name: string, role: Reading['places'][number]['role']) => ({ name, role, minutes: null, time: null })

  it('a must the model called an area, or forgot, comes back', () => {
    const said = ["טיול באזור עין ג'ונס עם כניסה לעין ג'ונס"]
    expect(roles(checkReading({ ...base, places: [place('עין גונס', 'area')] }, said, TODAY))).toEqual(['area:עין גונס', 'must:עין גונס'])
    expect(roles(checkReading({ ...base, places: [] }, said, TODAY))).toEqual(["must:עין ג'ונס"])
  })

  it('a place the user never said is dropped, and an area is not turned into a must', () => {
    const said = ['טיול באזור נחל שורק']
    expect(roles(checkReading({ ...base, places: [place('נחל שורק', 'must'), place('בית גוברין', 'must')] }, said, TODAY))).toEqual(['area:נחל שורק'])
  })

  it('a place given up later is not a must', () => {
    const said = ['טיול עם כניסה לעין גדי', 'לוותר על עין גדי']
    expect(roles(checkReading({ ...base, places: [place('עין גדי', 'avoid')] }, said, TODAY))).toEqual(['avoid:עין גדי'])
  })

  it('6:00 as a return is the evening', () => {
    expect(checkReading({ ...base, return_time: '06:00' }, ['לחזור ב6'], TODAY).return_time).toBe('18:00')
  })

  it('falls back to the rules when the model fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const parse = vi.fn().mockRejectedValue(new Error('down'))
    const r = await readRequest(['טיול בגולן לחזור עד 17:00'], null, { client: { messages: { parse } } as never })
    expect(parse).toHaveBeenCalledTimes(2)
    expect(r).toMatchObject({ by: 'rules', reading: { regions: ['golan_hermon'], return_time: '17:00' } })
  })
})
