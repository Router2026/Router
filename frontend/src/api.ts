// src/api.ts — UPDATED: image upload, ratings, nearby locations
/* eslint-disable @typescript-eslint/no-explicit-any */

import { toast } from 'sonner';
import type { BillingStatus } from './utils/billing';

export const BASE_URL = (import.meta.env.VITE_API_URL ?? '') + '/api';

let _token: string | null = null;
export function setAuthToken(t: string | null) { _token = t; }
export function getAuthToken() { return _token; }

export class ApiError extends Error {
  code?: string;
  status?: number;
  /** Seconds from the Retry-After header (e.g. on 429), when present. */
  retryAfterSec?: number;
  /** With AI_QUOTA: what is left of the free AI plans, and when they renew. */
  allowance?: PlanAllowance;
  constructor(message: string, code?: string, status?: number, retryAfterSec?: number) {
    super(message);
    this.code = code;
    this.status = status;
    this.retryAfterSec = retryAfterSec;
  }
}

export { toast };

/**
 * A random id this browser keeps, sent with every request. It says nothing about the person; the server
 * uses it (hashed) only to notice several accounts on one device, for the free AI quota and credits.
 */
function deviceHeader(): Record<string, string> {
  try {
    let id = localStorage.getItem('router_device_id');
    if (!id) {
      id = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
      localStorage.setItem('router_device_id', id); // NOSONAR S5808
    }
    return { 'X-Device-Id': id };
  } catch { return {}; }
}

const TOKEN_KEY = 'router_auth_token';
const REFRESH_KEY = 'router_refresh_token';
const MAX_RETRIES = 3;

let _refreshing: Promise<string | null> | null = null;

// ── Session events ─────────────────────────────────────────────
// AuthContext listens, so the UI and the server never disagree on who is signed in:
//   token refreshed → the context stores the new token (it used to keep the expired one)
//   session expired → a signed-in request got 401 and the refresh failed: the context signs out
type Listener<T> = (v: T) => void;
const tokenListeners = new Set<Listener<string>>();
const expiredListeners = new Set<Listener<void>>();
export function onTokenRefreshed(cb: Listener<string>) { tokenListeners.add(cb); return () => { tokenListeners.delete(cb); }; }
export function onSessionExpired(cb: Listener<void>) { expiredListeners.add(cb); return () => { expiredListeners.delete(cb); }; }

/** Seconds until the JWT's exp claim; null when it can't be read (legacy or malformed token). */
export function tokenSecondsLeft(token: string, now = Date.now()): number | null {
  try {
    const part = token.split('.')[1];
    if (!part) return null;
    const json = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/'))) as { exp?: number };
    return typeof json.exp === 'number' ? json.exp - now / 1000 : null;
  } catch { return null; }
}

/**
 * The access token lives an hour. Public routes with optional sign-in (place page, ratings,
 * favorites state) answer an expired token as a guest with 200, not 401, so waiting for a 401
 * left the app showing "signed in" while the server saw a guest (after an hour in the background
 * on Android). Refresh shortly before it expires instead.
 */
async function freshToken(token: string | null): Promise<string | null> {
  if (!token || !localStorage.getItem(REFRESH_KEY)) return token;
  const left = tokenSecondsLeft(token);
  if (left === null || left > 60) return token;
  return (await attemptTokenRefresh()) ?? token;
}

