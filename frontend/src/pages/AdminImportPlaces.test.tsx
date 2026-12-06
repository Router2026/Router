import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { ResolvedPlace } from '../api'

const admin = { user: { id: 1, is_admin: true }, isLoading: false }
vi.mock('../context/AuthContext', () => ({ useAuth: () => admin }))
vi.mock('../api', () => ({
  api: {
    communityPois: { resolveLink: vi.fn() },
    locations: { bulkCreate: vi.fn() },
  },
}))

import { api } from '../api'
import AdminImportPlaces from './AdminImportPlaces'

const resolveLink = vi.mocked(api.communityPois.resolveLink)
const bulkCreate = vi.mocked(api.locations.bulkCreate)

const place = (over: Partial<ResolvedPlace>): ResolvedPlace => ({
  name: 'x', latitude: 32.8, longitude: 35.0, exact: true, address: null, googlePlaceId: null, existing: [], ...over,
})

const byLink: Record<string, ResolvedPlace | Error> = {
  'https://maps.app.goo.gl/a': place({ name: 'פארק הקישון', latitude: 32.804, longitude: 35.029, googlePlaceId: 'ChIJkishon01' }),
  'https://maps.app.goo.gl/b': place({ name: 'מערת דניה', latitude: 32.767, longitude: 34.983,
    existing: [{ id: 15365, kind: 'place', name: 'מערת דניה', distanceM: 20, level: 'likely' }] }),
  'https://maps.app.goo.gl/c': place({ name: 'פארק הקישון', latitude: 32.80405, longitude: 35.0293, googlePlaceId: 'ChIJkishon01' }),
  'https://maps.app.goo.gl/d': new Error('לא הצלחנו לפתוח את הקישור'),
  'https://maps.app.goo.gl/e': place({ name: null, latitude: 31.5, longitude: 35.1, exact: false }),
}

// A heavy-ish page; under a full parallel run the 5 s default is tight.
describe('AdminImportPlaces', { timeout: 20_000 }, () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resolveLink.mockImplementation(async (text: string) => {
      const r = byLink[text.trim()]
      if (r instanceof Error) throw r
      return r
    })
  })

  async function readAll() {
    render(<MemoryRouter><AdminImportPlaces /></MemoryRouter>)
    fireEvent.change(screen.getByLabelText('רשימת קישורים'), { target: { value: Object.keys(byLink).join('\n') } })
    fireEvent.click(screen.getByRole('button', { name: 'קריאת הקישורים' }))
    await waitFor(() => expect(resolveLink).toHaveBeenCalledTimes(5), { timeout: 5000 })
    await screen.findByRole('button', { name: /הוספת \d+ מקומות למפה/ }, { timeout: 5000 })
  }

  it('reads every link and picks only the safe ones', async () => {
    await readAll()
    await waitFor(() => expect(screen.getByLabelText('לכלול את שורה 1')).toBeChecked())
    expect(screen.getByLabelText('לכלול את שורה 2')).not.toBeChecked()   // may already exist
    expect(screen.getByText('ייתכן שכבר קיים:')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByLabelText('לכלול את שורה 3')).not.toBeChecked()) // repeats line 1
    expect(screen.getByText('אותו מקום כמו שורה 1')).toBeInTheDocument()
    expect(screen.getByLabelText('לכלול את שורה 4')).toBeDisabled()     // failed
    expect(screen.getByText(/לא הצלחנו לפתוח את הקישור/)).toBeInTheDocument()
    expect(screen.getByLabelText('לכלול את שורה 5')).not.toBeChecked()   // no name
    expect(screen.getByText(/מיקום לפי מרכז המפה בלבד/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'הוספת 1 מקומות למפה' })).toBeEnabled()
  })

  it('adds the chosen places with the settings for all, and shows the result', async () => {
    bulkCreate.mockResolvedValue({ created: [{ index: 0, id: 900, name: 'פארק הקישון' }, { index: 1, id: 901, name: 'עמק' }], skipped: [] })
    await readAll()

    // Line 5 had no name: give it one and include it
    fireEvent.change(screen.getByLabelText('שם המקום בשורה 5'), { target: { value: 'עמק' } })
    fireEvent.click(screen.getByLabelText('לכלול את שורה 5'))
    fireEvent.change(screen.getByLabelText('קטגוריה לכולם'), { target: { value: 'מים' } })
    fireEvent.change(screen.getByLabelText('רמת קושי לכולם'), { target: { value: 'קל' } })
    fireEvent.click(screen.getByRole('button', { name: 'החלה על כל השורות' }))
    fireEvent.click(screen.getByRole('button', { name: 'הוספת 2 מקומות למפה' }))

    await screen.findByText(/נוספו 2 מקומות למפה/)
    expect(bulkCreate).toHaveBeenCalledWith([
      { name: 'פארק הקישון', latitude: 32.804, longitude: 35.029, category: 'מים', difficulty: 'קל', googlePlaceId: 'ChIJkishon01', coordsVerified: true },
      { name: 'עמק', latitude: 31.5, longitude: 35.1, category: 'מים', difficulty: 'קל', googlePlaceId: null, coordsVerified: false },
    ])
    expect(screen.getAllByRole('link', { name: 'לדף המקום' })[0]).toHaveAttribute('href', '/POIDetail?id=900')
    expect(screen.getByLabelText('לכלול את שורה 1')).toBeDisabled()
  })
})
