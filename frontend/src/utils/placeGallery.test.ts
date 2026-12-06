import { describe, it, expect } from 'vitest'
import { galleryPhotoCredit, placeGalleryUrls } from './placeGallery'

const img = (media_url: string) => ({ media_type: 'image' as const, media_url })

describe('placeGalleryUrls', () => {
  it('puts the main image first, then the place gallery, then community photos', () => {
    expect(placeGalleryUrls({ main_image: 'b', images: ['a', 'b'] }, [img('c'), img('d')]))
      .toEqual(['b', 'a', 'c', 'd'])
  })

  it('shows community photos when the place has none of its own', () => {
    expect(placeGalleryUrls({ main_image: '', images: [] }, [img('c')])).toEqual(['c'])
  })

  it('drops duplicates (a community photo made the main image) and videos', () => {
    expect(placeGalleryUrls({ main_image: 'c', images: [] }, [img('c'), { media_type: 'video', media_url: 'v' }]))
      .toEqual(['c'])
  })
})

describe('galleryPhotoCredit', () => {
  const poi = { main_image: 'a', images: ['a', 'b'], photo_credit: 'ויקיפדיה' }
  const media = [{ media_type: 'image' as const, media_url: 'c', username: 'dana' }, { media_type: 'image' as const, media_url: 'e', username: undefined }]

  it('credits the uploader of a community photo', () => {
    expect(galleryPhotoCredit('c', poi, media)).toBe('dana')
    expect(galleryPhotoCredit('e', poi, media)).toBe('משתמש מהקהילה')
  })

  it('credits the place photo credit on its main photo only', () => {
    expect(galleryPhotoCredit('a', poi, media)).toBe('ויקיפדיה')
    expect(galleryPhotoCredit('b', poi, media)).toBeUndefined()
  })

  it('a community photo made the main image keeps its uploader credit', () => {
    expect(galleryPhotoCredit('c', { ...poi, main_image: 'c' }, media)).toBe('dana')
  })
})
