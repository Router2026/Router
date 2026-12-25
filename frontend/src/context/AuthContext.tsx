import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { QueryClientContext } from '@tanstack/react-query';
import { api, ApiError, setAuthToken, onSessionExpired, onTokenRefreshed, tokenSecondsLeft, type UserProfile } from "../api";
import { toast } from "sonner";
import { userKeys } from "../hooks/useUserProfile";
import { clearSavedTrips } from "../utils/offlineTrips";
import { clearSession } from "../hooks/useSessionState";
import { writeWizard } from "../utils/tripWizard";

export interface GuestUser {
  isGuest: true;
  username: string;
  id: 'guest';
  xp_points: 0;
  level: string;
}

interface AuthState {
  user: UserProfile | GuestUser | null;
  token: string | null;
  isLoggedIn: boolean;
  isGuest: boolean;
  isLoading: boolean;
  /** The saved session couldn't be checked (slow or no network) and there is no saved profile. */
  restoreFailed: boolean;
}

interface AuthContextValue extends AuthState {
  /** Checks the saved session with the server again (after restoreFailed). */
  retryRestore: () => void;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, fullName: string, username: string) => Promise<{ requiresVerification: true }>;
  /** Signs in with a token the server issued; a refresh token from the same sign-in may come with it. */
  loginWithToken: (token: string, refreshToken?: string | null) => Promise<void>;
  loginAsGuest: () => void;
  upgradeGuest: () => void;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const TOKEN_KEY = 'router_auth_token';
const REFRESH_KEY = 'router_refresh_token';
const GUEST_KEY = 'router_guest_mode';
/** Last profile the server returned, so a signed-in user stays signed in with no connection. */
const CACHED_USER_KEY = 'router_cached_user';
const GUEST_USER: GuestUser = { isGuest: true, username: 'אורח', id: 'guest', xp_points: 0, level: 'אורח' };

