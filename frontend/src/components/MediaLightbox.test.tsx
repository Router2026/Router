import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import MediaLightbox, { type LightboxItem } from './MediaLightbox'

const items: LightboxItem[] = [
  { key: 'a', url: 'https://p/a.jpg', credit: 'ויקיפדיה' },
  { key: 'b', url: 'https://p/b.jpg', credit: 'dana', date: '2026-11-02T10:00:00Z' },
  { key: 'c', url: 'https://p/c.jpg' },
]

describe('MediaLightbox', () => {
  it('shows the photo with its credit and position', () => {
    render(<MediaLightbox items={items} index={1} alt="המנהרה" onIndexChange={() => {}} onClose={() => {}} />)
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect((screen.getByAltText('המנהרה') as HTMLImageElement).src).toBe('https://p/b.jpg')
    expect(screen.getByText(/צילום: dana/)).toBeTruthy()
    expect(screen.getByText('2 / 3')).toBeTruthy()
  })

  it('RTL keys: ← next, → previous (both wrap); Esc closes', () => {
    const onIndexChange = vi.fn()
    const onClose = vi.fn()
    render(<MediaLightbox items={items} index={0} onIndexChange={onIndexChange} onClose={onClose} />)
    fireEvent.keyDown(globalThis as unknown as Window, { key: 'ArrowLeft' })
    expect(onIndexChange).toHaveBeenLastCalledWith(1)
    fireEvent.keyDown(globalThis as unknown as Window, { key: 'ArrowRight' })
    expect(onIndexChange).toHaveBeenLastCalledWith(2)
    fireEvent.keyDown(globalThis as unknown as Window, { key: 'Escape' })
    expect(onClose).toHaveBeenCalled()
  })

  it('locks page scroll while open', () => {
    const { unmount } = render(<MediaLightbox items={items} index={2} onIndexChange={() => {}} onClose={() => {}} />)
    expect(document.body.style.overflow).toBe('hidden')
    unmount()
    expect(document.body.style.overflow).toBe('')
  })
})
