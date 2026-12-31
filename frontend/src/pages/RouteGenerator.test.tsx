// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  publicTrips: { create: vi.fn(async (_: Record<string, unknown>) => ({ id: 7 })) },
  trips: { create: vi.fn(async (_: Record<string, unknown>) => ({ id: 8 })) },
}));
vi.mock('../api', () => ({ api, toast: { error: vi.fn(), success: vi.fn() }, streamSmartBuild: vi.fn() }));
vi.mock('../components/RouteMap', () => ({ default: () => null }));
vi.mock('../components/route-builder/PlacesStep', () => ({ default: () => null, SMART_BUILD_MAX: 8 }));
vi.mock('../components/route-builder/RegionStep', () => ({ default: () => null }));
vi.mock('../hooks/useLocations', () => ({ useRegions: () => ({ data: [] }) }));
vi.mock('../context/TripBucketContext', () => ({ useTripBucket: () => ({ items: [], addPoi: vi.fn(), removePoi: vi.fn(), hasPoi: () => false, clearBucket: vi.fn() }) }));

import RouteGenerator from './RouteGenerator';

const poi = (id: string) => ({ id, name: `p${id}`, category: 'נחל', region: 'גולן', latitude: 33, longitude: 35.6, duration_minutes: 60 });
const stop = (id: string, at: string) => ({ location_id: id, poi_name: `p${id}`, arrival_time: at, departure_time: '12:00', duration_minutes: 60 });
const smart_plan = { route_title: 'יום בגולן', overview: 'טקסט של הסוכנים', stops: [stop('1', '10:00'), stop('2', '11:30')] };

function open(agents: boolean, runId?: string) {
  const state = { bucketPois: [poi('1'), poi('2')], alreadyOrdered: true, userLocation: { lat: 33, lng: 35.5 }, routeMeta: agents ? { smart_plan: { ...smart_plan, ai_run_id: runId } } : undefined };
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[{ pathname: '/RouteGenerator', state }]}><RouteGenerator /></MemoryRouter>
    </QueryClientProvider>,
  );
}
const publish = async () => {
  fireEvent.click(screen.getByText('פרסם לכולם'));
  fireEvent.click(await screen.findByText('פרסם מסלול'));
  await waitFor(() => expect(api.publicTrips.create).toHaveBeenCalled());
  return api.publicTrips.create.mock.calls[0][0];
};
const describeAs = (text: string) => fireEvent.change(document.querySelector('#route-desc')!, { target: { value: text } });

describe('publishing from the route builder', { timeout: 20_000 }, () => {
  beforeEach(() => { sessionStorage.clear(); api.publicTrips.create.mockClear(); api.trips.create.mockClear(); });
  afterEach(cleanup);

  it("sends the agents' text as theirs when nobody touched it", async () => {
    open(true);
    expect(await publish()).toMatchObject({ description: 'טקסט של הסוכנים', user_description: undefined, style: 'טבע' });
  });

  it("sends the user's words instead of the agents', and up to three styles", async () => {
    open(true);
    describeAs('המילים שלי');
    fireEvent.click(screen.getByText('פרסם לכולם'));
    const dialog = document.querySelector<HTMLElement>('[id="rg-pub-desc"]')!;
    expect((dialog as HTMLTextAreaElement).value).toBe('המילים שלי');
    const styles = within(dialog.parentElement!.parentElement!);
    fireEvent.click(styles.getByText('שקיעה'));
    fireEvent.click(styles.getByText('מים'));
    expect(styles.getByText('נוף')).toBeDisabled();
    fireEvent.click(screen.getByText('פרסם מסלול'));
    await waitFor(() => expect(api.publicTrips.create).toHaveBeenCalled());
    expect(api.publicTrips.create.mock.calls[0][0]).toMatchObject({ description: undefined, user_description: 'המילים שלי', style: 'טבע, שקיעה, מים' });
  });

  it('publishes no text when it was emptied', async () => {
    open(true);
    describeAs('  ');
    const sent = await publish();
    expect([sent.description, sent.user_description]).toEqual([undefined, undefined]);
  });

  it('sends the AI run only for a route the AI planner made', async () => {
    open(true, 'run-1');
    expect((await publish()).ai_run_id).toBe('run-1');
  });

  it('a hand-built route, or a bucket the AI only ordered, carries no AI run', async () => {
    open(false);
    expect((await publish()).ai_run_id).toBeUndefined();
    cleanup(); sessionStorage.clear(); api.publicTrips.create.mockClear();
    open(true);
    expect((await publish()).ai_run_id).toBeUndefined();
  });

  it('saves the text of a hand-built route', async () => {
    open(false);
    describeAs('טיול שלי');
    fireEvent.click(screen.getByText('שמור מסלול'));
    await waitFor(() => expect(api.trips.create).toHaveBeenCalled());
    expect(api.trips.create.mock.calls[0][0]).toMatchObject({ description: 'טיול שלי', style: 'טבע' });
  });
});
