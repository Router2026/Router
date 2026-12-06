import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { ResolvedPlace } from '../api'

vi.mock('react-leaflet', () => ({
  MapContainer: ({ children }: { children: React.ReactNode }) => <div data-testid="map">{children}</div>,
  Marker: () => <div data-testid="pin" />,
  useMapEvents: () => null,
  useMap: () => ({ setView: vi.fn() }),
}))
vi.mock('../utils/mapTiles', () => ({ BaseTileLayer: () => null }))
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ isLoggedIn: true }) }))
vi.mock('../hooks/useMultiImageUpload', () => ({
  useMultiImageUpload: () => ({ selectedFiles: [], handleFilesChange: vi.fn(), uploadAll: vi.fn(), removeFile: vi.fn(), uploadError: '' }),
}))
vi.mock('../api', () => ({
  api: { communityPois: { resolveLink: vi.fn(), existing: vi.fn().mockResolvedValue([]) } },
}))
vi.mock('../utils/geocode', async (orig) => ({
  ...(await orig<typeof import('../utils/geocode')>()),
  searchPlaces: vi.fn(),
}))

import { api } from '../api'
import { searchPlaces } from '../utils/geocode'
import ContributePOI from './ContributePOI'

const resolveLink = vi.mocked(api.communityPois.resolveLink)
const existing = vi.mocked(api.communityPois.existing)
const osm = vi.mocked(searchPlaces)

const place = (over: Partial<ResolvedPlace> = {}): ResolvedPlace => ({
  name: 'נחל קישון', latitude: 32.8, longitude: 35.05, exact: true, address: null, googlePlaceId: 'ChIJk',
  existing: [], ...over,
})

function setup() {
  render(<MemoryRouter><ContributePOI /></MemoryRouter>)
  const box = screen.getByLabelText('קישור מגוגל מפות, שם מקום או קואורדינטות')
  const nameInput = screen.getByLabelText('2. שם המיקום') as HTMLInputElement
  const search = (text: string) => {
    fireEvent.change(box, { target: { value: text } })
    fireEvent.click(screen.getByRole('button', { name: 'חיפוש' }))
  }
  return { nameInput, search }
}

// A heavy page (map, forms): under a full parallel run it needs more than the 5 s default.
describe('ContributePOI: finding the place', { timeout: 20_000 }, () => {
  beforeEach(() => {
    vi.clearAllMocks()
    existing.mockResolvedValue([])
    // region lookup after a pick: not under test
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, json: async () => ({}) }))
  })

  it('a pasted Google Maps link fills the name and the pin, and warns about a duplicate', async () => {
    const dup = { id: 15365, kind: 'place' as const, name: 'מערת קישון', distanceM: 120, level: 'likely' as const }
    resolveLink.mockResolvedValue(place({ existing: [dup] }))
    existing.mockResolvedValue([dup])
    const { nameInput, search } = setup()

    search('https://maps.app.goo.gl/AbC')

    await waitFor(() => expect(nameInput.value).toBe('נחל קישון'))
    expect(resolveLink).toHaveBeenCalledWith('https://maps.app.goo.gl/AbC')
    expect(screen.getByTestId('pin')).toBeInTheDocument()
    expect(screen.getByText('ייתכן שהמקום כבר קיים')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /מערת קישון/ })).toHaveAttribute('href', '/POIDetail?id=15365')
  })

  it('keeps a name the user typed', async () => {
    resolveLink.mockResolvedValue(place())
    const { nameInput, search } = setup()
    fireEvent.change(nameInput, { target: { value: 'הקישון שלי' } })

    search('https://maps.app.goo.gl/AbC')

    await waitFor(() => expect(resolveLink).toHaveBeenCalled())
    await waitFor(() => expect(screen.getByTestId('pin')).toBeInTheDocument())
    expect(nameInput.value).toBe('הקישון שלי')
  })

  it('a typed name shows OSM matches to choose from, with a Google fallback', async () => {
    osm.mockResolvedValue([
      { name: 'דניה', detail: 'חיפה', lat: 32.78, lng: 34.98 },
      { name: 'מערת דניה', detail: 'כרמל', lat: 32.77, lng: 34.98 },
    ])
    const { nameInput, search } = setup()

    search('דניה')
    fireEvent.click(await screen.findByRole('option', { name: /מערת דניה/ }))

    expect(nameInput.value).toBe('מערת דניה')
    expect(resolveLink).not.toHaveBeenCalled()

    search('מפלים לבנים')
    osm.mockResolvedValue([{ name: 'משהו אחר', detail: '', lat: 1, lng: 1 }])
    resolveLink.mockResolvedValue(place({ name: 'מפלים לבנים' }))
    fireEvent.click(await screen.findByRole('button', { name: 'לא ברשימה? חיפוש בגוגל' }))
    await waitFor(() => expect(resolveLink).toHaveBeenCalledWith('מפלים לבנים'))
  })

  it('asks the server (Google) by itself when OSM finds nothing', async () => {
    osm.mockResolvedValue([])
    resolveLink.mockResolvedValue(place({ name: 'מפלים לבנים', exact: false }))
    const { nameInput, search } = setup()

    search('מפלים לבנים')

    await waitFor(() => expect(nameInput.value).toBe('מפלים לבנים'))
    expect(screen.getByText(/בקישור היה רק אזור/)).toBeInTheDocument()
  })

  it('coordinates need no lookup', async () => {
    const { search } = setup()
    search('32.8, 35.05')
    await waitFor(() => expect(screen.getByTestId('pin')).toBeInTheDocument())
    expect(resolveLink).not.toHaveBeenCalled()
    expect(osm).not.toHaveBeenCalled()
  })

  it('shows the server error', async () => {
    resolveLink.mockRejectedValue(new Error('זה לא קישור של גוגל מפות'))
    const { search } = setup()
    search('https://example.com/x')
    expect(await screen.findByText('זה לא קישור של גוגל מפות')).toBeInTheDocument()
  })
})
