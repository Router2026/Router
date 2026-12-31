import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { api, setAuthToken, onSessionExpired, onTokenRefreshed, tokenSecondsLeft, TimeoutError, GET_TIMEOUT_MS } from './api';

const jwt = (exp: number) => `h.${btoa(JSON.stringify({ exp })).replace(/=+$/, '')}.s`;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const nowSec = () => Math.floor(Date.now() / 1000);

beforeEach(() => { localStorage.clear(); setAuthToken(null); });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('tokenSecondsLeft', () => {
  it('reads the exp claim', () => {
    expect(tokenSecondsLeft(jwt(1000), 400_000)).toBe(600);
  });
  it('is null for a token it cannot read', () => {
    expect(tokenSecondsLeft('not-a-jwt')).toBeNull();
  });
});

describe('session handling', () => {
  it('refreshes a token about to expire before the request, so the server never sees a guest', async () => {
    const old = jwt(nowSec() + 10);
    setAuthToken(old);
    localStorage.setItem('router_refresh_token', 'r1');
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/auth/refresh')) return json({ data: { token: 'fresh', refresh_token: 'r2' } });
      return json({ data: { auth: (init?.headers as Record<string, string>).Authorization } });
    });
    vi.stubGlobal('fetch', fetchMock);
    const seen: string[] = [];
    const off = onTokenRefreshed(t => seen.push(t));
    await api.auth.checkUsername('x').catch(() => undefined);
    off();
    expect(fetchMock.mock.calls[0][0]).toMatch(/\/auth\/refresh$/);
    expect((fetchMock.mock.calls[1][1]!.headers as Record<string, string>).Authorization).toBe('Bearer fresh');
    expect(seen).toEqual(['fresh']);
    expect(localStorage.getItem('router_refresh_token')).toBe('r2');
  });

  it('a signed-in 401 whose refresh fails ends the session', async () => {
    setAuthToken(jwt(nowSec() + 3600));
    vi.stubGlobal('fetch', vi.fn(async (url: string) =>
      url.endsWith('/auth/refresh') ? json({ error: 'bad' }, 401) : json({ error: { code: 'AUTH_ERROR' } }, 401)));
    localStorage.setItem('router_refresh_token', 'r1');
    const expired = vi.fn();
    const off = onSessionExpired(expired);
    await expect(api.users.me()).rejects.toMatchObject({ status: 401 });
    off();
    expect(expired).toHaveBeenCalledTimes(1);
  });

  it('a wrong password on sign-in is not a session end', async () => {
    setAuthToken(jwt(nowSec() + 3600));
    vi.stubGlobal('fetch', vi.fn(async () => json({ error: { code: 'AUTH_ERROR' } }, 401)));
    const expired = vi.fn();
    const off = onSessionExpired(expired);
    await expect(api.auth.login('a@b.co', 'x')).rejects.toMatchObject({ status: 401 });
    off();
    expect(expired).not.toHaveBeenCalled();
  });

  it('a read that hangs fails with a timeout instead of waiting forever', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn((_url: string, init?: RequestInit) => new Promise((_res, rej) => {
      init?.signal?.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')));
    })));
    const p = api.users.me();
    const check = expect(p).rejects.toBeInstanceOf(TimeoutError);
    await vi.advanceTimersByTimeAsync(GET_TIMEOUT_MS + 10);
    await check;
  });

  it('a token refresh that hangs does not hold the page forever', async () => {
    vi.useFakeTimers();
    setAuthToken(jwt(nowSec() - 10));
    localStorage.setItem('router_refresh_token', 'r1');
    vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => (url.endsWith('/auth/refresh')
      ? new Promise((_res, rej) => { init?.signal?.addEventListener('abort', () => rej(init.signal!.reason)); })
      : Promise.resolve(json({ data: [] })))));
    const done = vi.fn();
    void api.regions.list().then(done);
    await vi.advanceTimersByTimeAsync(GET_TIMEOUT_MS + 10);
    expect(done).toHaveBeenCalled();
    expect(localStorage.getItem('router_refresh_token')).toBe('r1'); // no answer isn't "session over"
  });

  it('slow server errors stop being retried once the time budget is used', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(() => new Promise(res => { setTimeout(() => res(json({}, 503)), 8000); }));
    vi.stubGlobal('fetch', fetchMock);
    const check = expect(api.regions.list()).rejects.toMatchObject({ status: 503 });
    await vi.advanceTimersByTimeAsync(20_000);
    await check;
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