async function attemptTokenRefresh(): Promise<string | null> {
  if (_refreshing) return _refreshing;
  _refreshing = (async () => {
    const refreshToken = localStorage.getItem(REFRESH_KEY);
    if (!refreshToken) return null;
    try {
      const res = await fetch(`${BASE_URL}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: refreshToken }),
        // Every request waits for this one: without a limit, a hung refresh hung the whole page.
        signal: timeoutSignal(GET_TIMEOUT_MS),
      });
      if (!res.ok) { localStorage.removeItem(REFRESH_KEY); return null; }
      const data = await res.json() as { data: { token: string; refresh_token: string } };
      const { token: newToken, refresh_token: newRefresh } = data.data;
      localStorage.setItem(TOKEN_KEY, newToken); // NOSONAR S5808
      localStorage.setItem(REFRESH_KEY, newRefresh); // NOSONAR S5808
      _token = newToken;
      tokenListeners.forEach(cb => cb(newToken));
      return newToken;
    } catch { return null; }
    finally { _refreshing = null; }
  })();
  return _refreshing;
}
const RETRY_BASE_MS = 1000;

function isNetworkError(err: unknown): err is TypeError {
  return err instanceof TypeError && (
    err.message === 'Failed to fetch' ||
    err.message === 'Load failed' ||
    err.message.includes('NetworkError')
  );
}

function shouldRetry(method: string, attempt: number, err: unknown, status?: number): boolean {
  if (attempt >= MAX_RETRIES) return false;
  // Only retry idempotent methods
  const idempotent = !method || ['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase());
  if (!idempotent) return false;
  // Retry on network failures or server errors (5xx), not on 4xx
  if (isNetworkError(err)) return true;
  if (status && status >= 500) return true;
  return false;
}

function retryDelay(attempt: number): Promise<void> {
  const jitter = 0.8 + (crypto.getRandomValues(new Uint32Array(1))[0] / 0xFFFFFFFF) * 0.4;
  const ms = RETRY_BASE_MS * Math.pow(2, attempt) * jitter;
  return new Promise(r => setTimeout(r, ms));
}

type AttemptResult<T> =
  | { ok: true; data: T }
  | { ok: false; err: unknown; status?: number };

/** A GET that hangs gives up after this long, so a stuck request ends in an error state, not a blank page. */
export const GET_TIMEOUT_MS = 10_000;
/** No new retry of a read starts after this long: slow 5xx answers used to add up to a minute of skeleton. */
export const GET_RETRY_BUDGET_MS = 12_000;

/** Aborts after `ms`, or when `signal` does. (AbortSignal.timeout/any are missing on older phones.) */
export function timeoutSignal(ms: number, signal?: AbortSignal): AbortSignal {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(new TimeoutError()), ms);
  if (signal?.aborted) ctrl.abort(signal.reason);
  signal?.addEventListener('abort', () => { clearTimeout(timer); ctrl.abort(signal.reason); }, { once: true });
  return ctrl.signal;
}

export class TimeoutError extends Error {
  constructor() { super('The request took too long'); this.name = 'TimeoutError'; }
}

async function singleAttempt<T>(url: string, init: RequestInit, timeoutMs?: number): Promise<AttemptResult<T>> {
  const ctrl = timeoutMs ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  try {
    const res = await fetch(url, ctrl ? { ...init, signal: ctrl.signal } : init);
    if (!res.ok) {
      let message = `HTTP ${res.status}`;
      let code: string | undefined;
      try { const j = await res.json(); message = j.error?.message || j.error || message; code = j.error?.code; } catch { /* intentional */ }
      const retryAfter = Number.parseInt(res.headers?.get('Retry-After') ?? '', 10);
      const retryAfterSec = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : undefined;
      return { ok: false, err: new ApiError(message, code, res.status, retryAfterSec), status: res.status };
    }
    return { ok: true, data: await res.json() };
  } catch (err) {
    if (ctrl?.signal.aborted) return { ok: false, err: new TimeoutError() };
    return { ok: false, err };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// Requests whose 401 means "wrong credentials", not "session over".
const NOT_A_SESSION_401 = /^\/auth\/(login|register|refresh|google|reset-password|forgot-password|verify-email)/;

// Performs a single attempt, transparently refreshing the token on a first 401. A signed-in
// request that still gets 401 after that means the session is over: listeners sign out.
async function fetchWithRefresh<T>(path: string, headers: Record<string, string>, options?: RequestInit, timeoutMs?: number): Promise<AttemptResult<T>> {
  const url = `${BASE_URL}${path}`;
  const result = await singleAttempt<T>(url, { headers, ...options }, timeoutMs);
  if (result.ok || result.status !== 401 || !headers['Authorization'] || NOT_A_SESSION_401.test(path)) return result;
  const newToken = await attemptTokenRefresh();
  if (!newToken) { expiredListeners.forEach(cb => cb()); return result; }
  headers['Authorization'] = `Bearer ${newToken}`;
  const retried = await singleAttempt<T>(url, { headers, ...options }, timeoutMs);
  if (!retried.ok && retried.status === 401) expiredListeners.forEach(cb => cb());
  return retried;
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const token = NOT_A_SESSION_401.test(path) ? (_token ?? localStorage.getItem(TOKEN_KEY)) : await freshToken(_token ?? localStorage.getItem(TOKEN_KEY));
  // Extra headers (e.g. a plan guest token) are merged in, not swapped for the auth ones.
  const { headers: extraHeaders, ...options } = init ?? {};
  const headers: Record<string, string> = { 'Content-Type': 'application/json', ...deviceHeader(), ...(extraHeaders as Record<string, string> | undefined) };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const method = options?.method ?? 'GET';
  // Only reads get a timeout: a write (or an AI plan) may rightly take longer.
  const timeoutMs = method.toUpperCase() === 'GET' ? GET_TIMEOUT_MS : undefined;
  const startedAt = Date.now();
  let lastErr: unknown;

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    if (attempt > 0) await retryDelay(attempt - 1);

    const result = await fetchWithRefresh<T>(path, headers, options, timeoutMs);
    if (result.ok) return result.data;

    lastErr = result.err;
    // A timed-out read is not retried here: the page shows its error state with "נסה שוב".
    if (result.err instanceof TimeoutError) throw result.err;
    if (!shouldRetry(method, attempt, result.err, result.status)) throw result.err;
    if (Date.now() - startedAt > GET_RETRY_BUDGET_MS) break;
    if (isNetworkError(result.err) && attempt === 0) {
      toast.error('בעיית חיבור לאינטרנט, מנסה שנית...', { id: 'network-retry', duration: 8000 });
    }
  }

  toast.dismiss('network-retry');
  const msg = isNetworkError(lastErr)
    ? 'אין חיבור לאינטרנט. בדוק את החיבור ונסה שוב.'
    : 'שגיאת שרת. נסו שוב מאוחר יותר.';
  toast.error(msg, { duration: 6000 });
  throw lastErr;
}

// For multipart/form-data uploads — no Content-Type header so browser sets boundary automatically
async function apiFetchForm<T>(path: string, formData: FormData): Promise<T> {
  const token = await freshToken(_token ?? localStorage.getItem(TOKEN_KEY));
  const headers: Record<string, string> = deviceHeader();
  if (token) headers['Authorization'] = `Bearer ${token}`;
  let res: Response;
  try {
    res = await fetch(`${BASE_URL}${path}`, { method: 'POST', headers, body: formData });
  } catch (err) {
    if (isNetworkError(err)) {
      toast.error('אין חיבור לאינטרנט. לא ניתן להעלות את הקובץ.', { duration: 6000 });
    }
    throw err;
  }
  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    let code: string | undefined;
    try { const j = await res.json(); message = j.error?.message || j.error || message; code = j.error?.code; } catch { /* intentional */ }
    throw new ApiError(message, code, res.status);
  }
  return res.json();
}

// ── Types ──────────────────────────────────────────────────────────────────

export interface Region {
  id: number; name: string; name_en: string; slug: string;
  center_lat: number; center_lng: number; zoom: number;
  radius_meters: number; color: string;
  polygon_coords: [number, number][] | null;
}

export interface POI {
  id: string; name: string; description: string; category: string;
  region: string; region_id?: number; latitude: number; longitude: number;
  images: string[]; main_image: string; thumbnail: string;
  /** Shown difficulty: '' unless a person set it (import defaults are hidden, migration 0033). */
  difficulty: string;
  /** Shown visit length: undefined unless a person set it. */
  duration_minutes?: number;
  /** Stored values incl. import guesses — for edit forms and schedule estimates, never as a fact. */
  raw_difficulty?: string; raw_duration_minutes?: number; has_water?: boolean; has_shade?: boolean;
  accessible?: boolean; is_featured?: boolean;
  /** Ranking score only (seeded / admin-set); 0 = none. Don't show it — show the two ratings below. */
  average_rating: number;
  /** Google's rating (admin Google refresh). Always shown with "Google" attribution. */
  google_rating?: number | null; google_rating_count?: number | null; google_maps_uri?: string;
  /** Router users' own rating. */
  user_rating?: number | null; user_rating_count?: number;
  /** Detail only: from Google. google_opening_hours = Hebrew weekday lines. */
  google_website?: string; google_phone?: string; google_opening_hours?: string[];
  /** Optional photographer credit shown as a watermark on the main image */
  photo_credit?: string;
  /** Username of the community member who originally contributed this place */
  uploaded_by?: string;
  /** Distance from user in meters — present only when user_lat/user_lng passed to list() */
  distance_meters?: number;
  /** DB user id of the original community POI submitter (null for official POIs) */
  owner_user_id?: number | null;
  /** The community_pois.id this location was created from (null for official POIs) */
  community_poi_id?: number | null;
  /** 'wikipedia' → the description is CC BY-SA text and must be shown with attribution */
  description_source?: 'wikipedia' | 'facts';
  /** Article the description was taken from (when description_source is 'wikipedia') */
  description_source_url?: string;
}

// ── AI trip assistant ─────────────────────────────────────────────────────────
// Mirrors backend/src/lib/assistant/types.ts. Places come back in the slim
// location shape — convert with mapRawToPoi (utils/poiMapper).

// ── Admin Google refresh (backend: api/admin/locations/enrich) ──
export type GoogleSyncPart = 'rating' | 'details' | 'photos';
export type GoogleSyncScope = 'all' | 'never_synced' | 'stale' | 'missing_photos';
export interface GoogleSyncStatus {
  configured: boolean;
  stats: {
    total: number; with_place_id: number; with_google_rating: number; never_synced: number;
    stale_30d: number; missing_photos: number; with_user_ratings: number; shared_place_id: number;
    last_synced_at: string | null;
  };
}
export interface GoogleSyncRequest {
  parts: GoogleSyncPart[]; scope?: GoogleSyncScope; staleDays?: number;
  afterId?: number; batchSize?: number; locationId?: number;
}
export interface GoogleSyncResult {
  id: number; name: string; status: 'updated' | 'not_found' | 'error';
  rating?: number | null; ratingCount?: number | null; photosAdded?: number;
  placeIdChanged?: boolean; placeIdCleared?: boolean; error?: string;
  /** Google's place is already on this other location, so it was not used here. */
  sharedWith?: { id: number; name: string };
}
export interface GoogleSyncBatch {
  results: GoogleSyncResult[];
  summary: { total: number; updated: number; not_found: number; errors: number; photos_added: number; place_ids_changed: number; place_ids_cleared: number };
  nextAfterId: number | null;
}

export interface AssistantPlaceRef { id: number; name: string }

export interface AssistantChatRequest {
  messages: { role: 'user' | 'assistant'; content: string; places?: AssistantPlaceRef[] }[];
  route: AssistantPlaceRef[];
  userLocation?: { lat: number; lng: number } | null;
}

export type AssistantAction =
  | { type: 'add'; place: Record<string, unknown> }
  | { type: 'remove'; id: number; name: string };

export interface AssistantChatResponse {
  reply: string;
  places: Record<string, unknown>[];
  actions: AssistantAction[];
  meta: { model: string; toolCalls: number; modelCalls: number; inputTokens: number; outputTokens: number };
}

export interface NearbyPOI extends POI {
  distance_meters: number;
}

export interface TripStop {
  poi_name: string; arrival_time: string; duration_minutes: number;
  smart_insight?: string;
  /** Missing: not one of the site's places; its own latitude / longitude are saved with the trip. */
  location_id?: number; order_index?: number;
  /** The user fixed this stop's place, time and length. */
  is_pinned?: boolean;
  /** Why the agents put this stop here, at this time. */
  reason?: string | null;
  /** From the joined `locations` row, or saved with the stop when it isn't one of the site's places. */
  latitude?: number | null; longitude?: number | null; main_image?: string | null; category?: string | null;
}

/** Weather and safety for the trip day, from the trip agents (routes.conditions). */
export interface RouteConditions {
  /** "YYYY-MM-DD" the forecast was checked for. */
  date: string;
  forecast_available: boolean;
  note: string | null;
  /** Places left out or flagged because of the weather, and places that did not fit the day. */
  warnings: string[];
  safety: string;
}

export interface AccountUiState { tour_done_at?: string; install_dismissed_at?: string }

/** One end of a saved day. Only the owner gets the place (often their home); others get the time. */
export interface DayFramePoint { time: string; label?: string; lat?: number; lng?: number; drive_minutes?: number; distance_km?: number }
export interface DayFrame { departure: DayFramePoint | null; arrival: DayFramePoint | null }

export type ReviewStatus = 'pending' | 'approved' | 'rejected';

/** What the creator says about the route; missing or null = not said, and then not shown. */
export interface RoutePractical {
  best_seasons?: string[] | null;
  entry_cost?: 'free' | 'paid' | null;
  needs_booking?: boolean | null;
  is_circular?: boolean | null;
}

export interface Trip extends RoutePractical {
  id: string; name: string; description?: string; region?: string;
  /** How the agents built the day (null for hand-built routes). */
  why?: string | null;
  conditions?: RouteConditions | null;
  day_frame?: DayFrame | null;
  /** ISO timestamp of when the route was saved. */
  created_at?: string;
  total_duration_hours: number; total_distance_km?: number;
  difficulty?: string; group_type?: string; style?: string;
  /** In My Trips: the user joined this trip through an invite link rather than own it. */
  is_shared?: boolean;
  /** Published to the community feed. */
  is_public?: boolean;
  /** 'ai' only when the server knows the AI planner made it; null when nobody recorded it. */
  planned_by?: 'ai' | 'manual' | null;
  views_count?: number; likes_count?: number; saves_count?: number;
  review_status?: ReviewStatus | null;
  /** The owner's user id. */
  user_id?: number | null;
  /** Link sharing is on; the link also needs share_key. */
  link_shared?: boolean;
  /** Key for the share link (/TripDetail?id=…&s=…); only the trip's people receive it. */
  share_key?: string | null;
  stops: TripStop[];
}

// ── Plan together (invite link, members, suggested stops) ───────────────────
export interface CollabMember { id: number; name: string; avatar_url: string | null; is_owner: boolean }
export interface CollabSuggestion {
  id: number; location_id: number; name: string; main_image: string | null; category: string | null;
  note: string | null; suggested_by: number; suggested_by_name: string; votes: number; my_vote: boolean;
}
export interface CollabState { is_owner: boolean; has_invite: boolean; members: CollabMember[]; suggestions: CollabSuggestion[] }
export interface InvitePreview { route_id: number; name: string; region: string | null; stops: number; owner_name: string }

// ── Group plans (/api/plans, migration 0017) ───────────────────────────────
export type PlanKind = 'trip' | 'birthday' | 'team' | 'camping' | 'other';
export type PlanStage = 'collecting' | 'deciding' | 'closed';
export type PlanRole = 'owner' | 'co' | 'member';
export type Rsvp = 'yes' | 'maybe' | 'no';
export type PlanGroupType = 'solo' | 'couple' | 'family' | 'friends';
export interface PlanSummary {
  id: number; title: string; kind: PlanKind; stage: PlanStage; chosen_date: string | null;
  my_role: PlanRole; members: number; places: number; updated_at: string;
}
export interface PlanMember { id: number; name: string; avatar_url: string | null; role: PlanRole; is_guest: boolean; rsvp: Rsvp | null; plus_count: number }
export interface PlanPlace {
  id: number; location_id: number | null; name: string; main_image: string | null; category: string | null;
  region: string | null; latitude: number | null; longitude: number | null; note: string | null;
  status: 'open' | 'chosen' | 'dropped'; added_by: number | null; likes: number; liked_by: number[]; liked: boolean;
}
export interface PlanDate { id: number; day: string; yes: number[]; maybe: number[]; my_answer: 'yes' | 'maybe' | null }
export interface PlanItem { id: number; title: string; assignee_id: number | null; done: boolean; created_by: number | null }
export interface PlanState {
  plan: {
    id: number; owner_id: number; title: string; kind: PlanKind; description: string | null; stage: PlanStage;
    chosen_date: string | null; region_id: number | null; region: string | null; group_type: PlanGroupType | null; route_id: number | null;
  };
  me: { member_id: number; role: PlanRole; is_guest: boolean };
  /** Organizers only: the current invite link token, or null when the link is off. */
  invite_token: string | null;
  members: PlanMember[]; places: PlanPlace[]; dates: PlanDate[]; items: PlanItem[];
  /** People coming: members who said yes plus who they bring. */
  going: number;
  /** The route built from the plan, short (guests see it here; they can't open /TripDetail). */
  route: PlanRoute | null;
}
export interface PlanRoute {
  id: number; name: string; total_distance_km: number | null; total_duration_hours: number | null;
  stops: { name: string; arrival_time: string | null; main_image: string | null }[];
}
export interface PlanBuildResult { route_id: number; stops: number; warnings: string[]; ideas: string[]; filled_from_likes: boolean }
export interface PlanInvitePreview { plan_id: number; title: string; kind: PlanKind; owner_name: string; members: number; places: number; chosen_date: string | null }
export interface PlanFields {
  title?: string; kind?: PlanKind; description?: string | null; stage?: PlanStage;
  chosen_date?: string | null; region_id?: number | null; group_type?: PlanGroupType | null;
}

/** A guest's token for one plan lives on their device; it is their only proof of joining. */
const planGuestKey = (planId: number | string) => `router:plan-guest:${planId}`;
export function getPlanGuestToken(planId: number | string): string | null {
  try { return localStorage.getItem(planGuestKey(planId)); } catch { return null; }
}
function setPlanGuestToken(planId: number | string, token: string | null) {
  try {
    if (token) localStorage.setItem(planGuestKey(planId), token); // NOSONAR S5808
    else localStorage.removeItem(planGuestKey(planId));
  } catch { /* private mode */ }
}

// ── AI route planner (POST /api/ai/generate-route) ─────────────────────────
export type AiGroupType = 'solo' | 'couple' | 'family' | 'friends';

export interface AiRouteRequest {
  region: string;
  groupType: AiGroupType;
  styles: string[];
  startTime: string;
  endTime: string;
  maxStops?: number;
  userLocation?: { lat: number; lng: number } | null;
  /** Trip day "YYYY-MM-DD"; the weather is checked for it (today when missing). */
  date?: string | null;
  /** "Tweak the plan": the same answers again with one change (counts as a plan). */
  tweak?: PlanTweak;
  /** The previous day's middle, for the "less_driving" tweak. */
  near?: { lat: number; lng: number } | null;
  // The user's hard rules (backend lib/trip-agents/day-constraints.ts): checked in code after planning.
  /** What `userLocation` is called. */
  startLabel?: string | null;
  /** Where the day ends: back at `userLocation`, another place, or (null) at the last stop. */
  endPoint?: 'start' | { lat: number; lng: number; label: string } | null;
  /** Stops in the day, pinned ones included. */
  stopsRange?: { min: number; max: number };
  pinned?: { key: string; locationId: number | null; name: string; lat: number; lng: number; start: string; minutes: number }[];
}

/** POST /api/ai/day-check: the planner form's forecast and pinned-stop problems, before planning. */
export interface DayCheck {
  date: string;
  notice: string | null;
  weather: {
    available: boolean;
    reason?: 'too_far' | 'failed';
    tempMinC: number | null; tempMaxC: number | null;
    rainMm: number | null; rainProb: number | null; gustsKmh: number | null;
    storm: boolean;
    /** Hebrew, one short line. */
    advice: string;
  };
  /** Pinned stops the forecast makes risky. They stay: the user decides. */
  pin_risks: { key: string; name: string; codes: string[]; message: string }[];
  /** Pinned stops that can't be kept together. */
  conflicts: { code: string; keys: string[]; message: string }[];
}

export interface AiRouteStop {
  /** null: a pinned stop that isn't one of the site's places. */
  location_id: number | null;
  poi_name: string;
  category: string;
  latitude: number;
  longitude: number;
  main_image: string | null;
  order_index: number;
  arrival_time: string;
  departure_time: string;
  duration_minutes: number;
  drive_minutes_from_prev: number;
  distance_from_prev_km: number;
  smart_insight: string;
  /** Why this stop is here, at this time (trip agents only). */
  reason?: string;
  /** The user's pinned stop: fixed place, time and length. */
  pinned_key?: string;
}

export interface AiRoute {
  name: string;
  description: string;
  region: string;
  region_id: number;
  group_type: string;
  style: string;
  /** "fallback" means the AI was unavailable and a deterministic plan was used. */
  source: 'ai' | 'ai_partial' | 'fallback';
  start_time: string;
  end_time: string;
  total_duration_hours: number;
  total_distance_km: number;
  total_drive_minutes: number;
  /** How the day was built (trip agents only). */
  why?: string;
  sunset?: string;
  conditions?: RouteConditions;
  /** "YYYY-MM-DD" (Israel) the route was planned for. */
  trip_date?: string;
  /** Set when the server moved the start (already passed) or the day (too late today). */
  notice?: string | null;
  stops: AiRouteStop[];
  /** The trip agents' full day plan, for the result page (agents only; missing on the backup). */
  plan?: AgentPlan;
  /** The backup planner's check (with the agents it is in `plan`). */
  check?: PlanCheck;
  /** The server's record of this AI plan. Sent back when saving, it marks the route as AI-planned. */
  ai_run_id?: string;
  /** Set when this day is an update of the previous one. */
  revision?: Revision;
}

export interface Review {
  id: string; poi_name?: string; reviewer_name: string; user_id?: number | null; location_id?: number | null;
  rating: number; content: string; created_date: string;
}

export interface CommunityReport {
  id: string; poi_name?: string; location_id?: number; user_id?: number | null; report_type: string;
  severity: string; content: string; reporter_name: string;
  upvotes: number; created_date: string;
  /** 'router' = an official account. */
  reporter_badge?: string | null; reporter_username?: string | null;
  /** Another traveller confirmed it. */
  verified?: boolean;
}

export interface UserProfile {
  id: string; email?: string; full_name?: string; username: string;
  /** 'router' = an official account. */
  badge_type?: string | null;
  is_admin?: boolean; bio?: string; avatar_url?: string; cover_image?: string;
  favorite_regions?: string[]; instagram?: string; website?: string;
  reports_count?: number; reviews_count?: number; trips_count?: number; places_count?: number;
  // What they gave the community:
  published_count?: number; likes_received?: number; verified_reports?: number;
  followers_count?: number; following_count?: number;
  badges?: ContributionBadge[];
}

export type ContributionBadge = 'route_maker' | 'field_eye' | 'trusted_reports' | 'community_loved';

export interface Contributor {
  id: number; name: string; username: string | null; badge_type: string | null;
  published_count: number; reports_count: number; verified_reports: number; likes_received: number;
}

export interface FollowPerson { id: number; name: string; username: string | null; avatar_url: string | null; badge_type: string | null }

export type NotificationType = 'new_route' | 'new_report' | 'new_follower' | 'report_confirmed' | 'credits' | 'ai_budget' | 'route_review' | 'plan_ready' | 'plan_failed';
export interface AppNotification {
  id: number; type: NotificationType; body: string | null;
  route_id: number | null; route_name: string | null;
  report_id: number | null; report_place: string | null; report_location_id: number | null;
  actor_id: number | null; actor_name: string | null; actor_username: string | null; actor_avatar: string | null; actor_badge: string | null;
  /** The AI plan it is about. */
  plan_job_id?: string | null;
  created_at: string; read: boolean;
}

// ── AI quota and credits ─────────────────────────────────────────────────────
export interface PlanAllowance {
  /** Only verified accounts get free plans and credits. */
  verified: boolean;
  free_limit: number; free_used: number; free_left: number;
  credits: number;
  resets_at: string;
}
export interface CreditEntry {
  id: number; amount: number;
  reason: 'route_approved' | 'report_verified' | 'photos_approved' | 'ai_plan' | 'ai_plan_refund' | 'admin';
  ref: string | null; note: string | null; created_at: string;
}
export interface MyCredits extends PlanAllowance {
  /** Admins aren't charged. */
  unlimited: boolean;
  /** The day's AI budget is used up: no AI plans until midnight. */
  paused: boolean;
  monthly_contribution_credits: number;
  entries?: CreditEntry[];
}
export interface AiSettings { free_monthly_plans: number; daily_cap_usd: number; warn_percent: number; monthly_contribution_credits: number }
export interface AiUsage {
  settings: AiSettings;
  today: { spent_usd: number; reserved_usd: number; warned: boolean; stopped: boolean };
  days: { day: string; spent_usd: number; plans: number; failed: number }[];
  months: { month: string; spent_usd: number; plans: number }[];
  avg_plan_usd: number | null;
  kinds: { kind: string; runs: number; cost_usd: number; avg_usd: number }[];
  heavy_users: { id: number; name: string; email: string; plans: number; runs: number; cost_usd: number; balance: number }[];
  recent: { id: string; user_id: number | null; name: string | null; kind: string; status: string; paid_with: string; model: string | null; input_tokens: number; output_tokens: number; cost_usd: number; created_at: string }[];
  /** What people asked the planner for in words, and what came of it. */
  planner: { conversation_id: string; name: string | null; kind: string; data: Record<string, unknown>; created_at: string }[];
  duplicates: { reason: 'email' | 'device'; users: { id: number; name: string; email: string }[] }[];
}
export interface RouteToReview { id: number; name: string; user_id: number; creator_name: string; description: string | null; stops: string[]; review_status: ReviewStatus | null; created_at: string }
export interface PhotoToReview { id: number; media_url: string; caption: string | null; filled_gap: boolean; created_at: string; location_id: number; location_name: string; uploader_name: string }

/** What anyone sees at /u/<username> (backend lib/users/public-profile.ts). */
export interface PublicUserPage {
  /** `username` is null when it is an email address; `name` is always there to show. */
  profile: Omit<UserProfile, 'username' | 'email'> & { username: string | null; name: string };
  is_following: boolean;
  trips: PublicTrip[];
  community_pois: Pick<CommunityPoiSubmission, 'id' | 'name' | 'category' | 'region' | 'photos' | 'status' | 'created_at'>[];
  reports: { id: number; location_id: number | null; poi_name: string | null; report_type: string; severity: string; content: string; upvotes: number; verified?: boolean; created_at: string }[];
}

export interface AppStats {
  total_locations: number; total_regions: number;
}

/** A place that may already exist, for the add-a-place form (see backend place-link/duplicates). */
export interface ExistingPlace {
  /** locations.id, or community_pois.id when kind is 'pending'. */
  id: number;
  kind: 'place' | 'pending';
  name: string;
  distanceM: number;
  /** certain: same Google place; likely: same spot or similar name; nearby: just close by. */
  level: 'certain' | 'likely' | 'nearby';
}

/** One place for the admin bulk import (POST /admin/locations/bulk). */
export interface NewPlaceInput {
  name: string;
  latitude: number;
  longitude: number;
  category: string;
  difficulty: string | null;
  description?: string | null;
  googlePlaceId?: string | null;
  /** False when the point is only the map's centre from the link. */
  coordsVerified: boolean;
}

export interface BulkCreateResult {
  created: Array<{ index: number; id: number; name: string }>;
  skipped: Array<{ index: number; name: string; existingId: number; existingName: string }>;
}

/** A Google Maps link (or a place name) read by the server. */
export interface ResolvedPlace {
  name: string | null;
  latitude: number;
  longitude: number;
  /** False when the link had only the map's centre: the pin needs checking. */
  exact: boolean;
  address: string | null;
  googlePlaceId: string | null;
  existing: ExistingPlace[];
}

export interface CommunityPoiSubmission {
  id: number; user_id: number | null; name: string; category: string;
  description: string | null; latitude: number; longitude: number;
  photos: string[]; status: 'pending' | 'approved' | 'rejected';
  admin_note: string | null; reviewed_at: string | null; created_at: string;
  region?: string | null; region_id?: number | null;
  // Optional detail fields
  difficulty?: string | null;
  duration_minutes?: number | null;
  has_water?: boolean | null;
  has_shade?: boolean | null;
  accessible?: boolean | null;
  photo_credit?: string | null;
  submitter_username?: string;
}

/** A photo users added to a place */
export interface LocationMedia {
  id: number;
  location_id: number;
  user_id: number;
  media_type: 'image';
  media_url: string;
  thumbnail_url: string | null;
  caption: string | null;
  is_approved: boolean;
  approved_by?: number;
  approved_at?: string;
  created_at: string;
  username?: string;
}

export interface UploadMediaResponse {
  media: LocationMedia;
}

export interface RatingSummary {
  average: number;
  count: number;
  userRating: number | null;
}

export interface PublicTripLocation {
  id: number; location_id: number; name: string; category: string;
  latitude: number; longitude: number; main_image: string | null;
  order_index: number; region_name?: string; difficulty?: string;
  arrival_time?: string; duration_minutes?: number; smart_insight?: string;
  /** Only ever true: false in the data means "not known". */
  has_water?: boolean; has_shade?: boolean; accessible?: boolean;
  // Route page only:
  description?: string; opening_hours?: string[];
  /** Estimates, from the stop before. */
  drive_minutes?: number; drive_km?: number;
}

export interface StopReport {
  id: number; location_id: number; location_name: string; report_type: string; severity: string; content: string; created_at: string;
}

export interface RouteComment {
  id: number; route_id: number; user_id: number;
  username: string | null; author_name?: string; avatar_url: string | null; author_badge?: string | null;
  content: string; created_at: string;
}

export interface CommunityMedia {
  id: number; route_id: number; user_id: number;
  username: string | null; author_name?: string; avatar_url: string | null; author_badge?: string | null;
  media_type: 'image'; url: string;
  caption: string | null; created_at: string;
}

export interface RouteImage {
  id: number; route_id: number; image_url: string; caption?: string; created_at: string;
}

export interface PublicTrip extends RoutePractical {
  id: number; user_id: number; title: string; description: string | null;
  route_geojson: object | null; is_public: boolean; created_at: string;
  /** The name to show; the username only until the server sends one. */
  creator_name?: string; creator_username: string | null; creator_avatar: string | null;
  creator_badge?: string | null; location_count: number; locations: PublicTripLocation[];
  region?: string; difficulty?: string; style?: string; total_duration_hours?: number; total_distance_km?: number; group_type?: string;
  // user content
  user_description?: string; image_url?: string;
  points_of_interest?: string; recommended_stops?: string;
  route_images?: RouteImage[];
  // social
  likes_count?: number; comments_count?: number;
  average_rating?: number; ratings_count?: number;
  views_count?: number; saves_count?: number; user_saved?: boolean;
  region_slug?: string;
  planned_by?: 'ai' | 'manual';
  /** Over the stops known to be accessible; missing when none is. */
  accessible?: 'all' | 'some';
  /** The newest field report on one of the stops, up to two weeks old. */
  latest_report?: StopReport;
  /** Only the owner and admins get it. */
  review_status?: ReviewStatus;
  /** From the viewer to the first stop, when they shared a location. */
  distance_from_me_km?: number;
}

export type RouteSort = 'relevance' | 'new' | 'top' | 'rating' | 'duration' | 'near';
export interface RouteSearchParams {
  q?: string; region?: string; difficulty?: string; style?: string; group_type?: string;
  duration?: 'short' | 'half' | 'full'; max_km?: number;
  lat?: number; lng?: number; within_km?: number;
  sort?: RouteSort; limit?: number; offset?: number;
}

/** One page of the community search. */
export interface PaginatedTrips {
  items: PublicTrip[];
  has_more: boolean;
  total: number;
  /** Nothing in the region that was asked for: these are from elsewhere. */
  relaxed: boolean;
  /** "אולי התכוונת ל…" */
  suggestion: string | null;
}
export interface RouteSuggestion { type: 'route' | 'place' | 'topic' | 'creator'; text: string; route_id?: number }
export interface RouteWeather {
  place: string;
  days: { date: string; temp_min: number | null; temp_max: number | null; weather_code: number | null; rain_mm: number | null; rain_chance: number | null; gusts_kmh: number | null; sunrise: string | null; sunset: string | null }[];
}

export interface FavoriteLocation {
  id: number; user_id: number; location_id: number; created_at: string;
  name?: string; category?: string; region_name?: string;
  latitude?: number; longitude?: number;
  main_image?: string; difficulty?: string; average_rating?: number;
  // raw DB numerics arrive as strings — read them with utils/ratings ratingFromRow
  google_rating?: string | number | null; google_rating_count?: number | null;
  user_rating_avg?: string | number | null; user_rating_count?: number;
}

export interface ShareTripResult {
  shared: boolean; share_key: string;
}

// ── Mapper helpers ─────────────────────────────────────────────────────────

function numOrNull(v: unknown): number | null {
  if (v == null || v === '') return null;
  const n = typeof v === 'number' ? v : Number.parseFloat(String(v));
  return Number.isFinite(n) ? n : null;
}

/**
 * Difficulty / visit length as shown: only what a person set (the API's *_verified flags).
 * Rows without the flags (older shapes) keep their values.
 */
export function shownDetails(r: Record<string, unknown>): Pick<POI, 'difficulty' | 'duration_minutes' | 'raw_difficulty' | 'raw_duration_minutes'> {
  const rawDifficulty = (r.difficulty as string) || '';
  const rawDuration = typeof r.duration_minutes === 'number' ? r.duration_minutes : undefined;
  return {
    difficulty: r.difficulty_verified === false ? '' : rawDifficulty,
    duration_minutes: r.duration_verified === false ? undefined : rawDuration,
    raw_difficulty: rawDifficulty || undefined,
    raw_duration_minutes: rawDuration,
  };
}

function mapLocation(r: any): POI {
  const mainImage: string = r.main_image || '';
  let images: string[];
  if (Array.isArray(r.images)) { images = r.images; }
  else if (typeof r.images === 'string') { images = JSON.parse(r.images) as string[]; }
  else { images = []; }
  return {
    id: String(r.id), name: r.name, description: r.description || '',
    category: r.category, region: r.region_name || r.region || '',
    region_id: r.region_id, latitude: Number.parseFloat(r.latitude),
    longitude: Number.parseFloat(r.longitude),
    images,
    main_image: mainImage, thumbnail: mainImage,
    ...shownDetails(r),
    // Seasonal water (dry most of the year) doesn't get the "מים" tag anywhere in the app.
    has_water: !!r.has_water && !r.water_seasonal,
    has_shade: r.has_shade, accessible: r.accessible,
    is_featured: r.is_featured ?? false,
    average_rating: Number.parseFloat(r.average_rating) || 0,
    google_rating: numOrNull(r.google_rating), google_rating_count: numOrNull(r.google_rating_count),
    google_maps_uri: r.google_maps_uri || undefined,
    // the API sends user_rating; raw DB rows (favorites) send user_rating_avg
    user_rating: numOrNull(r.user_rating ?? r.user_rating_avg), user_rating_count: numOrNull(r.user_rating_count) ?? 0,
    google_website: r.google_website || undefined, google_phone: r.google_phone || undefined,
    google_opening_hours: Array.isArray(r.google_opening_hours) ? r.google_opening_hours : undefined,
    photo_credit: r.photo_credit || r.credit || undefined,
    uploaded_by: r.uploaded_by || undefined,
    distance_meters: r.distance_meters !== undefined && r.distance_meters !== null
      ? Number.parseFloat(r.distance_meters) : undefined,
    owner_user_id: r.owner_user_id ?? null,
    community_poi_id: r.community_poi_id ?? null,
    description_source: r.description_source || undefined,
    description_source_url: r.description_source_url || undefined,
  };
}

function mapNearbyLocation(r: any): NearbyPOI {
  return { ...mapLocation(r), distance_meters: Number.parseFloat(r.distance_meters) || 0 };
}

function mapTrip(r: any): Trip {
  return {
    id: String(r.id), name: r.name, description: r.description, why: r.why ?? null, conditions: r.conditions ?? null, day_frame: r.day_frame ?? null, created_at: r.created_at,
    region: r.region || r.region_name,
    total_duration_hours: Number.parseFloat(r.total_duration_hours) || 0,
    total_distance_km: r.total_distance_km, difficulty: r.difficulty,
    group_type: r.group_type, style: r.style, is_shared: r.is_shared === true, is_public: r.is_public === true,
    planned_by: r.planned_by ?? null, views_count: r.views_count ?? 0, likes_count: r.likes_count ?? 0, saves_count: r.saves_count ?? 0, review_status: r.review_status ?? null,
    best_seasons: r.best_seasons ?? null, entry_cost: r.entry_cost ?? null, needs_booking: r.needs_booking ?? null, is_circular: r.is_circular ?? null,
    user_id: r.user_id ?? null, link_shared: r.link_shared === true, share_key: r.share_key ?? null,
    stops: (r.stops || []).map((s: any) => ({
      poi_name: s.poi_name || s.location_name || '', arrival_time: s.arrival_time || '',
      duration_minutes: s.duration_minutes || 60, smart_insight: s.smart_insight, reason: s.reason ?? null,
      location_id: s.location_id, order_index: s.order_index,
      latitude: s.latitude ?? null, longitude: s.longitude ?? null,
      main_image: s.main_image ?? null, category: s.category ?? null, ...(s.is_pinned ? { is_pinned: true } : {}),
    })),
  };
}

function mapReview(r: any): Review {
  return { id: String(r.id), poi_name: r.poi_name, reviewer_name: r.reviewer_name, user_id: r.user_id ?? null, location_id: r.location_id ?? null, rating: r.rating, content: r.content, created_date: r.created_at };
}

function mapReport(r: any): CommunityReport {
  return { reporter_badge: r.reporter_badge ?? null, reporter_username: r.reporter_username ?? null, verified: r.verified === true, id: String(r.id), poi_name: r.poi_name, location_id: r.location_id, user_id: r.user_id ?? null, report_type: r.report_type, severity: r.severity, content: r.content, reporter_name: r.reporter_name, upvotes: r.upvotes || 0, created_date: r.created_at };
}


function mapUser(r: any): UserProfile {
  return {
    id: String(r.id), email: r.email, full_name: r.full_name,
    username: r.username || r.display_name || 'user',
    badge_type: r.badge_type ?? null,
    is_admin: r.is_admin ?? false,
    bio: r.bio, avatar_url: r.avatar_url, cover_image: r.cover_image,
    favorite_regions: r.favorite_regions, instagram: r.instagram, website: r.website,
    reports_count: r.reports_count || 0,
    reviews_count: r.reviews_count || 0,
    trips_count: r.trips_count || 0,
    places_count: r.places_count || 0,
    published_count: r.published_count || 0, likes_received: r.likes_received || 0, verified_reports: r.verified_reports || 0,
    followers_count: r.followers_count || 0, following_count: r.following_count || 0,
    badges: r.badges ?? [],
  };
}

// ── Main API Object ────────────────────────────────────────────────────────

// ── Trip agents ──────────────────────────────────────────────

/** The six trip agents, plus 'fallback' (the quick backup planner when the agents fail). */
export type AgentStep = 'intent' | 'search' | 'conditions' | 'planner' | 'review' | 'summary' | 'fallback';

export interface AgentPlanStop {
  /** Negative: a pinned stop that isn't one of the site's places (no page to open). */
  id: number; name: string; category: string; region: string | null;
  lat: number; lng: number; image: string | null; difficulty: string | null;
  hasWater: boolean; hasShade: boolean; accessible: boolean;
  arrival: string; departure: string; visitMinutes: number;
  driveMinutesFromPrev: number; distanceFromPrevKm: number; waitMinutes: number;
  slot: 'morning' | 'midday' | 'afternoon' | 'sunset';
  tip: string | null; reason?: string; conditions: string[];
  /** The user's pinned stop: fixed place, time and length. */
  pinnedKey?: string;
  /** A place the user asked for by name: it stays in the day, its hour may move. */
  mustKey?: string;
  /** That day's opening hours from the site's data; null when there are none. */
  hours?: string | null;
  /** Travellers' recent reports from this place, newest first. */
  reports?: { type: string; text: string; date: string; danger: boolean }[];
  /** What the user did to this stop by hand; an update by the agent leaves such a stop alone. */
  edits?: StopEdit[];
}

export type StopEdit = 'added' | 'replaced' | 'moved' | 'time' | 'duration';

export interface AgentPlan {
  ai_run_id?: string;
  title: string; overview: string; why: string; conditionsNote: string | null; safetyFooter: string;
  date: string; startTime: string; endTime: string; sunset: string; forecastAvailable: boolean;
  totalDriveMinutes: number; totalDistanceKm: number;
  stops: AgentPlanStop[];
  dropped: { id: number; name: string; reason: string }[];
  rejected: { id: number; name: string; codes: string[] }[];
  /** Places to swap in or add anyway (backend lib/trip-agents/client.ts). */
  alternatives?: AgentAlternative[];
  /** "backup": the agents couldn't run, so the non-AI planner built the day. */
  source?: 'backup';
  /** Where and when the day starts, when the user said where from. */
  departure?: { lat: number; lng: number; label: string; time: string };
  /** The drive after the last stop, when the day ends at a chosen place. */
  arrivalHome?: { lat: number; lng: number; label: string; time: string; driveMinutes: number; distanceKm: number };
  /** Hebrew: what was fixed to keep the user's rules. */
  adjusted?: string;
  /** Fewer stops than asked, and why. */
  shortfall?: { min: number; max: number; actual: number; message: string };
  pinRisks?: { key: string; name: string; codes: string[]; message: string }[];
  /** "estimate": drives are worked out from the distance, not from live roads. */
  travelSource?: string;
  /** Short Hebrew notes about how the day came out. */
  notes?: string[];
  /** What the day doesn't meet or nobody checked (backend lib/trip-agents/plan-check.ts). */
  check?: PlanCheck;
  /** Kept on this side across updates: places the user took out, never to be suggested again. */
  removedByUser?: RemovedPlace[];
}

export interface UnmetRequirement {
  code: string;
  /** safety: weather and danger reports. request: something the user asked for. unchecked: no data to check it. */
  kind: 'safety' | 'request' | 'unchecked';
  what: string; why: string; suggestion: string;
  /** The stops it is about; empty = the whole day. */
  placeIds: number[];
}

export interface PlanCheck {
  /** The review agent finished. false: only fixed checks ran. */
  reviewed: boolean;
  unmet: UnmetRequirement[];
}

export interface RemovedPlace { locationId: number | null; name: string }

/** POST /api/ai/revise-route: only the update, i.e. the day as it is now and what the user changed. */
export interface ReviseRequest {
  request: AiRouteRequest;
  day: {
    title: string; overview: string;
    stops: {
      key: string; locationId: number | null; name: string; lat: number; lng: number; start: string; minutes: number;
      pinned: boolean; edits: StopEdit[]; tip: string | null;
    }[];
    removed: RemovedPlace[];
    /** What to improve, in the user's words; '' = just make the edits work. */
    instruction: string;
    startTime: string;
  };
}

/** What an update changed (worked out by code on the server) and why. */
export interface Revision {
  changes: { type: 'added' | 'removed' | 'time' | 'duration' | 'order'; name: string; detail: string; why: string }[];
  note: string;
  /** false: the agent wasn't available, only the times were worked out again. */
  usedModel: boolean;
}

export interface AgentAlternative {
  id: number; name: string; category: string; region: string | null;
  lat: number; lng: number; image: string | null; difficulty: string | null;
  hasWater: boolean; hasShade: boolean; accessible: boolean; visitMinutes: number;
  /** spare: approved but not picked; dropped: didn't fit the day; rejected: ruled out by the weather. */
  kind: 'spare' | 'dropped' | 'rejected';
  /** Weather codes, or the drop reason for "dropped". */
  codes: string[];
}

/** "Tweak the plan" buttons (backend lib/trip-agents/tweaks.ts). */
export type PlanTweak = 'less_driving' | 'easier' | 'more_water' | 'shorter';

/** One line of an agents progress stream. `detail` (on 'done') says what the agent found. */
export type AgentStepEvent = { type: 'step'; step: AgentStep; phase: 'start' | 'done'; detail?: string };
export type StreamEvent<T> = AgentStepEvent | { type: 'result'; data: T } | { type: 'error'; code: string; message: string };

// ── AI plans in the background (backend lib/plan-jobs) ──────────────────────

export type PlanJobKind = 'form' | 'text';
/** One progress line. `at`: when it happened, by this device's clock (api.planJobs corrects for the server's). */
export interface PlanJobStep { step: AgentStep; phase: 'start' | 'done'; detail?: string; at: number }
export interface PlanJob {
  id: string; kind: PlanJobKind; status: 'running' | 'ready' | 'failed' | 'canceled';
  title: string;
  /** The request in words. */
  asked: string;
  steps: PlanJobStep[];
  /** Why it failed. NEEDS_INPUT: the user has to decide something first. Never charged. */
  error: { code: string; message: string } | null;
  /** The trip it was saved as. */
  route_id: number | null;
  notify_email: boolean;
  created_at: string; finished_at: string | null;
}
/** What the free-text page keeps with its request, to show it again. */
export interface TextPlanView { reply: UnderstandReply; log: { who: 'me' | 'router'; text: string }[] | null }
export interface PlanJobDetail extends PlanJob {
  /** Email works and the account's address is verified. */
  can_email: boolean;
  /** When it started, by this device's clock. */
  startedAt: number;
  /** While it runs: the first day that holds together. */
  draft?: { plan: AgentPlan } | null;
  /** Once it is over: the request, what the page kept with it, and the outcome (by kind and status). */
  request?: unknown; view?: unknown; result?: unknown;
}
export interface PlanJobRequest { kind: PlanJobKind; request: unknown; view: unknown }

/** Server times → this device's clock, so "12 seconds" is right on a phone whose clock is off. */
function toLocalClock<T extends PlanJob>(job: T, serverNow: number): T & { startedAt: number } {
  const shift = Date.now() - serverNow;
  return { ...job, steps: job.steps.map((s) => ({ ...s, at: s.at + shift })), startedAt: Date.parse(job.created_at) + shift };
}

// ── The conversation before and after the plan (backend lib/trip-agents/understanding.ts) ──

/** Kept by the client and sent back as is with the next sentence. Only these fields are read here. */
export interface Understanding {
  id: string;
  said: string[];
  known: { said: string; found: { name: string; locationId: number | null } | null }[];
  rejected: { id: number | null; name: string }[];
  reading: {
    places: { name: string; role: 'must' | 'area' | 'start' | 'end' | 'avoid'; minutes: number | null; time: string | null }[];
    start_time: string | null; return_time: string | null; day_hours: number | null; min_stops: number | null;
    group: 'solo' | 'couple' | 'family' | 'friends' | null; small_kids: boolean; stroller: boolean; dog: boolean;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}
export interface PlannerOption { value: string; label: string; point?: { lat: number; lng: number; label: string }; /** Ask the device where it is. */ locate?: boolean }
export interface PlannerIssue { id: string; message: string; blocking: boolean; options: PlannerOption[] }
export interface UnderstandReply {
  understanding: Understanding;
  recap: string;
  items: { kind: 'area' | 'must' | 'date' | 'start' | 'return' | 'people' | 'stops' | 'wishes'; text: string; assumed?: boolean }[];
  weather: string | null;
  notice: string | null;
  question: { id: string; text: string; options: PlannerOption[] } | null;
  issues: PlannerIssue[];
  ready: boolean;
}
export interface PlanChatRequest {
  understanding: Understanding;
  date: string;
  day: Omit<ReviseRequest['day'], 'stops'> & { endTime: string; stops: (ReviseRequest['day']['stops'][number] & { must: boolean; category?: string })[] };
}

/** GET /api/routes/:id/day-check: what changed at a saved route's stops since it was planned. */
export interface TripDayCheck {
  date: string;
  alerts: { locationId: number | null; name: string; kind: 'report' | 'closed' | 'weather'; message: string }[];
  /** false: the forecast couldn't be read, or the day is too far for one. */
  weatherChecked: boolean;
}

/**
 * POSTs to an NDJSON progress endpoint, calls onEvent per line, and resolves with the final line
 * (result or error). Non-2xx responses (validation, quota, auth) throw ApiError like apiFetch.
 */
async function postNdjson<T, E extends { type: string } = StreamEvent<T>>(path: string, body: unknown, onEvent: (e: E) => void, signal?: AbortSignal): Promise<E> {
  const token = _token ?? localStorage.getItem(TOKEN_KEY);
  const res = await fetch(`${BASE_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/x-ndjson', ...deviceHeader(), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok || !res.body) {
    let message = `HTTP ${res.status}`;
    let code: string | undefined;
    let allowance: PlanAllowance | undefined;
    try { const j = await res.json(); message = j.error?.message || message; code = j.error?.code; allowance = j.error?.allowance; } catch { /* not JSON */ }
    const retryAfter = Number.parseInt(res.headers.get('Retry-After') ?? '', 10);
    const err = new ApiError(message, code, res.status, Number.isFinite(retryAfter) ? retryAfter : undefined);
    err.allowance = allowance;
    throw err;
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let last = { type: 'error', code: 'NO_RESULT', message: 'השרת לא החזיר תוצאה. נסו שוב.' } as unknown as E;
  const handle = (line: string) => {
    if (!line.trim()) return;
    try {
      const ev = JSON.parse(line) as E;
      if (ev.type !== 'step') last = ev;
      onEvent(ev);
    } catch { /* ignore a malformed line */ }
  };
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let nl: number;
    while ((nl = buffer.indexOf('\n')) >= 0) { handle(buffer.slice(0, nl)); buffer = buffer.slice(nl + 1); }
  }
  handle(buffer + decoder.decode());
  return last;
}

/** Resolves with the result, or throws ApiError for an error line. */
async function streamResult<T>(path: string, body: unknown, onStep: (e: AgentStepEvent) => void, signal?: AbortSignal): Promise<T> {
  const last = await postNdjson<T>(path, body, (e) => { if (e.type === 'step') onStep(e); }, signal);
  if (last.type === 'result') return last.data;
  if (last.type === 'error') throw new ApiError(last.message, last.code, 500);
  throw new ApiError('השרת לא החזיר תוצאה. נסו שוב.', 'NO_RESULT', 500);
}

/** POST /api/trip-bucket/smart-build with live agent progress. */
/** `startTime` "HH:MM": when the user leaves; one that has passed today means tomorrow. */
export function streamSmartBuild<T>(poiIds: string[], userLocation: { lat: number; lng: number } | null, startTime: string, onStep: (e: AgentStepEvent) => void, signal?: AbortSignal): Promise<T> {
  return streamResult<T>('/trip-bucket/smart-build', { poi_ids: poiIds, user_location: userLocation, start_time: startTime }, onStep, signal);
}

export const api = {
  // ── Billing (groundwork; payments are off) ────────────────────
  billing: {
    me: async (): Promise<BillingStatus> => (await apiFetch<{ data: BillingStatus }>('/billing/me')).data,
    /** The provider's payment page. Fails with PAYMENTS_DISABLED while payments are off. */
    checkout: async (plan: 'pro'): Promise<{ url: string }> =>
      (await apiFetch<{ data: { url: string } }>('/billing/checkout', { method: 'POST', body: JSON.stringify({ plan }) })).data,
  },
  // ── Auth ──────────────────────────────────────────────────────
  auth: {
    login: async (email: string, password: string): Promise<{ user: UserProfile; token: string; refresh_token?: string }> => {
      const res = await apiFetch<{ data: { user: any; token: string; refresh_token?: string } }>('/auth/login', {
        method: 'POST', body: JSON.stringify({ email, password }),
      });
      return { user: mapUser(res.data.user), token: res.data.token, refresh_token: res.data.refresh_token };
    },
    register: async (email: string, password: string, full_name: string, username: string): Promise<{ requiresVerification: true }> => {
      await apiFetch<{ data: any }>('/auth/register', {
        method: 'POST', body: JSON.stringify({ email, password, full_name, username }),
      });
      return { requiresVerification: true };
    },
    checkUsername: async (username: string): Promise<boolean> => {
      const res = await apiFetch<{ data: { available: boolean } }>(`/auth/check-username?username=${encodeURIComponent(username)}`);
      return res.data.available;
    },
    verifyEmail: async (token: string): Promise<{ user: UserProfile; token: string }> => {
      const res = await apiFetch<{ data: { user: any; token: string } }>(`/auth/verify-email?token=${encodeURIComponent(token)}`);
      return { user: mapUser(res.data.user), token: res.data.token };
    },
    resendVerification: async (email: string): Promise<void> => {
      await apiFetch('/auth/resend-verification', { method: 'POST', body: JSON.stringify({ email }) });
    },
    forgotPassword: async (email: string): Promise<void> => {
      await apiFetch('/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email }) });
    },
    /**
     * Signed-in: change the password (the current one is checked by the server). The change ends
     * every session, so the answer carries a new one for this device (null if it couldn't be made).
     */
    changePassword: async (current_password: string, new_password: string): Promise<{ token: string | null; refresh_token: string | null }> =>
      (await apiFetch<{ data: { token: string | null; refresh_token: string | null } }>('/auth/change-password', {
        method: 'POST', body: JSON.stringify({ current_password, new_password }),
      })).data,
    /** Signed-in: email a confirmation link to the new address. Nothing changes until it is opened. */
    changeEmail: async (password: string, new_email: string): Promise<void> => {
      await apiFetch('/auth/change-email', { method: 'POST', body: JSON.stringify({ password, new_email }) });
    },
    /** The link from the change-email message: applies the change and returns the new address. */
    confirmEmailChange: async (token: string): Promise<{ email: string }> =>
      (await apiFetch<{ data: { email: string } }>('/auth/confirm-email-change', { method: 'POST', body: JSON.stringify({ token }) })).data,
    resetPassword: async (access_token: string, password: string): Promise<void> => {
      await apiFetch('/auth/reset-password', {
        method: 'POST', body: JSON.stringify({ access_token, password }),
      });
    },
    me: async (token?: string): Promise<UserProfile> => {
      const savedToken = _token;
      if (token) _token = token;
      try {
        const res = await apiFetch<{ data: any }>('/auth/me');
        return mapUser(res.data);
      } finally {
        // A refresh during the call replaced the token: keep the new one, not the expired one.
        if (_token === token) _token = savedToken;
      }
    },
  },

  // ── Regions ──────────────────────────────────────────────────
  regions: {
    list: async (): Promise<Region[]> => (await apiFetch<{ data: any[] }>('/regions')).data,
  },

  // ── AI trip assistant (admin-only during development) ────────
  assistant: {
    chat: async (body: AssistantChatRequest): Promise<AssistantChatResponse> =>
      (await apiFetch<{ data: AssistantChatResponse }>('/assistant/chat', {
        method: 'POST', body: JSON.stringify(body),
      })).data,
  },

  // ── Locations ────────────────────────────────────────────────
  locations: {
    list: async (params?: {
      region?: string; category?: string; difficulty?: string; search?: string;
      has_water?: boolean; has_shade?: boolean; accessible?: boolean;
      /** Only places with a photo, a description and a region. */
      complete?: boolean;
      limit?: number; offset?: number;
      // Proximity: pass user coords to get distance-sorted results from the DB
      user_lat?: number; user_lng?: number;
    }): Promise<POI[]> => {
      const qs = new URLSearchParams();
      if (params?.region) qs.set('region', params.region);
      if (params?.category) qs.set('category', params.category);
      if (params?.difficulty) qs.set('difficulty', params.difficulty);
      if (params?.search) qs.set('search', params.search);
      if (params?.has_water) qs.set('has_water', 'true');
      if (params?.has_shade) qs.set('has_shade', 'true');
      if (params?.accessible) qs.set('accessible', 'true');
      if (params?.complete) qs.set('complete', 'true');
      if (params?.limit) qs.set('limit', String(params.limit));
      if (params?.offset) qs.set('offset', String(params.offset));
      if (params?.user_lat !== undefined) qs.set('user_lat', String(params.user_lat));
      if (params?.user_lng !== undefined) qs.set('user_lng', String(params.user_lng));
      return (await apiFetch<{ data: any[] }>(`/locations?${qs}`)).data.map(mapLocation);
    },
    /** Places whose name completes what is being typed; the region's places come first. */
    suggest: async (q: string, region?: string): Promise<POI[]> => {
      const qs = new URLSearchParams({ q });
      if (region) qs.set('region', region);
      return (await apiFetch<{ data: any[] }>(`/locations/suggest?${qs}`)).data.map(mapLocation);
    },
    get: async (id: string): Promise<POI> => mapLocation((await apiFetch<{ data: any }>(`/locations/${id}`)).data),
    /** Full place plus the DB fields the admin editor shows (source, dates). */
    getForEdit: async (id: string): Promise<POI & { source?: string; source_id?: string; created_at?: string; updated_at?: string }> => {
      const r = (await apiFetch<{ data: any }>(`/locations/${id}`)).data;
      return { ...mapLocation(r), source: r.source, source_id: r.source_id, created_at: r.created_at, updated_at: r.updated_at };
    },
    update: async (id: string | number, data: Partial<POI> & { images?: string[] }): Promise<POI> =>
      mapLocation((await apiFetch<{ data: any }>(`/locations/${id}`, {
        method: 'PATCH', body: JSON.stringify(data),
      })).data),
    /** Admin: add many places at once, straight onto the map. Skips a Google id already on a nearby place. */
    bulkCreate: async (places: NewPlaceInput[]): Promise<BulkCreateResult> =>
      (await apiFetch<{ data: BulkCreateResult }>('/admin/locations/bulk', {
        method: 'POST', body: JSON.stringify({ places }),
      })).data,
    inBounds: async (b: { north: number; south: number; east: number; west: number }): Promise<POI[]> => {
      const qs = new URLSearchParams({ north: String(b.north), south: String(b.south), east: String(b.east), west: String(b.west) });
      return (await apiFetch<{ data: any[] }>(`/locations/map?${qs}`)).data.map(mapLocation);
    },

    // ── Nearby ─────────────────────────────────────────────────
    getNearby: async (locationId: string | number, limit = 6, radiusMeters = 25000): Promise<NearbyPOI[]> =>
      (await apiFetch<{ data: any[] }>(`/locations/${locationId}/nearby?limit=${limit}&radius=${radiusMeters}`))
        .data.map(mapNearbyLocation),

    // ── Featured ───────────────────────────────────────────
    getFeatured: async (limit = 10): Promise<POI[]> =>
      (await apiFetch<{ data: any[] }>(`/locations/featured?limit=${limit}`)).data.map(mapLocation),

    // ── Nearby User (by coordinates) ───────────────────────
    getNearbyUser: async (lat: number, lng: number, limit = 8, radius = 30000): Promise<NearbyPOI[]> => {
      const qs = new URLSearchParams({ lat: String(lat), lng: String(lng), limit: String(limit), radius: String(radius) });
      return (await apiFetch<{ data: any[] }>(`/locations/nearby-user?${qs}`)).data.map(mapNearbyLocation);
    },

    // ── Ratings ────────────────────────────────────────────────
    getRating: async (locationId: string | number): Promise<RatingSummary> =>
      (await apiFetch<{ data: RatingSummary }>(`/locations/${locationId}/rating`)).data,
    rate: async (locationId: string | number, rating: number): Promise<RatingSummary> =>
      (await apiFetch<{ data: RatingSummary }>(`/locations/${locationId}/rating`, {
        method: 'POST', body: JSON.stringify({ rating }),
      })).data,
    deleteRating: async (locationId: string | number): Promise<RatingSummary> =>
      (await apiFetch<{ data: RatingSummary }>(`/locations/${locationId}/rating`, { method: 'DELETE' })).data,

    // ── Community photos, one table: location_media ──
    getMedia: async (locationId: string | number, approvedOnly = false): Promise<LocationMedia[]> =>
      (await apiFetch<{ data: LocationMedia[] }>(
        `/locations/${locationId}/media${approvedOnly ? '?approved=true' : ''}`
      )).data,
    uploadMedia: async (locationId: string | number, file: File, caption?: string): Promise<UploadMediaResponse> => {
      // FIX: Use FormData (multipart) instead of base64 JSON.
      // base64 inflates file size by ~33% and the JSON body hits Next.js's
      // default 4 MB limit — causing "Failed to fetch" for photos over ~3 MB.
      // FormData streams the raw binary with no size overhead and no body limit.
      const form = new FormData();
      form.append('file', file);
      if (caption) form.append('caption', caption);
      return (await apiFetchForm<{ data: UploadMediaResponse }>(`/locations/${locationId}/media`, form)).data;
    },
    // Upload a file to Supabase Storage without attaching it to a location yet.
    // Used by ContributePOI so photos are stored before the community_pois row exists.
    // Returns the public https:// Storage URL to include in community_pois.photos.
    uploadPendingMedia: async (file: File): Promise<string> => {
      // FIX: Same — FormData instead of base64 JSON.
      const form = new FormData();
      form.append('file', file);
      const res = await apiFetchForm<{ data: { url: string } }>('/media/upload', form);
      return res.data.url;
    },
    uploadMediaUrl: async (locationId: string | number, url: string, caption?: string): Promise<UploadMediaResponse> =>
      (await apiFetch<{ data: UploadMediaResponse }>(`/locations/${locationId}/media`, {
        method: 'POST', body: JSON.stringify({ media_url: url, caption }),
      })).data,
    deleteMedia: async (locationId: string | number, mediaId: number): Promise<void> => {
      await apiFetch(`/locations/${locationId}/media`, {
        method: 'DELETE', body: JSON.stringify({ media_id: mediaId }),
      });
    },

    delete: async (id: string | number): Promise<void> => {
      await apiFetch(`/locations/${id}`, { method: 'DELETE' });
    },
  },

  // ── Trips (AI generator routes) ──────────────────────────────
  ai: {
    reviseRoute: async (body: ReviseRequest, signal?: AbortSignal): Promise<AiRoute> =>
      (await apiFetch<{ data: AiRoute }>('/ai/revise-route', { method: 'POST', body: JSON.stringify(body), signal })).data,
    /** One turn of the conversation before the plan: a sentence, or a button. */
    understand: async (body: { current: Understanding | null; message?: string; answer?: { value: string; label: string; point?: PlannerOption['point'] } }, signal?: AbortSignal): Promise<UnderstandReply> =>
      (await apiFetch<{ data: UnderstandReply }>('/ai/trip-agents/understand', { method: 'POST', body: JSON.stringify(body), signal })).data,
    /** A sentence about the plan on screen → the same day with only that changed. */
    chatPlan: async (body: PlanChatRequest, signal?: AbortSignal): Promise<{ plan: AgentPlan; revision: Revision; understanding: Understanding }> =>
      (await apiFetch<{ data: { plan: AgentPlan; revision: Revision; understanding: Understanding } }>('/ai/trip-agents/chat', { method: 'POST', body: JSON.stringify(body), signal })).data,
    dayCheck: async (body: AiRouteRequest, signal?: AbortSignal): Promise<DayCheck> =>
      (await apiFetch<{ data: DayCheck }>('/ai/day-check', { method: 'POST', body: JSON.stringify(body), signal })).data,
  },

  /** AI plans: they run on the server, whether or not the page stays open. */
  planJobs: {
    create: async (body: PlanJobRequest): Promise<string> =>
      (await apiFetch<{ data: { id: string } }>('/ai/plan-jobs', { method: 'POST', body: JSON.stringify(body) })).data.id,
    list: async (): Promise<PlanJob[]> => {
      const { now, items } = (await apiFetch<{ data: { now: number; items: PlanJob[] } }>('/ai/plan-jobs')).data;
      return items.map((j) => toLocalClock(j, now));
    },
    /** watch=1: it is on screen now, so no email is needed. */
    get: async (id: string): Promise<PlanJobDetail> => {
      const { now, ...job } = (await apiFetch<{ data: PlanJobDetail & { now: number } }>(`/ai/plan-jobs/${id}?watch=1`)).data;
      return toLocalClock(job, now);
    },
    /** The same request as a new plan. Returns its id. */
    retry: async (id: string): Promise<string> =>
      (await apiFetch<{ data: { id: string } }>(`/ai/plan-jobs/${id}/retry`, { method: 'POST' })).data.id,
    cancel: async (id: string): Promise<boolean> =>
      (await apiFetch<{ data: { canceled: boolean } }>(`/ai/plan-jobs/${id}/cancel`, { method: 'POST' })).data.canceled,
    patch: async (id: string, change: { notify_email?: boolean; route_id?: number; seen?: true }): Promise<void> => {
      await apiFetch(`/ai/plan-jobs/${id}`, { method: 'PATCH', body: JSON.stringify(change) });
    },
    remove: async (id: string): Promise<void> => { await apiFetch(`/ai/plan-jobs/${id}`, { method: 'DELETE' }); },
  },

  trips: {
    list: async (): Promise<Trip[]> => (await apiFetch<{ data: any[] }>('/routes')).data.map(mapTrip),
    /** `key` is the `s` of a shared link: it lets people outside the trip open it. */
    get: async (id: string, key?: string | null): Promise<Trip> =>
      mapTrip((await apiFetch<{ data: any }>(`/routes/${id}${key ? `?s=${encodeURIComponent(key)}` : ''}`)).data),
    dayCheck: async (id: string, date: string, key?: string | null): Promise<TripDayCheck> =>
      (await apiFetch<{ data: TripDayCheck }>(`/routes/${id}/day-check?date=${date}${key ? `&s=${encodeURIComponent(key)}` : ''}`)).data,
    create: async (data: Partial<Trip> & { region_id?: number; ai_run_id?: string }): Promise<Trip> => mapTrip((await apiFetch<{ data: any }>('/routes', { method: 'POST', body: JSON.stringify(data) })).data),
    update: async (id: string, data: Partial<Trip>): Promise<Trip> =>
      mapTrip((await apiFetch<{ data: any }>(`/routes/${id}`, { method: 'PATCH', body: JSON.stringify(data) })).data),
    delete: async (id: string): Promise<void> => { await apiFetch(`/routes/${id}`, { method: 'DELETE' }); },
    share: async (id: string): Promise<ShareTripResult> =>
      (await apiFetch<{ data: ShareTripResult }>(`/routes/${id}/share`, { method: 'POST' })).data,
    /** Owner only: links sent so far stop working. Returns the key for the next link. */
    unshare: async (id: string): Promise<{ share_key: string }> =>
      (await apiFetch<{ data: { share_key: string } }>(`/routes/${id}/share`, { method: 'DELETE' })).data,
    /** A private copy of one of your routes. */
    duplicate: async (id: string): Promise<Trip> =>
      mapTrip((await apiFetch<{ data: any }>(`/routes/${id}/duplicate`, { method: 'POST' })).data),
    /** Finished in live mode. */
    complete: async (id: string, stopsDone: number): Promise<{ completed: boolean }> =>
      (await apiFetch<{ data: { completed: boolean } }>(`/routes/${id}/complete`, { method: 'POST', body: JSON.stringify({ stops_done: stopsDone }) })).data,
  },

  collab: {
    get: async (routeId: string): Promise<CollabState> =>
      (await apiFetch<{ data: CollabState }>(`/routes/${routeId}/collab`)).data,
    createInvite: async (routeId: string): Promise<string> =>
      (await apiFetch<{ data: { token: string } }>(`/routes/${routeId}/invite`, { method: 'POST' })).data.token,
    revokeInvite: async (routeId: string): Promise<void> => { await apiFetch(`/routes/${routeId}/invite`, { method: 'DELETE' }); },
    suggest: async (routeId: string, locationId: number, note?: string): Promise<void> => {
      await apiFetch(`/routes/${routeId}/suggestions`, { method: 'POST', body: JSON.stringify({ location_id: locationId, note }) });
    },
    act: async (routeId: string, suggestionId: number, action: 'vote' | 'accept' | 'dismiss'): Promise<void> => {
      await apiFetch(`/routes/${routeId}/suggestions/${suggestionId}`, { method: 'POST', body: JSON.stringify({ action }) });
    },
    removeMember: async (routeId: string, userId: number): Promise<void> => {
      await apiFetch(`/routes/${routeId}/members/${userId}`, { method: 'DELETE' });
    },
    previewInvite: async (token: string): Promise<InvitePreview> =>
      (await apiFetch<{ data: InvitePreview }>(`/invites/${encodeURIComponent(token)}`)).data,
    acceptInvite: async (token: string): Promise<number> =>
      (await apiFetch<{ data: { route_id: number } }>(`/invites/${encodeURIComponent(token)}`, { method: 'POST' })).data.route_id,
  },

  // ── Group plans ──────────────────────────────────────────────
  plans: (() => {
    /** Calls under /plans/:id carry the guest token when this device has one for that plan. */
    const call = async <T = unknown>(planId: number, path: string, method = 'GET', body?: unknown): Promise<T> => {
      const guest = getPlanGuestToken(planId);
      return (await apiFetch<{ data: T }>(`/plans/${planId}${path}`, {
        method,
        headers: guest ? { 'X-Plan-Guest': guest } : undefined,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })).data;
    };
    return {
      list: async (): Promise<PlanSummary[]> => (await apiFetch<{ data: PlanSummary[] }>('/plans')).data,
      create: async (fields: PlanFields & { title: string }): Promise<number> =>
        (await apiFetch<{ data: { id: number } }>('/plans', { method: 'POST', body: JSON.stringify(fields) })).data.id,
      get: (id: number) => call<PlanState>(id, ''),
      update: (id: number, fields: PlanFields) => call(id, '', 'PATCH', fields),
      remove: (id: number) => call(id, '', 'DELETE'),
      newInvite: async (id: number): Promise<string> => (await call<{ invite_token: string }>(id, '/invite', 'POST')).invite_token,
      disableInvite: (id: number) => call(id, '/invite', 'DELETE'),
      updateMe: (id: number, fields: { rsvp?: Rsvp | null; plus_count?: number; guest_name?: string }) => call(id, '/me', 'PATCH', fields),
      leave: async (id: number) => { await call(id, '/me', 'DELETE'); setPlanGuestToken(id, null); },
      setRole: (id: number, memberId: number, role: 'co' | 'member') => call(id, `/members/${memberId}`, 'PATCH', { role }),
      removeMember: (id: number, memberId: number) => call(id, `/members/${memberId}`, 'DELETE'),
      addPlace: (id: number, place: { location_id?: number; custom_name?: string; note?: string }) => call(id, '/places', 'POST', place),
      placeAction: (id: number, placeId: number, action: 'like' | 'choose' | 'drop' | 'reopen') => call(id, `/places/${placeId}`, 'POST', { action }),
      deletePlace: (id: number, placeId: number) => call(id, `/places/${placeId}`, 'DELETE'),
      addDate: (id: number, day: string) => call(id, '/dates', 'POST', { day }),
      voteDate: (id: number, dateId: number, answer: 'yes' | 'maybe' | null) => call(id, `/dates/${dateId}`, 'POST', { answer }),
      deleteDate: (id: number, dateId: number) => call(id, `/dates/${dateId}`, 'DELETE'),
      addItem: (id: number, title: string) => call(id, '/items', 'POST', { title }),
      changeItem: (id: number, itemId: number, change: 'claim' | 'unclaim' | 'done' | 'undone') => call(id, `/items/${itemId}`, 'PATCH', { change }),
      deleteItem: (id: number, itemId: number) => call(id, `/items/${itemId}`, 'DELETE'),
      /** Organizers: the trip agents build a day route from the chosen (or most liked) places. */
      buildRoute: (id: number) => call<PlanBuildResult>(id, '/build-route', 'POST'),
      previewInvite: async (token: string): Promise<PlanInvitePreview> =>
        (await apiFetch<{ data: PlanInvitePreview }>(`/plans/join/${encodeURIComponent(token)}`)).data,
      /** Signed in: joins as you. Otherwise pass a name to join as a guest; the token stays on this device. */
      join: async (token: string, guestName?: string): Promise<number> => {
        const res = (await apiFetch<{ data: { plan_id: number; guest_token?: string } }>(`/plans/join/${encodeURIComponent(token)}`, {
          method: 'POST', body: JSON.stringify(guestName ? { guest_name: guestName } : {}),
        })).data;
        if (res.guest_token) setPlanGuestToken(res.plan_id, res.guest_token);
        return res.plan_id;
      },
    };
  })(),

  // ── Public trips ─────────────────────────────────────────────
  publicTrips: {
    /** A page of the community search. `searched`: the person typed this (counted for "popular searches"). */
    search: async (params: RouteSearchParams = {}, searched = false): Promise<PaginatedTrips> => {
      const qs = new URLSearchParams();
      for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') qs.set(k, String(v));
      if (searched) qs.set('searched', '1');
      return (await apiFetch<{ data: PaginatedTrips }>(`/trips/public?${qs}`)).data;
    },
    list: async (params?: RouteSearchParams): Promise<PublicTrip[]> => (await api.publicTrips.search(params)).items,
    suggest: async (q: string): Promise<RouteSuggestion[]> =>
      (await apiFetch<{ data: RouteSuggestion[] }>(`/trips/public/suggest?q=${encodeURIComponent(q)}`)).data,
    /** `popular`: what people really search; `topics`: what the routes are about, until there is enough of that. */
    popular: async (): Promise<{ popular: string[]; topics: string[] }> =>
      (await apiFetch<{ data: { popular: string[]; topics: string[] } }>('/trips/public/popular')).data,
    /** Describe a day in words, get the routes that suit it. Signed in; not an AI plan, so it costs nothing. */
    aiSearch: async (query: string): Promise<{ matches: { trip: PublicTrip; reason: string | null }[]; used_ai: boolean }> =>
      (await apiFetch<{ data: { matches: { trip: PublicTrip; reason: string | null }[]; used_ai: boolean } }>('/trips/public/ai-search', { method: 'POST', body: JSON.stringify({ query }) })).data,
    setSaved: async (id: number, saved: boolean): Promise<{ saved: boolean; saves_count: number }> =>
      (await apiFetch<{ data: { saved: boolean; saves_count: number } }>(`/trips/public/${id}/save`, { method: saved ? 'PUT' : 'DELETE' })).data,
    saved: async (): Promise<PublicTrip[]> => (await apiFetch<{ data: PublicTrip[] }>('/users/me/saved-routes')).data,
    countView: async (id: number): Promise<void> => { await apiFetch(`/trips/public/${id}/view`, { method: 'POST' }); },
    weather: async (id: number): Promise<RouteWeather | null> =>
      (await apiFetch<{ data: RouteWeather | null }>(`/trips/public/${id}/weather`)).data,
    reports: async (id: number): Promise<CommunityReport[]> =>
      (await apiFetch<{ data: any[] }>(`/trips/public/${id}/reports`)).data.map(mapReport),
    get: async (id: number): Promise<PublicTrip> =>
      (await apiFetch<{ data: PublicTrip }>(`/trips/public/${id}`)).data,
    /** Pass `stops` and the route details so the published route keeps its region and schedule. */
    create: async (data: {
      title: string; description?: string; is_public?: boolean;
      /** Legacy: bare stop ids, scheduled 09:00 / 60 min. Ignored when stops is given. */
      location_ids?: number[];
      stops?: TripStop[];
      region?: string; difficulty?: string; group_type?: string; style?: string;
      total_duration_hours?: number; total_distance_km?: number; why?: string | null;
      user_description?: string; points_of_interest?: string; recommended_stops?: string;
      /** From the AI planner's answer; without it the route counts as built by hand. */
      ai_run_id?: string;
    } & RoutePractical): Promise<PublicTrip> =>
      (await apiFetch<{ data: any }>('/trips/public', { method: 'POST', body: JSON.stringify(data) })).data,
    myTrips: async (): Promise<{ id: number; title: string; description: string | null; is_public: boolean; created_at: string; location_count: number }[]> =>
      (await apiFetch<{ data: any[] }>('/users/me/trips')).data,
    // social
    toggleLike: async (id: number): Promise<{ liked: boolean; likes_count: number }> =>
      (await apiFetch<{ data: any }>(`/trips/public/${id}/likes`, { method: 'POST' })).data,
    getLikes: async (id: number): Promise<{ liked: boolean; likes_count: number }> =>
      (await apiFetch<{ data: any }>(`/trips/public/${id}/likes`)).data,
    getComments: async (id: number): Promise<RouteComment[]> =>
      (await apiFetch<{ data: RouteComment[] }>(`/trips/public/${id}/comments`)).data,
    addComment: async (id: number, content: string): Promise<RouteComment> =>
      (await apiFetch<{ data: RouteComment }>(`/trips/public/${id}/comments`, { method: 'POST', body: JSON.stringify({ content }) })).data,
    deleteComment: async (id: number, commentId: number): Promise<void> => {
      await apiFetch(`/trips/public/${id}/comments?commentId=${commentId}`, { method: 'DELETE' });
    },
    getRating: async (id: number): Promise<{ average_rating: number; ratings_count: number; user_rating: number | null }> =>
      (await apiFetch<{ data: any }>(`/trips/public/${id}/rating`)).data,
    setRating: async (id: number, rating: number): Promise<{ average_rating: number; ratings_count: number; user_rating: number }> =>
      (await apiFetch<{ data: any }>(`/trips/public/${id}/rating`, { method: 'POST', body: JSON.stringify({ rating }) })).data,
    deleteRating: async (id: number): Promise<{ average_rating: number; ratings_count: number; user_rating: null }> =>
      (await apiFetch<{ data: any }>(`/trips/public/${id}/rating`, { method: 'DELETE' })).data,
    // NOTE: intentionally targets /trips/public/:id (not /trips/public/:id/media).
    // /trips/public/:id/media PATCH is a moderation-only endpoint that expects
    // { media_id, action } — it does not handle description/image updates.
    // The correct route is PATCH /trips/public/:id which dispatches on field presence.
    updateMedia: async (id: number, data: { user_description?: string; image_url?: string; points_of_interest?: string; recommended_stops?: string } & RoutePractical): Promise<void> => {
      await apiFetch(`/trips/public/${id}`, { method: 'PATCH', body: JSON.stringify(data) });
    },
    getImages: async (id: number): Promise<RouteImage[]> =>
      (await apiFetch<{ data: RouteImage[] }>(`/trips/public/${id}/images`)).data,
    addImage: async (id: number, image_url: string, caption?: string): Promise<RouteImage> =>
      (await apiFetch<{ data: RouteImage }>(`/trips/public/${id}/images`, { method: 'POST', body: JSON.stringify({ image_url, caption }) })).data,
    deleteImage: async (id: number, imageId: number): Promise<void> => {
      await apiFetch(`/trips/public/${id}/images/${imageId}`, { method: 'DELETE' });
    },
    updateStops: async (id: number, location_ids: number[]): Promise<PublicTrip> =>
      (await apiFetch<{ data: PublicTrip }>(`/trips/public/${id}`, { method: 'PATCH', body: JSON.stringify({ location_ids }) })).data,
    /** Make one of your routes public (no copy); the publish dialog's texts can come along. */
    publish: async (id: number, texts?: { title?: string; user_description?: string; points_of_interest?: string; recommended_stops?: string } & RoutePractical): Promise<PublicTrip> =>
      (await apiFetch<{ data: PublicTrip }>(`/trips/public/${id}`, { method: 'PATCH', body: JSON.stringify({ ...texts, is_public: true }) })).data,
    getCommunityMedia: async (id: number): Promise<CommunityMedia[]> =>
      (await apiFetch<{ data: CommunityMedia[] }>(`/trips/public/${id}/community-media`)).data,
    addCommunityMedia: async (id: number, url: string, caption?: string): Promise<CommunityMedia> =>
      (await apiFetch<{ data: any }>(`/trips/public/${id}/community-media`, { method: 'POST', body: JSON.stringify({ url, caption }) })).data,
    deleteCommunityMedia: async (id: number, mediaId: number): Promise<void> => {
      await apiFetch(`/trips/public/${id}/community-media/${mediaId}`, { method: 'DELETE' });
    },
  },

  userProfiles: {
    /** By id, or by username (/u/<username>). */
    get: async (ref: number | string): Promise<PublicUserPage> =>
      (await apiFetch<{ data: PublicUserPage }>(typeof ref === 'number' ? `/users/${ref}` : `/users/by-name/${encodeURIComponent(ref)}`)).data,
    follow: async (id: number, follow: boolean): Promise<{ following: boolean; followers_count: number }> =>
      (await apiFetch<{ data: { following: boolean; followers_count: number } }>(`/users/${id}/follow`, { method: follow ? 'PUT' : 'DELETE' })).data,
    /** Your own lists; nobody else's are public. */
    myFollows: async (list: 'followers' | 'following'): Promise<FollowPerson[]> =>
      (await apiFetch<{ data: FollowPerson[] }>(`/users/me/following?list=${list}`)).data,
  },

  notifications: {
    list: async (): Promise<{ items: AppNotification[]; unread: number }> =>
      (await apiFetch<{ data: { items: AppNotification[]; unread: number } }>('/notifications')).data,
    unread: async (): Promise<number> => (await apiFetch<{ data: { unread: number } }>('/notifications?count=1')).data.unread,
    markRead: async (): Promise<void> => { await apiFetch('/notifications', { method: 'POST' }); },
  },

  credits: {
    me: async (summary = false): Promise<MyCredits> =>
      (await apiFetch<{ data: MyCredits }>(`/ai-credits/me${summary ? '?summary=1' : ''}`)).data,
  },

  // ── Community POIs (user-submitted places) ────────────────────
  communityPois: {
    /** Name and pin from a pasted Google Maps link, share text, or a place name (may call Google). */
    resolveLink: async (text: string): Promise<ResolvedPlace> =>
      (await apiFetch<{ data: ResolvedPlace }>('/community-pois/resolve-link', {
        method: 'POST',
        body: JSON.stringify({ text }),
      })).data,

    /** Places and pending submissions that may be the same as a new one at this point. */
    existing: async (latitude: number, longitude: number, name?: string): Promise<ExistingPlace[]> =>
      (await apiFetch<{ data: ExistingPlace[] }>('/community-pois/existing', {
        method: 'POST',
        body: JSON.stringify({ latitude, longitude, name: name || undefined }),
      })).data,

    /** All POIs submitted by the authenticated user (all statuses) */
    myPlaces: async (): Promise<CommunityPoiSubmission[]> =>
      (await apiFetch<{ data: CommunityPoiSubmission[] }>('/community-pois/my')).data,

    /** Get a single community POI by id */
    get: async (id: number): Promise<CommunityPoiSubmission> =>
      (await apiFetch<{ data: CommunityPoiSubmission }>(`/community-pois/${id}`)).data,

    /** Edit a community POI — owner only, only allowed on pending/rejected POIs */
    update: async (
      id: number,
      data: Partial<Pick<CommunityPoiSubmission, 'name' | 'category' | 'description' | 'latitude' | 'longitude' | 'photos'>> & {
        difficulty?: string;
        duration_minutes?: number | null;
        has_water?: boolean | null;
        has_shade?: boolean | null;
        accessible?: boolean | null;
        photo_credit?: string | null;
      }
    ): Promise<CommunityPoiSubmission> =>
      (await apiFetch<{ data: CommunityPoiSubmission }>(`/community-pois/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      })).data,

    /** Delete a pending/rejected community POI — owner only */
    delete: async (id: number): Promise<void> => {
      await apiFetch(`/community-pois/${id}`, { method: 'DELETE' });
    },

    /**
     * Owner edit for an APPROVED community POI.
     * Text/image changes are applied immediately (no re-approval).
     * Coordinate changes trigger a pending review but keep the place visible.
     * Returns { poi, location_changed, pending_review }.
     */
    ownerEdit: async (
      id: number,
      data: Partial<Pick<CommunityPoiSubmission, 'name' | 'category' | 'description' | 'photos'>> & {
        latitude?: number;
        longitude?: number;
        difficulty?: string;
        duration_minutes?: number | null;
        has_water?: boolean | null;
        has_shade?: boolean | null;
        accessible?: boolean | null;
        photo_credit?: string | null;
      }
    ): Promise<{ poi: CommunityPoiSubmission; location_changed: boolean; pending_review: boolean }> =>
      (await apiFetch<{ data: any }>(`/community-pois/${id}/owner-edit`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      })).data,
  },

  // ── Reviews ──────────────────────────────────────────────────
  reviews: {
    list: async (locationId?: number): Promise<Review[]> => {
      const qs = locationId ? `?location_id=${locationId}` : '';
      return (await apiFetch<{ data: any[] }>(`/reviews${qs}`)).data.map(mapReview);
    },
    create: async (data: Partial<Review> & { location_id?: number }): Promise<Review> =>
      mapReview((await apiFetch<{ data: any }>('/reviews', { method: 'POST', body: JSON.stringify(data) })).data),
    myReviews: async (): Promise<Review[]> =>
      (await apiFetch<{ data: any[] }>('/users/me/reviews')).data.map(mapReview),
    remove: async (id: string): Promise<void> => {
      await apiFetch(`/reviews/${id}`, { method: 'DELETE' });
    },
  },

  // ── Reports ──────────────────────────────────────────────────
  reports: {
    list: async (opts?: { locationId?: number; type?: string }): Promise<CommunityReport[]> => {
      const qs = new URLSearchParams();
      if (opts?.locationId) qs.set("location_id", String(opts.locationId));
      if (opts?.type) qs.set("type", opts.type);
      const query = qs.toString() ? `?${qs}` : "";
      return (await apiFetch<{ data: any[] }>(`/reports${query}`)).data.map(mapReport);
    },
    create: async (data: Partial<CommunityReport> & { location_id?: number }): Promise<CommunityReport> =>
      mapReport((await apiFetch<{ data: any }>('/reports', { method: 'POST', body: JSON.stringify(data) })).data),
    upvote: async (id: string, action: 'add' | 'remove' = 'add'): Promise<CommunityReport> =>
      mapReport((await apiFetch<{ data: any }>(`/reports/${id}/upvote`, { method: 'PATCH', body: JSON.stringify({ action }) })).data),
    /** Ids of the reports you confirmed. */
    confirmed: async (): Promise<string[]> => (await apiFetch<{ data: number[] }>('/reports/confirmed')).data.map(String),
    myReports: async (): Promise<CommunityReport[]> =>
      (await apiFetch<{ data: any[] }>('/users/me/reports')).data.map(mapReport),
    remove: async (id: string): Promise<void> => {
      await apiFetch(`/reports/${id}`, { method: 'DELETE' });
    },
  },

  // ── Users ────────────────────────────────────────────────────
  users: {
    me: async (): Promise<UserProfile> => mapUser((await apiFetch<{ data: any }>('/users/me')).data),
    updateMe: async (data: Partial<Pick<UserProfile, 'username' | 'full_name' | 'bio' | 'avatar_url' | 'cover_image' | 'favorite_regions' | 'instagram' | 'website'>>): Promise<UserProfile> =>
      mapUser((await apiFetch<{ data: any }>('/users/me', { method: 'PATCH', body: JSON.stringify(data) })).data),
    deleteMe: async (): Promise<void> => { await apiFetch('/users/me', { method: 'DELETE' }); },
    /** One-time screens this account already saw (onboarding tour, install prompt). */
    uiState: async (): Promise<AccountUiState> => (await apiFetch<{ data: AccountUiState }>('/users/me/ui-state')).data,
    updateUiState: async (patch: Partial<Record<keyof AccountUiState, string | null>>): Promise<AccountUiState> =>
      (await apiFetch<{ data: AccountUiState }>('/users/me/ui-state', { method: 'PATCH', body: JSON.stringify(patch) })).data,
    leaderboard: async (): Promise<Contributor[]> => (await apiFetch<{ data: Contributor[] }>('/users/leaderboard')).data,
    stats: async (): Promise<AppStats> => (await apiFetch<{ data: AppStats }>('/users/stats')).data,
    getFavorites: async (): Promise<FavoriteLocation[]> =>
      (await apiFetch<{ data: FavoriteLocation[] }>('/users/me/favorites')).data,
  },

  // ── Favorites ─────────────────────────────────────────────────
  favorites: {
    add: async (locationId: number): Promise<{ favorited: boolean; favorite: FavoriteLocation }> =>
      (await apiFetch<{ data: any }>(`/favorites/${locationId}`, { method: 'POST' })).data,
    remove: async (locationId: number): Promise<{ favorited: boolean }> =>
      (await apiFetch<{ data: any }>(`/favorites/${locationId}`, { method: 'DELETE' })).data,
    list: async (): Promise<FavoriteLocation[]> =>
      (await apiFetch<{ data: FavoriteLocation[] }>('/users/me/favorites')).data,
  },

  // ── Admin ─────────────────────────────────────────────────────
  admin: {
    listUsers: async (): Promise<(UserProfile & { is_admin?: boolean; created_at?: string })[]> =>
      (await apiFetch<{ data: any[] }>('/admin/users')).data.map(r => ({ ...mapUser(r), is_admin: r.is_admin, created_at: r.created_at })),
    deleteUser: async (id: string): Promise<void> => { await apiFetch(`/admin/users/${id}`, { method: 'DELETE' }); },
    toggleAdmin: async (id: string, is_admin: boolean): Promise<UserProfile> =>
      mapUser((await apiFetch<{ data: any }>(`/admin/users/${id}`, { method: 'PATCH', body: JSON.stringify({ is_admin }) })).data),
    /** The official Router badge. */
    setBadge: async (id: string, badge: 'router' | null): Promise<UserProfile> =>
      mapUser((await apiFetch<{ data: any }>(`/admin/users/${id}`, { method: 'PATCH', body: JSON.stringify({ badge_type: badge }) })).data),
    aiUsage: async (): Promise<AiUsage> => (await apiFetch<{ data: AiUsage }>('/admin/ai')).data,
    saveAiSettings: async (values: Partial<AiSettings>): Promise<AiSettings> =>
      (await apiFetch<{ data: AiSettings }>('/admin/ai', { method: 'PATCH', body: JSON.stringify(values) })).data,
    /** By id, email or username. */
    userCredits: async (user: string): Promise<PlanAllowance & { user: { id: number; name: string; email: string }; entries: CreditEntry[] }> =>
      (await apiFetch<{ data: PlanAllowance & { user: { id: number; name: string; email: string }; entries: CreditEntry[] } }>(`/admin/ai/credits?user=${encodeURIComponent(user)}`)).data,
    moveCredits: async (user_id: number, amount: number, note: string): Promise<{ balance: number }> =>
      (await apiFetch<{ data: { balance: number } }>('/admin/ai/credits', { method: 'POST', body: JSON.stringify({ user_id, amount, note }) })).data,
    routeReviews: async (list: 'pending' | 'reviewed'): Promise<RouteToReview[]> =>
      (await apiFetch<{ data: RouteToReview[] }>(`/admin/route-reviews?list=${list}`)).data,
    reviewRoute: async (route_id: number, action: 'approve' | 'reject', note?: string): Promise<void> => {
      await apiFetch('/admin/route-reviews', { method: 'PATCH', body: JSON.stringify({ route_id, action, note }) });
    },
    photoReviews: async (): Promise<PhotoToReview[]> => (await apiFetch<{ data: PhotoToReview[] }>('/admin/photo-reviews')).data,
    reviewPhoto: async (media_id: number, action: 'approve' | 'reject'): Promise<void> => {
      await apiFetch('/admin/photo-reviews', { method: 'PATCH', body: JSON.stringify({ media_id, action }) });
    },
    listRoutes: async (): Promise<Trip[]> => (await apiFetch<{ data: any[] }>('/routes?all=1')).data.map(mapTrip),
    deleteRoute: async (id: string): Promise<void> => { await apiFetch(`/routes/${id}`, { method: 'DELETE' }); },
    googleSyncStats: async (): Promise<GoogleSyncStatus> =>
      (await apiFetch<{ data: GoogleSyncStatus }>('/admin/locations/enrich')).data,
    /** One batch of the Google refresh; call again with afterId = nextAfterId until it is null. */
    googleSyncBatch: async (body: GoogleSyncRequest): Promise<GoogleSyncBatch> =>
      (await apiFetch<{ data: GoogleSyncBatch }>('/admin/locations/enrich', { method: 'POST', body: JSON.stringify(body) })).data,
  },
};

// ── Helper: Supabase Storage image transform ───────────────────────────────────
// Requires VITE_ENABLE_IMG_TRANSFORM=true + Supabase Pro plan.
// On free tier the env var is absent so the original URL is returned unchanged.
export function transformSupabaseImage(
  url: string | null | undefined,
  width: number,
  quality = 75,
): string {
  if (!url) return '';
  if (!import.meta.env.VITE_ENABLE_IMG_TRANSFORM) return url;
  if (!url.includes('/storage/v1/object/public/')) return url;
  const base = url.replace('/storage/v1/object/public/', '/storage/v1/render/image/public/');
  return `${base}?width=${width}&quality=${quality}&resize=cover`;
}

// ── Helper: geocode a city/locality name to coordinates (Israel-scoped) ──────
export interface GeocodedCity {
  name: string;       // display name returned by Nominatim
  lat: number;
  lng: number;
}

export async function geocodeCity(query: string): Promise<GeocodedCity | null> {
  if (!query.trim()) return null;
  try {
    const params = new URLSearchParams({
      q: query,
      format: 'json',
      limit: '1',
      countrycodes: 'il',
      addressdetails: '1',
      'accept-language': 'he,en',
    });
    // Never leave "מחפש יישוב..." up: give Nominatim 5 s, then carry on without a town.
    const res = await fetch(`https://nominatim.openstreetmap.org/search?${params}`, {
      headers: { 'User-Agent': 'RouterApp/1.0' },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const results = await res.json();
    if (!results.length) return null;
    const r = results[0];
    // Only towns and areas count; a street or a shop that happens to match is not "a town near".
    if (r.class !== 'place' && r.class !== 'boundary') return null;
    // Prefer city/town/village display name
    const displayName =
      r.address?.city ||
      r.address?.town ||
      r.address?.village ||
      r.address?.municipality ||
      r.address?.suburb ||
      r.display_name.split(',')[0];
    return { name: displayName, lat: Number.parseFloat(r.lat), lng: Number.parseFloat(r.lon) };
  } catch {
    return null;
  }
}

// ── Helper: haversine distance between two lat/lng points (meters) ────────────
export function haversineDistance(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// ── Helper: convert File to base64 ────────────────────────────────────────
export function fileToBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

// ── Legacy shim ────────────────────────────────────────────────────────────
export const base44 = {
  auth: {
    me: () => api.users.me().then(u => ({ id: u.id, email: u.email || '', full_name: u.full_name || u.username })),
  },
  entities: {
    POI: { list: () => api.locations.list(), filter: (p?: { region?: string }) => api.locations.list(p), get: (id: string) => api.locations.get(id) },
    Trip: { filter: () => api.trips.list(), create: (data: any) => api.trips.create(data) },
    Review: { filter: () => api.reviews.list(), create: (data: any) => api.reviews.create(data) },
    CommunityReport: { filter: () => api.reports.list(), create: (data: any) => api.reports.create(data), update: (id: string, _data: any) => api.reports.upvote(id) },
    UserProfile: { filter: () => api.users.me().then(u => [u]), list: () => api.users.leaderboard(), create: (d: any) => Promise.resolve(d), update: (_id: string, d: any) => Promise.resolve(d) },
  },
};