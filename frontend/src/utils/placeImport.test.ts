import { describe, it, expect } from 'vitest'
import { repeatsInList, splitEntries } from './placeImport'

describe('splitEntries', () => {
  it('keeps app share text with its link', () => {
    expect(splitEntries('פארק הקישון\nhttps://maps.app.goo.gl/a?g_st=ac\n\nhttps://maps.app.goo.gl/b\nמפלים לבנים https://maps.app.goo.gl/c'))
      .toEqual(['פארק הקישון\nhttps://maps.app.goo.gl/a?g_st=ac', 'https://maps.app.goo.gl/b', 'מפלים לבנים https://maps.app.goo.gl/c'])
  })

  it('treats each line as a name when there are no links', () => {
    expect(splitEntries(' דניה \n\nעין יעקב\r\n')).toEqual(['דניה', 'עין יעקב'])
  })
})

describe('repeatsInList', () => {
  it('finds the same Google id or the same spot earlier in the list', () => {
    const a = { latitude: 32.8, longitude: 35.0, googlePlaceId: 'ChIJa' }
    expect(repeatsInList([
      a,
      null,
      { latitude: 33.0, longitude: 35.5, googlePlaceId: 'ChIJa' },   // same id
      { latitude: 32.8002, longitude: 35.0, googlePlaceId: null },   // ~22 m away
      { latitude: 32.81, longitude: 35.0, googlePlaceId: null },     // ~1.1 km
    ])).toEqual([-1, -1, 0, 0, -1])
  })
})
