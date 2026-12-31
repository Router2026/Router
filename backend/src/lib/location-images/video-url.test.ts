import { describe, it, expect } from 'vitest'
import { isVideoSubmission } from './video-url'
import { getMediaType, validateMediaSizeBytes } from './location-media-service'

describe('images only', () => {
  it('refuses a video by link or by declared type', () => {
    expect(isVideoSubmission('https://m/v.MP4?x=1', undefined)).toBe(true)
    expect(isVideoSubmission('https://m/a', 'video')).toBe(true)
    expect(isVideoSubmission('https://m/a.jpg', 'image')).toBe(false)
    expect(isVideoSubmission(undefined, undefined)).toBe(false)
  })

  it('refuses video files, and images over 8 MB', () => {
    expect(getMediaType('image/jpeg')).toBe('image')
    expect(() => getMediaType('video/mp4')).toThrow(/Unsupported/)
    expect(() => validateMediaSizeBytes(9 * 1024 * 1024)).toThrow(/max 8 MB/)
  })
})
