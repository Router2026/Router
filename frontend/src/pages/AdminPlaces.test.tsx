import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

// A stable user object, like the real context: the page reloads its list when `user` changes.
const admin = { user: { id: 1, is_admin: true }, isLoading: false }
vi.mock('../context/AuthContext', () => ({ useAuth: () => admin }))
vi.mock('./POIDetailsEditAdmin', () => ({ default: () => <div data-testid="editor" /> }))
vi.mock('../components/RatingBadges', () => ({ default: () => null }))

import AdminPlaces from './AdminPlaces'

const row = (id: number, name: string, difficulty: string | null) => ({
  id, name, description: '', category: 'טבע', region_name: 'גליל', latitude: '32.8', longitude: '35.0',
  images: [], main_image: '', difficulty, average_rating: null,
})

const places = [row(1, 'נחל קישון', null), row(2, 'מערת דניה', 'בינוני'), row(3, 'עין יעקב', null)]

function mockFetch() {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.includes('/locations?')) {
      const offset = Number(new URL(url, 'http://x').searchParams.get('offset'))
      return new Response(JSON.stringify({ data: offset ? [] : places }))
    }
    if (url.includes('/regions')) return new Response(JSON.stringify({ data: [] }))
    if (url.includes('/admin/locations/difficulty') && init?.method === 'PATCH') {
      return new Response(JSON.stringify({ data: { updated: 2 } }))
    }
    return new Response('{}', { status: 404 })
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const renderPage = () => render(<MemoryRouter><AdminPlaces /></MemoryRouter>)

describe('AdminPlaces: difficulty in bulk', { timeout: 20_000 }, () => {
  beforeEach(() => vi.clearAllMocks())

  it('filters the places with no difficulty', async () => {
    mockFetch()
    renderPage()
    await screen.findByText('נחל קישון', {}, { timeout: 5000 })
    expect(screen.getAllByText('קושי לא צוין')).toHaveLength(2)

    fireEvent.change(screen.getByLabelText('סינון לפי רמת קושי'), { target: { value: '__none__' } })

    expect(screen.queryByText('מערת דניה')).not.toBeInTheDocument()
    expect(screen.getByText('עין יעקב')).toBeInTheDocument()
  })

  it('sets one difficulty on all selected places in one request', async () => {
    const fetchMock = mockFetch()
    renderPage()
    await screen.findByText('נחל קישון', {}, { timeout: 5000 })

    fireEvent.change(screen.getByLabelText('סינון לפי רמת קושי'), { target: { value: '__none__' } })
    fireEvent.click(screen.getByRole('button', { name: 'בחירה מרובה' }))
    const bar = screen.getByRole('region', { name: 'פעולות על המקומות שנבחרו' })
    fireEvent.click(within(bar).getByRole('button', { name: /בחירת כל המוצגים \(2\)/ }))
    expect(within(bar).getByText('נבחרו 2')).toBeInTheDocument()

    fireEvent.click(within(bar).getByRole('button', { name: 'קל' }))

    await waitFor(() => expect(screen.getByText(/רמת הקושי של 2 מקומות עודכנה/)).toBeInTheDocument(), { timeout: 5000 })
    const patch = fetchMock.mock.calls.find(([u, i]) => String(u).includes('/admin/locations/difficulty') && i?.method === 'PATCH')
    expect(JSON.parse(String(patch?.[1]?.body))).toEqual({ ids: [1, 3], difficulty: 'קל' })
    // The edited places no longer match "no difficulty"
    expect(screen.queryByText('נחל קישון')).not.toBeInTheDocument()
    // Selecting does not open the editor
    expect(screen.queryByTestId('editor')).not.toBeInTheDocument()
  })

  it('clicking a card outside select mode opens the editor', async () => {
    mockFetch()
    renderPage()
    fireEvent.click(await screen.findByText('מערת דניה'))
    expect(screen.getByTestId('editor')).toBeInTheDocument()
  })
})