function readCachedUser(): UserProfile | null {
  try {
    const raw = localStorage.getItem(CACHED_USER_KEY);
    return raw ? (JSON.parse(raw) as UserProfile) : null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: Readonly<{ children: React.ReactNode }>) {
  const [state, setState] = useState<AuthState>({
    user: null, token: null, isLoggedIn: false, isGuest: false, isLoading: true, restoreFailed: false,
  });
  const queryClient = useContext(QueryClientContext);

  const restore = useCallback(() => {
    const stored = localStorage.getItem(TOKEN_KEY);
    const isGuest = localStorage.getItem(GUEST_KEY) === 'true';
    const signedOut = { user: null, token: null, isLoggedIn: false, isGuest: false, isLoading: false, restoreFailed: false };

    if (!stored) {
      setState(isGuest ? { ...signedOut, user: GUEST_USER, isGuest: true } : signedOut);
      return;
    }
    // Render at once with the last profile we saw; /auth/me confirms it in the background.
    // Waiting for it left protected pages (/Profile) blank for seconds on a direct visit.
    const cachedAtBoot = readCachedUser();
    setState(cachedAtBoot
      ? { user: cachedAtBoot, token: stored, isLoggedIn: true, isGuest: false, isLoading: false, restoreFailed: false }
      : s => ({ ...s, isLoading: true, restoreFailed: false }));
    // The profile page's data in parallel with the session check, not after it (each call is
    // seconds on the current server region).
    void queryClient?.prefetchQuery({ queryKey: userKeys.me(), queryFn: () => api.users.me() });

    api.auth.me(stored)
      .then(user => {
        localStorage.removeItem(GUEST_KEY); // a real session wins over a stale guest flag
        // A refresh during the check stored a new token: use it, not the expired one.
        const token = localStorage.getItem(TOKEN_KEY) ?? stored;
        setState({ user, token, isLoggedIn: true, isGuest: false, isLoading: false, restoreFailed: false });
      })
      .catch((err) => {
        const rejected = err instanceof ApiError && (err.status === 401 || err.status === 403);
        if (rejected) {
          // The server says the session is over: nothing saved may keep showing "signed in".
          localStorage.removeItem(TOKEN_KEY);
          localStorage.removeItem(REFRESH_KEY);
          localStorage.removeItem(CACHED_USER_KEY);
          setState(isGuest ? { ...signedOut, user: GUEST_USER, isGuest: true } : signedOut);
          return;
        }
        // Slow or no network, or a 5xx: keep the token. With a saved profile the app keeps working
        // (saved trips open offline); without one, say so and offer a retry, instead of signing
        // the user out (it used to drop the token here) or showing a blank page.
        const cached = readCachedUser();
        if (cached) {
          setState({ user: cached, token: stored, isLoggedIn: true, isGuest: false, isLoading: false, restoreFailed: false });
        } else {
          setState({ user: null, token: null, isLoggedIn: false, isGuest: false, isLoading: false, restoreFailed: true });
        }
      });
  }, [queryClient]);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- restoring the saved session once
  useEffect(() => { restore(); }, [restore]);

  // One source of truth with the server: a refreshed token replaces the stored one, and a
  // session the server ended signs the app out (protected pages then go to Login and come back).
  useEffect(() => {
    const offToken = onTokenRefreshed(token => setState(s => (s.isLoggedIn ? { ...s, token } : s)));
    const offExpired = onSessionExpired(() => {
      if (!localStorage.getItem(TOKEN_KEY)) return;
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(REFRESH_KEY);
      localStorage.removeItem(CACHED_USER_KEY);
      setAuthToken(null);
      setState({ user: null, token: null, isLoggedIn: false, isGuest: false, isLoading: false, restoreFailed: false });
      toast.error('החיבור פג. התחברו שוב כדי להמשיך.', { id: 'session-expired' });
    });
    return () => { offToken(); offExpired(); };
  }, []);

  // Back from the background (Android): an expired token is renewed now, before the user acts,
  // so the screen never says "signed in" while the server would see a guest.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      const token = localStorage.getItem(TOKEN_KEY);
      if (!token) return;
      const left = tokenSecondsLeft(token);
      if (left !== null && left < 120) void api.auth.me().catch(() => { /* expired → onSessionExpired */ });
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  // Another account (or none) means another user's data: drop every cached query
  // (profile, my reports, my reviews…) so the previous account's numbers never show.
  const accountId = state.user && !('isGuest' in state.user) ? state.user.id : null;
  const lastAccountId = useRef<UserProfile['id'] | null | undefined>(undefined);
  useEffect(() => {
    if (state.isLoading) return;
    const prev = lastAccountId.current;
    lastAccountId.current = accountId;
    if (prev !== undefined && prev !== accountId) queryClient?.clear();
  }, [accountId, state.isLoading, queryClient]);

  useEffect(() => {
    if (!state.isLoggedIn || !state.user || 'isGuest' in state.user) return;
    try { localStorage.setItem(CACHED_USER_KEY, JSON.stringify(state.user)); } catch { /* storage blocked */ }
  }, [state.isLoggedIn, state.user]);

  const login = useCallback(async (email: string, password: string) => {
    const { user, token, refresh_token } = await api.auth.login(email, password);
    localStorage.setItem(TOKEN_KEY, token); // NOSONAR S5808 — JWT stored in localStorage by design
    // A refresh token left from another account would sign that account back in on the first 401.
    if (refresh_token) localStorage.setItem(REFRESH_KEY, refresh_token); // NOSONAR S5808
    else localStorage.removeItem(REFRESH_KEY);
    localStorage.removeItem(GUEST_KEY);
    setState({ user, token, isLoggedIn: true, isGuest: false, isLoading: false, restoreFailed: false });
  }, []);

  const register = useCallback(async (email: string, password: string, fullName: string, username: string) => {
    return await api.auth.register(email, password, fullName, username);
  }, []);

  const loginWithToken = useCallback(async (token: string, refreshToken?: string | null) => {
    localStorage.setItem(TOKEN_KEY, token); // NOSONAR S5808
    localStorage.removeItem(GUEST_KEY);
    if (refreshToken) localStorage.setItem(REFRESH_KEY, refreshToken); // NOSONAR S5808
    else localStorage.removeItem(REFRESH_KEY);
    localStorage.removeItem(CACHED_USER_KEY);
    const user = await api.auth.me(token);
    setState({ user, token, isLoggedIn: true, isGuest: false, isLoading: false, restoreFailed: false });
  }, []);

  const loginAsGuest = useCallback(() => {
    localStorage.setItem(GUEST_KEY, 'true');
    // Drop every trace of the last account: a leftover refresh token let the first 401
    // silently sign the "guest" back in as that account (and the cached profile came back offline).
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(REFRESH_KEY);
    localStorage.removeItem(CACHED_USER_KEY);
    setAuthToken(null);
    setState({ user: GUEST_USER, token: null, isLoggedIn: false, isGuest: true, isLoading: false, restoreFailed: false });
  }, []);

  const upgradeGuest = useCallback(() => {
    localStorage.removeItem(GUEST_KEY);
    setState({ user: null, token: null, isLoggedIn: false, isGuest: false, isLoading: false, restoreFailed: false });
  }, []);

  const logout = useCallback(() => {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(REFRESH_KEY);
    localStorage.removeItem(GUEST_KEY);
    localStorage.removeItem(CACHED_USER_KEY);
    clearSavedTrips();
    clearSession();
    writeWizard(null); // the planner form's draft can hold a home address
    setState({ user: null, token: null, isLoggedIn: false, isGuest: false, isLoading: false, restoreFailed: false });
  }, []);

  const value = useMemo(
    () => ({ ...state, retryRestore: restore, login, register, loginWithToken, loginAsGuest, upgradeGuest, logout }),
    [state, restore, login, register, loginWithToken, loginAsGuest, upgradeGuest, logout],
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}

/** Like useAuth, but null outside AuthProvider (for providers and components tested without it). */
// eslint-disable-next-line react-refresh/only-export-components
export function useOptionalAuth(): AuthContextValue | null {
  return useContext(AuthContext);
}
