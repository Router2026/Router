import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import type { LocationMedia } from '../api'

vi.mock('../api', () => ({
  api: { locations: { deleteMedia: vi.fn().mockResolvedValue(undefined), uploadPendingMedia: vi.fn() } },
  toast: { success: vi.fn(), error: vi.fn() },
}))

import { api } from '../api'
import AdminPlaceGallery from './AdminPlaceGallery'

const media = (id: number, url: string, type: 'image' | 'video' = 'image'): LocationMedia => ({
  id, location_id: 7, user_id: 3, media_type: type, media_url: url, thumbnail_url: null, caption: null,
  is_approved: true, created_at: '2026-01-01T00:00:00Z', username: 'dana',
})

function setup(props: Partial<React.ComponentProps<typeof AdminPlaceGallery>> = {}) {
  const onChange = vi.fn()
  const onMediaDeleted = vi.fn()
  render(<AdminPlaceGallery locationId={7} mainImage="https://p/a.jpg" images={['https://p/a.jpg', 'https://p/b.jpg']}
    media={[media(1, 'https://c/x.jpg'), media(2, 'https://c/v.mp4', 'video')]}
    onChange={onChange} onMediaDeleted={onMediaDeleted} {...props} />)
  return { onChange, onMediaDeleted }
}

describe('AdminPlaceGallery', () => {
  beforeEach(() => vi.clearAllMocks())

  it('lists place photos and community media together', () => {
    setup()
    expect(screen.getByText('תמונות המקום (2)')).toBeTruthy()
    expect(screen.getByText('תמונות וסרטונים מהקהילה (2)')).toBeTruthy()
  })

  it('makes a community photo the main image (videos cannot be)', () => {
    const { onChange } = setup()
    // place photo b + community photo x; not the current main or the video
    const buttons = screen.getAllByRole('button', { name: /ראשית/ })
    expect(buttons).toHaveLength(2)
    fireEvent.click(buttons[1])
    expect(onChange).toHaveBeenCalledWith({ main_image: 'https://c/x.jpg', images: ['https://p/a.jpg', 'https://p/b.jpg'] })
  })

  it('removing the main place photo moves main to the next one', () => {
    const { onChange } = setup()
    fireEvent.click(screen.getAllByRole('button', { name: 'הסר תמונה מהמקום' })[0])
    expect(onChange).toHaveBeenCalledWith({ main_image: 'https://p/b.jpg', images: ['https://p/b.jpg'] })
  })

  it('deletes community media after confirm', async () => {
    const { onMediaDeleted } = setup()
    fireEvent.click(screen.getByRole('button', { name: 'מחק סרטון' }))
    fireEvent.click(screen.getByRole('button', { name: /כן, מחק/ }))
    await waitFor(() => expect(onMediaDeleted).toHaveBeenCalledWith(expect.objectContaining({ id: 2 })))
    expect(api.locations.deleteMedia).toHaveBeenCalledWith(7, 2)
  })
})
