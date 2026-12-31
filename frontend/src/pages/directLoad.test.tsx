// Opening a page directly while the server fails: every page must end in a message with
// "נסה שוב" (never a skeleton that stays, a blank section, or a wrong "not found"), and the
// retry must load it.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactElement } from 'react';

const calls = vi.hoisted(() => ({ run: vi.fn() }));
vi.mock('../api', async orig => {
  const real = await orig<typeof import('../api')>();
  // Every api.<group>.<call>() goes through one switch: fail, or never answer.
  const group = (g: string) => new Proxy({}, { get: (_t, name) => (...args: unknown[]) => calls.run(`${g}.${String(name)}`, args) });
  const api = new Proxy({}, { get: (_t, g) => group(String(g)) });
  return { ...real, api, base44: { entities: { UserProfile: { list: () => calls.run('leaderboard') }, VideoPost: { list: () => calls.run('videos') } } } };
});
const user = { id: '1', username: 'dana', full_name: 'דנה' };
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user, isGuest: false, isLoggedIn: true, isLoading: false, loginAsGuest: vi.fn() }) }));
vi.mock('../components/LockedFeature', () => ({ useGuestLock: () => ({ guardAction: (f: () => void) => f(), PromptComponent: null }) }));

import { ApiError } from '../api';
import { FavoritesProvider } from '../context/FavoritesContext';
import Home from './Home';
import Landing from './Landing';
import Reports from './Reports';
import Favorites from './Favorites';
import Leaderboard from './Leaderboard';
import CommunityVideos from './CommunityVideos';
import MyPlaces from './MyPlaces';
import EditMyPlace from './EditMyPlace';
import Plans from './Plans';
import PlanDetail from './PlanDetail';
import Invite from './Invite';
import PlanJoin from './PlanJoin';
import TripDetail from './TripDetail';
import TripLive from './TripLive';
import TripRecap from './TripRecap';
import PublicTripDetail from './PublicTripDetail';
import PublicUserProfile from './PublicUserProfile';
import ProfileEdit from './ProfileEdit';

const PAGES: [name: string, page: ReactElement, path: string, at: string, message: string, call: string][] = [
  ['Home: recommended', <Home />, '/', '/', 'המקומות המומלצים לא נטענו', 'locations.getFeatured'],
  ['Home: regions', <Home />, '/', '/', 'האזורים לא נטענו', 'regions.list'],
  ['Landing: examples', <Landing />, '/', '/', 'הדוגמאות לא נטענו', 'locations.getFeatured'],
  ['Reports', <Reports />, '/', '/', 'הדיווחים לא נטענו', 'reports.list'],
  ['Favorites', <Favorites />, '/', '/', 'המועדפים לא נטענו', 'favorites.list'],
  ['Leaderboard', <Leaderboard />, '/', '/', 'טבלת המובילים לא נטענה', 'leaderboard'],
  ['CommunityVideos', <CommunityVideos />, '/', '/', 'הסרטונים לא נטענו', 'videos'],
  ['MyPlaces', <MyPlaces />, '/', '/', 'המיקומים שלך לא נטענו', 'communityPois.myPlaces'],
  ['EditMyPlace', <EditMyPlace />, '/p/:id', '/p/5', 'המיקום לא נטען', 'communityPois.get'],
  ['Plans', <Plans />, '/', '/', 'התוכניות לא נטענו', 'plans.list'],
  ['PlanDetail', <PlanDetail />, '/p/:id', '/p/5', 'התוכנית לא נטענה', 'plans.get'],
  ['Invite', <Invite />, '/i/:token', '/i/abc', 'ההזמנה לא נטענה', 'collab.previewInvite'],
  ['PlanJoin', <PlanJoin />, '/i/:token', '/i/abc', 'ההזמנה לא נטענה', 'plans.previewInvite'],
  ['TripDetail', <TripDetail />, '/', '/?id=5', 'המסלול לא נטען', 'trips.get'],
  ['TripLive', <TripLive />, '/', '/?id=5', 'המסלול לא נטען', 'trips.get'],
  ['TripRecap', <TripRecap />, '/', '/?id=5', 'המסלול לא נטען', 'trips.get'],
  ['PublicTripDetail', <PublicTripDetail />, '/t/:id', '/t/5', 'המסלול לא נטען', 'publicTrips.get'],
  ['PublicUserProfile', <PublicUserProfile />, '/u/:id', '/u/5', 'הפרופיל לא נטען', 'userProfiles.get'],
  ['ProfileEdit', <ProfileEdit />, '/', '/', 'הפרופיל לא נטען', 'users.me'],
];

const show = (page: ReactElement, path: string, at: string) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[at]}>
      <FavoritesProvider><Routes><Route path={path} element={page} /></Routes></FavoritesProvider>
    </MemoryRouter>
  </QueryClientProvider>,
);
const timesAsked = (call: string) => calls.run.mock.calls.filter(c => c[0] === call).length;
const box = async (message: string) =>
  (await screen.findByText(message, { exact: false })).closest('[role=alert]') as HTMLElement;

beforeEach(() => {
  localStorage.clear();
  calls.run.mockReset().mockImplementation(async () => { throw new ApiError('down', undefined, 503); });
});

describe('a page opened directly while the server is down', () => {
  it.each(PAGES)('%s says it did not load, and retries', async (_name, page, path, at, message, call) => {
    show(page, path, at);
    const alert = await box(message);
    const before = timesAsked(call);
    expect(before).toBeGreaterThan(0);
    fireEvent.click(alert.querySelector('button')!);
    await waitFor(() => expect(timesAsked(call)).toBeGreaterThan(before));
    expect(await box(message)).toBeInTheDocument(); // still down: back to the message, not a skeleton
  });
});

describe('a page whose content is really gone', () => {
  it.each([
    ['TripDetail', <TripDetail />, '/', '/?id=5', 'המסלול לא נמצא'],
    ['PublicTripDetail', <PublicTripDetail />, '/t/:id', '/t/5', 'המסלול לא נמצא'],
    ['PublicUserProfile', <PublicUserProfile />, '/u/:id', '/u/5', 'לא נמצא פרופיל'],
    ['PlanDetail', <PlanDetail />, '/p/:id', '/p/5', 'התוכנית לא נמצאה'],
    ['Invite', <Invite />, '/i/:token', '/i/abc', 'הקישור כבר לא פעיל'],
  ] as [string, ReactElement, string, string, string][])('%s still says "not found"', async (_n, page, path, at, text) => {
    calls.run.mockImplementation(async () => { throw new ApiError('gone', 'NOT_FOUND', 404); });
    show(page, path, at);
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'נסה שוב' })).not.toBeInTheDocument();
  });
});
