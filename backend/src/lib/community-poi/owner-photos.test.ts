import { describe, it, expect } from 'vitest'
import { validateOwnerPhotos, MAX_OWNER_PHOTOS, submittedPhotos } from './owner-photos'

describe('validateOwnerPhotos', () => {
  it('accepts no photos field and a list of URLs', () => {
    expect(validateOwnerPhotos(undefined)).toBeNull()
    expect(validateOwnerPhotos([])).toBeNull()
    expect(validateOwnerPhotos(['https://a/1.jpg', 'http://b/2.png'])).toBeNull()
  })

  it('rejects non-URLs and too many photos', () => {
    expect(validateOwnerPhotos('https://a/1.jpg')).not.toBeNull()
    expect(validateOwnerPhotos(['data:image/png;base64,xx'])).not.toBeNull()
    expect(validateOwnerPhotos(['https://a/clip.mp4'])).not.toBeNull()
    expect(validateOwnerPhotos([1])).not.toBeNull()
    const many = Array.from({ length: MAX_OWNER_PHOTOS + 1 }, (_, i) => `https://a/${i}.jpg`)
    expect(validateOwnerPhotos(many)).toMatch(/Up to/)
  })
})

describe('submittedPhotos', () => {
  it('keeps photo links and drops videos and anything that is not a link', () => {
    expect(submittedPhotos(['https://m/a.jpg', 'https://m/v.MP4', 'https://m/w.webm?x=1', 'data:x', 3]))
      .toEqual(['https://m/a.jpg'])
  })
})
