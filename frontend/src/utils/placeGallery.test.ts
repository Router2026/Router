import { describe, it, expect } from 'vitest'
import { placeGalleryUrls } from './placeGallery'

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
