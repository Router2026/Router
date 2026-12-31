import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: null, isGuest: false }) }));
vi.mock('../context/FavoritesContext', () => ({ useFavorites: () => ({ isFavorite: () => false, toggleFavorite: vi.fn() }) }));
vi.mock('../context/TripBucketContext', () => ({ useTripBucket: () => ({ addPoi: vi.fn(), removePoi: vi.fn(), hasPoi: () => false }) }));
vi.mock('../components/LockedFeature', () => ({ useGuestLock: () => ({ guardAction: (f: () => void) => f(), PromptComponent: null }) }));
vi.mock('../components/TripBucketFab', () => ({ default: () => null }));
vi.mock('../components/TripBucketSheet', () => ({ default: () => null }));
vi.mock('../components/assistant/AssistantLauncher', () => ({ default: () => null }));
vi.mock('../hooks/useLocations', () => ({ useRegions: () => ({ data: [] }), useLocationMeta: () => ({ data: undefined }) }));
vi.mock('../api', async orig => ({ ...(await orig<typeof import('../api')>()), geocodeCity: vi.fn(async () => null) }));

import Explore from './Explore';

const PLACE: Record<string, string> = { 'מפל': 'מפל התנור', 'תצפית': 'תצפית ארבל', '': 'כל המקומות' };
const row = (name: string) => ({ id: name.length, name, category: 'טבע', region: 'צפון', latitude: 32, longitude: 35 });
const json = (data: unknown) => new Response(JSON.stringify({ data }), { status: 200, headers: { 'X-Total-Count': '1' } });
const asked = (url: string) => { const p = new URL(url, 'http://x').searchParams; return p.get('q') ?? p.get('search') ?? ''; };
const answer = (url: string) => {
  const rows = [row(PLACE[asked(url)] ?? `תוצאה ${asked(url)}`)];
  return json(url.includes('/search?') ? { results: rows, meta: { mode: 'name', translated: false, query: '', searchedAs: '' } } : rows);
};
const fetchMock = vi.fn();

function Harness() {
  const navigate = useNavigate();
  return (
    <>
      <output data-testid="address">{decodeURIComponent(useLocation().search)}</output>
      <Link to="/Explore?q=תצפית">אחר</Link>
      <Link to="/Explore">נקי</Link>
      <button onClick={() => navigate(-1)}>אחורה</button>
      <Routes><Route path="/Explore" element={<Explore />} /><Route path="/POIDetail" element={<p>דף מקום</p>} /></Routes>
    </>
  );
}
const show = (at: string) => render(
  <QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={[at]}><Harness /></MemoryRouter></QueryClientProvider>,
);
const box = () => screen.getByRole('textbox') as HTMLInputElement;
const place = (name: string) => screen.findByRole('link', { name });

beforeEach(() => {
  sessionStorage.clear();
  fetchMock.mockReset().mockImplementation(async (url: string) => answer(url));
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} });
  window.scrollTo = vi.fn() as never;
});

describe('Explore: the address owns the search', () => {
  it('opens ?q= with the results of that query', async () => {
    show('/Explore?q=מפל');
    expect(await place('מפל התנור')).toBeInTheDocument();
    expect(box().value).toBe('מפל');
  });

  it('ignores a list saved from another search', async () => {
    const view = show('/Explore?q=מפל');
    fireEvent.click(await place('מפל התנור')); // saves the list
    expect(screen.getByText('דף מקום')).toBeInTheDocument();
    view.unmount();
    show('/Explore?q=תצפית'); // a new address typed in the same tab
    expect(await place('תצפית ארבל')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'מפל התנור' })).not.toBeInTheDocument();
    expect(box().value).toBe('תצפית');
  });

  it('refreshes the results and the box when moving between searches, and on Back', async () => {
    show('/Explore?q=מפל');
    await place('מפל התנור');
    fireEvent.click(screen.getByText('אחר'));
    expect(await place('תצפית ארבל')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'מפל התנור' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('נקי'));
    expect(await place('כל המקומות')).toBeInTheDocument();
    expect(box().value).toBe('');
    fireEvent.click(screen.getByText('אחורה'));
    expect(await place('תצפית ארבל')).toBeInTheDocument();
    expect(box().value).toBe('תצפית');
  });

  it('writes what is typed to the address, keeping the other filters in it', async () => {
    show('/Explore?category=טבע');
    await place('כל המקומות');
    fireEvent.change(box(), { target: { value: 'מפל' } });
    expect(await place('מפל התנור')).toBeInTheDocument();
    expect(screen.getByTestId('address')).toHaveTextContent('?category=טבע&q=מפל');
    expect(box().value).toBe('מפל');
  });

  it('drops a slow answer of the previous search', async () => {
    let late: (r: Response) => void = () => {};
    fetchMock.mockImplementation((url: string) => (asked(url) === 'מפל' ? new Promise(r => { late = r; }) : Promise.resolve(answer(url))));
    show('/Explore?q=מפל');
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    fireEvent.click(screen.getByText('אחר'));
    await place('תצפית ארבל');
    await act(async () => { late(answer('/api/locations/search?q=מפל')); });
    expect(screen.queryByRole('link', { name: 'מפל התנור' })).not.toBeInTheDocument();
    expect(await place('תצפית ארבל')).toBeInTheDocument();
  });

  it('Back from a place shows the saved list without loading again', async () => {
    show('/Explore?q=מפל');
    fireEvent.click(await place('מפל התנור'));
    const calls = fetchMock.mock.calls.length;
    fireEvent.click(screen.getByText('אחורה'));
    expect(await place('מפל התנור')).toBeInTheDocument();
    expect(fetchMock.mock.calls.length).toBe(calls);
  });
});

describe('Explore: when the server does not answer', () => {
  it('says so, and "נסה שוב" loads the same search', async () => {
    fetchMock.mockImplementation(async () => new Response('{}', { status: 500 }));
    show('/Explore?q=מפל');
    expect(await screen.findByRole('alert')).toHaveTextContent('לא הצלחנו לטעון את האתרים');
    fetchMock.mockImplementation(async (url: string) => answer(url));
    fireEvent.click(screen.getByRole('button', { name: 'נסה שוב' }));
    expect(await place('מפל התנור')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('a request that hangs ends in the error state', async () => {
    vi.useFakeTimers();
    try {
      fetchMock.mockImplementation((_u: string, init?: RequestInit) => new Promise((_r, rej) => {
        init?.signal?.addEventListener('abort', () => rej(init.signal!.reason));
      }));
      show('/Explore');
      await act(async () => { await vi.advanceTimersByTimeAsync(11_000); });
      expect(screen.getByRole('alert')).toHaveTextContent('לא הצלחנו לטעון את האתרים');
    } finally { vi.useRealTimers(); }
  });
});
