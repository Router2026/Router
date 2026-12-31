// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const publicTrips = vi.hoisted(() => ({ search: vi.fn(), popular: vi.fn(), suggest: vi.fn() }));
vi.mock('../api', () => ({ api: { publicTrips }, toast: { error: vi.fn() } }));
vi.mock('../hooks/useLocations', () => ({ useRegions: () => ({ data: [] }) }));
vi.mock('../components/NotificationBell', () => ({ default: () => null }));
vi.mock('../components/community/AiRouteSearch', () => ({ default: () => null }));
vi.mock('../components/community/TripCard', () => ({ default: ({ trip }: { trip: { name: string } }) => <article>{trip.name}</article>, CardSkeleton: () => null }));

import PublicTrips from './PublicTrips';

const page = (names: string[], over = {}) => ({ items: names.map((name, i) => ({ id: i + 1, name })), total: names.length, has_more: false, suggestion: null, relaxed: false, ...over });
const open = (at = '/trips') => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[at]}><PublicTrips /></MemoryRouter>
  </QueryClientProvider>,
);
const lastSearch = () => publicTrips.search.mock.calls.at(-1)![0];

describe('community routes: search', () => {
  beforeEach(() => {
    vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} });
    publicTrips.search.mockReset().mockResolvedValue(page(['א', 'ב']));
    publicTrips.popular.mockResolvedValue({ popular: ['מפלים'], topics: [] });
    publicTrips.suggest.mockResolvedValue([]);
  });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it('counts the results, and clears the search and the filters together', async () => {
    open('/trips?q=זוג&difficulty=קל');
    expect(await screen.findByText('נמצאו 2 מסלולים')).toBeInTheDocument();
    expect(lastSearch()).toMatchObject({ q: 'זוג', difficulty: 'קל', sort: 'relevance' });
    fireEvent.click(screen.getByRole('button', { name: 'נקה סינון' }));
    await waitFor(() => expect(lastSearch()).toMatchObject({ q: undefined, difficulty: undefined, sort: 'new' }));
    expect(screen.queryByRole('button', { name: 'נקה סינון' })).not.toBeInTheDocument();
  });

  it('offers the spelling the server suggests', async () => {
    publicTrips.search.mockResolvedValue(page([], { suggestion: 'מפלים' }));
    open('/trips?q=מפליס');
    const status = await screen.findByText('לא נמצאו מסלולים');
    expect(status).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'מפלים' }));
    await waitFor(() => expect(lastSearch()).toMatchObject({ q: 'מפלים' }));
  });

  it('searches a popular search on tap', async () => {
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'מפלים' }));
    await waitFor(() => expect(lastSearch()).toMatchObject({ q: 'מפלים', sort: 'relevance' }));
  });
});
