import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const { nearby, list, toastError, map } = vi.hoisted(() => ({
  nearby: vi.fn(), list: vi.fn(), toastError: vi.fn(),
  map: { flyTo: vi.fn(), flyToBounds: vi.fn(), fitBounds: vi.fn(), setMinZoom: vi.fn(), getBoundsZoom: () => 7, on: vi.fn(), off: vi.fn(), invalidateSize: vi.fn(), addLayer: vi.fn(), removeLayer: vi.fn() },
}));
vi.mock('react-leaflet', () => ({
  MapContainer: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  Polygon: ({ children }: { children: React.ReactNode }) => <div data-testid="region">{children}</div>,
  Tooltip: () => null, Circle: () => null, Marker: () => <div data-testid="me" />, useMap: () => map, useMapEvents: () => null,
}));
vi.mock('../utils/mapTiles', () => ({ BaseTileLayer: () => null }));
vi.mock('sonner', () => ({ toast: { error: toastError } }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: null }) }));
vi.mock('../context/TripBucketContext', () => ({ useTripBucket: () => ({ addPoi: vi.fn(), removePoi: vi.fn(), hasPoi: () => false }) }));
vi.mock('../components/LockedFeature', () => ({ useGuestLock: () => ({ guardAction: (f: () => void) => f(), isGuest: false, PromptComponent: null }) }));
vi.mock('../components/TripBucketFab', () => ({ default: () => null }));
vi.mock('../components/TripBucketSheet', () => ({ default: () => null }));
vi.mock('../components/RouteLayer', () => ({ default: () => null }));
vi.mock('../components/assistant/AssistantLauncher', () => ({ default: () => null }));
vi.mock('../api', async orig => ({
  ...(await orig<typeof import('../api')>()),
  api: { regions: { list: async () => [{ id: 1, name: 'כרמל', color: '#0a0', center_lat: 32.7, center_lng: 35, zoom: 11, polygon_coords: [[32, 35]] }] }, locations: { list, getNearbyUser: nearby } },
}));

import MapView from './MapView';

const place = (id: number, latitude: number) => ({ id, name: `מקום ${id}`, category: 'מעיין', latitude, longitude: 35.1, distance_meters: 1 });
const locate = (run: (ok: (p: unknown) => void, fail: (e: unknown) => void) => void) =>
  Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition: run } });
function Address() { return <output data-testid="address">{useLocation().search}</output>; }
const show = (from = '/MapView') => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[from]}><MapView /><Address /></MemoryRouter>
  </QueryClientProvider>,
);

describe('MapView: around me', () => {
  beforeEach(() => { vi.clearAllMocks(); nearby.mockResolvedValue([place(1, 32.81), place(2, 32.79)]); list.mockResolvedValue([]); });

  it('shows what is around the user, moves there, and keeps the position out of the address', async () => {
    locate(ok => ok({ coords: { latitude: 32.80612, longitude: 35.10634, accuracy: 15 } }));
    show();
    expect(await screen.findByTestId('region')).toBeInTheDocument();
    expect(nearby).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'מה יש סביבי' }));
    expect(await screen.findByText('2 אתרים עד 25 ק״מ ממך')).toBeInTheDocument();
    expect(nearby).toHaveBeenCalledWith(32.81, 35.11, 100, 25000);
    expect(screen.getByTestId('me')).toBeInTheDocument();
    expect(screen.queryByTestId('region')).not.toBeInTheDocument();
    await waitFor(() => expect(map.flyToBounds).toHaveBeenCalledTimes(1));
    await new Promise(r => setTimeout(r, 500));
    expect(screen.getByTestId('address')).toHaveTextContent(/^\?near=1$/);

    fireEvent.click(screen.getByRole('button', { name: 'כרמל' }));
    await waitFor(() => expect(list).toHaveBeenCalled());
    expect(screen.queryByTestId('me')).not.toBeInTheDocument();
  });

  it('is not sent back to the whole country when the address changes', async () => {
    locate(ok => ok({ coords: { latitude: 32.806, longitude: 35.106, accuracy: 15 } }));
    show('/MapView?lat=31.4&lng=35.1&zoom=9');
    fireEvent.click(await screen.findByRole('button', { name: 'מה יש סביבי' }));
    await waitFor(() => expect(map.flyToBounds).toHaveBeenCalled());
    expect(map.fitBounds).not.toHaveBeenCalled();
  });

  it('explains a refusal and leaves the map as it was', async () => {
    locate((_, fail) => fail({ code: 1 }));
    show();
    await screen.findByTestId('region');
    fireEvent.click(screen.getByRole('button', { name: 'מה יש סביבי' }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(expect.stringContaining('אין הרשאה')));
    expect(screen.getByTestId('region')).toBeInTheDocument();
    expect(nearby).not.toHaveBeenCalled();
  });
});
