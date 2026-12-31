import React, { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo } from 'react';
import { Link, useLocation, useNavigate, useNavigationType, useSearchParams } from 'react-router-dom';
import { api, GET_TIMEOUT_MS, timeoutSignal, type POI, geocodeCity, haversineDistance, type GeocodedCity } from '../api';
import { useTripBucket } from '../context/TripBucketContext';
import { useFavorites } from '../context/FavoritesContext';
import { useAuth } from '../context/AuthContext';
import TripBucketFab from '../components/TripBucketFab';
import RatingBadges from '../components/RatingBadges';
import PlaceSearchBox from '../components/PlaceSearchBox';
import TripBucketSheet from '../components/TripBucketSheet';
import AssistantLauncher from '../components/assistant/AssistantLauncher';
import { useGuestLock } from '../components/LockedFeature';
import { mapRawToPoi } from '../utils/poiMapper';
import Glyph from '../components/Glyph';
import LoadError from '../components/LoadError';
import { categoryPlaceholder, fallbackToCategory } from '../utils/imageUtils';
import { askConfirm } from '../utils/confirm';
import { useRegions, useLocationMeta } from '../hooks/useLocations';

// ── Persistence ──────────────────────────────────────────────────────────────

const EXPLORE_STATE_KEY    = 'explore:state';
const EXPLORE_SNAPSHOT_KEY = 'explore:snapshot';
const EXPLORE_FROM_DETAIL  = 'explore:from_detail';

interface ExplorePersistedState {
  search: string;
  selRegions: string[];
  selCats: string[];
  selDiffs: string[];
  hasWater: boolean;
  hasShade: boolean;
  accessible: boolean;
  sortByProximity: boolean;
  userCoords: { lat: number; lng: number } | null;
}

// Snapshot captures the full rendered list so scroll can be restored without
// waiting for a re-fetch on back navigation.
interface ExploreSnapshot {
  /** The address (query string) the list belongs to; it is never shown under another one. */
  url: string;
  pois: POI[];
  totalCount: number | null;
  page: number;
  scrollY: number;
}

interface RestoredSession {
  state: ExplorePersistedState;
  snapshot: ExploreSnapshot;
}

/** The saved list, only when going Back to the very address it was saved from. */
function readRestored(url: string, isBack: boolean): RestoredSession | null {
  try {
    if (sessionStorage.getItem(EXPLORE_FROM_DETAIL) !== '1') return null;
    sessionStorage.removeItem(EXPLORE_FROM_DETAIL);
    const stateRaw = sessionStorage.getItem(EXPLORE_STATE_KEY);
    const snapRaw  = sessionStorage.getItem(EXPLORE_SNAPSHOT_KEY);
    if (!isBack || !stateRaw || !snapRaw) return null;
    const snapshot = JSON.parse(snapRaw) as ExploreSnapshot;
    if (snapshot.url !== url) return null;
    return { state: JSON.parse(stateRaw) as ExplorePersistedState, snapshot };
  } catch {
    return null;
  }
}

// ── Constants ─────────────────────────────────────────────────────────────────

const DIFFICULTIES = ['קל', 'בינוני', 'מאתגר', 'אקסטרים'];
const PAGE_SIZE = 40;
// City-mode fetches a larger page so the radius filter has enough candidates.
// Offsets for subsequent city pages must use this constant, not PAGE_SIZE.
const CITY_PAGE_SIZE = 200;
// City search: show POIs within this radius of the geocoded city centre
const CITY_RADIUS_METERS = 30000;

const DIFF_COLORS: Record<string, { color: string; bg: string }> = {
  'קל': { color: '#16a34a', bg: '#f0fdf4' },
  'בינוני': { color: '#d97706', bg: '#fffbeb' },
  'מאתגר': { color: '#dc2626', bg: '#fef2f2' },
  'קשה': { color: '#dc2626', bg: '#fef2f2' },
  'אקסטרים': { color: '#7c3aed', bg: '#faf5ff' },
};

// ── fetchPage helpers ─────────────────────────────────────────────────────────

interface FetchQueryOptions {
  selRegions: string[];
  selCats: string[];
  selDiffs: string[];
  hasWater: boolean;
  hasShade: boolean;
  accessible: boolean;
  isCityFetch: boolean;
  debouncedSearch: string;
  pageNum: number;
  gpsCoords?: { lat: number; lng: number } | null;
}

function buildFetchQuery(opts: FetchQueryOptions): URLSearchParams {
  const qs = new URLSearchParams();
  if (opts.selRegions[0]) qs.set('region', opts.selRegions[0]);
  if (opts.selCats[0]) qs.set('category', opts.selCats[0]);
  if (opts.selDiffs[0]) qs.set('difficulty', opts.selDiffs[0]);
  if (opts.hasWater) qs.set('has_water', 'true');
  if (opts.hasShade) qs.set('has_shade', 'true');
  if (opts.accessible) qs.set('accessible', 'true');
  if (!opts.isCityFetch && opts.debouncedSearch) qs.set('search', opts.debouncedSearch);
  const effectivePageSize = opts.isCityFetch ? CITY_PAGE_SIZE : PAGE_SIZE;
  qs.set('limit', String(effectivePageSize));
  qs.set('offset', String(opts.pageNum * effectivePageSize));
  if (opts.gpsCoords) {
    qs.set('user_lat', String(opts.gpsCoords.lat));
    qs.set('user_lng', String(opts.gpsCoords.lng));
  }
  return qs;
}

// ── Module-level fetch helper ─────────────────────────────────────────────────

interface FetchPageParams {
  qs: URLSearchParams;
  signal: AbortSignal;
  isCityFetch: boolean;
  pageNum: number;
}

interface FetchPageResult {
  pois: POI[];
  total: number | null;
}

async function executeFetch(params: FetchPageParams): Promise<FetchPageResult | null> {
  const token = localStorage.getItem('router_auth_token');
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const res = await fetch(
    `${import.meta.env.VITE_API_URL ?? ''}/api/locations?${params.qs}`,
    { headers, signal: timeoutSignal(GET_TIMEOUT_MS, params.signal) },
  );
  if (!res.ok) throw new Error(`HTTP ${res.status}`);

  const totalHeader = res.headers.get('X-Total-Count');
  const total = totalHeader ? Number.parseInt(totalHeader) : null;

  const json = await res.json();
  const pois: POI[] = (json.data ?? []).map((raw: Record<string, unknown>) => mapRawToPoi(raw));
  return { pois, total };
}

// ── Semantic search (/api/locations/search) ──────────────────────────────────
// Used for page 0 whenever there is a search term (normal mode). Returns one
// relevance-ranked page — there is no offset pagination for relevance results.

const SEMANTIC_LIMIT = 50;
/** Slower than this, and the plain keyword search answers instead. */
const SEMANTIC_TIMEOUT_MS = 8_000;
/** Offered when a search finds nothing. */
const EMPTY_SUGGESTIONS = ['עין גדי', 'מפל', 'תצפית', 'מעיין מוצל'];
/** Relevance results shown at first; the rest behind "הצג עוד". */
const SEMANTIC_PAGE = 20;

export interface SemanticMeta {
  query: string;
  searchedAs: string;
  translated: boolean;
  mode: 'name' | 'hybrid' | 'fts';
}

function buildSemanticQuery(opts: FetchQueryOptions): URLSearchParams {
  const qs = new URLSearchParams();
  qs.set('q', opts.debouncedSearch);
  if (opts.selRegions[0]) qs.set('region', opts.selRegions[0]);
  if (opts.selCats[0]) qs.set('category', opts.selCats[0]);
  if (opts.selDiffs[0]) qs.set('difficulty', opts.selDiffs[0]);
  if (opts.hasWater) qs.set('has_water', 'true');
  if (opts.hasShade) qs.set('has_shade', 'true');
  if (opts.accessible) qs.set('accessible', 'true');
  if (opts.gpsCoords) {
    qs.set('lat', String(opts.gpsCoords.lat));
    qs.set('lng', String(opts.gpsCoords.lng));
  }
  qs.set('limit', String(SEMANTIC_LIMIT));
  return qs;
}

async function executeSemanticSearch(
  qs: URLSearchParams,
  signal: AbortSignal,
): Promise<{ pois: POI[]; meta: SemanticMeta }> {
  const res = await fetch(`${import.meta.env.VITE_API_URL ?? ''}/api/locations/search?${qs}`, { signal: timeoutSignal(SEMANTIC_TIMEOUT_MS, signal) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  const results: Record<string, unknown>[] = json.data?.results ?? [];
  return { pois: results.map(mapRawToPoi), meta: json.data.meta as SemanticMeta };
}

function mergePois(prev: POI[], pageNum: number, newPois: POI[]): POI[] {
  if (pageNum === 0) return newPois;
  const seen = new Set(prev.map(p => p.id));
  const unique = newPois.filter(p => !seen.has(p.id));
  return unique.length > 0 ? [...prev, ...unique] : prev;
}

// ── Sub-components ────────────────────────────────────────────────────────────

function FilterSection({ title, children }: Readonly<{ title: string; children: React.ReactNode }>) {
  return (
    <div style={{ marginBottom: 24 }}>
      <div style={{ fontSize: 15, fontWeight: 800, color: '#1a2e2a', marginBottom: 12 }}>{title}</div>
      {children}
    </div>
  );
}

function TagGrid({ items, selected, onToggle }: Readonly<{
  items: string[]; selected: string[]; onToggle: (v: string) => void;
}>) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
      {items.map(item => {
        const active = selected.includes(item);
        return (
          <button key={item} onClick={() => onToggle(item)} style={{
            padding: '6px 12px', borderRadius: 16,
            border: `2px solid ${active ? '#0d9e6e' : '#e2e8f0'}`,
            background: active ? '#0d9e6e' : '#fff',
            color: active ? '#fff' : '#64748b',
            fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'Heebo, sans-serif',
          }}>
            {item}
          </button>
        );
      })}
    </div>
  );
}

function FilterPanel({
  open, onClose,
  selectedRegions, setSelectedRegions,
  selectedCategories, setSelectedCategories,
  selectedDifficulties, setSelectedDifficulties,
  hasWater, setHasWater, hasShade, setHasShade, accessible, setAccessible,
  dynamicRegions, dynamicCategories,
  sortByProximity, handleProximityToggle, geoLoading, geoError, onClearUrl,
}: Record<string, unknown>) {
  if (!open) return null;
  const toggle = (arr: string[], setArr: (v: string[]) => void, val: string) =>
    setArr(arr.includes(val) ? arr.filter(x => x !== val) : [...arr, val]);

  let proximityBorderColor: string;
  if (sortByProximity) { proximityBorderColor = '#0d9e6e'; }
  else if (geoError) { proximityBorderColor = '#ef4444'; }
  else { proximityBorderColor = '#e2e8f0'; }

  let proximityTextColor: string;
  if (sortByProximity) { proximityTextColor = '#0d9e6e'; }
  else if (geoError) { proximityTextColor = '#ef4444'; }
  else { proximityTextColor = '#64748b'; }

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 3000, display: 'flex', alignItems: 'flex-start' }}>
      <button type="button" aria-label="סגור" onClick={onClose} style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.5)', border: 'none', cursor: 'default', padding: 0 }} />
      <div style={{ position: 'absolute', top: 0, right: 0, bottom: 0, width: 300, background: '#fff', overflowY: 'auto', padding: '24px 20px', direction: 'rtl' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
          <button type="button" onClick={() => {
            setSelectedRegions([]); setSelectedCategories([]); setSelectedDifficulties([]);
            setHasWater(false); setHasShade(false); setAccessible(false);
            if (sortByProximity) handleProximityToggle();
            // A category that came in the link (?category=) would come back on the next render.
            (onClearUrl as () => void)();
          }} style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 13, color: '#64748b', fontFamily: 'Heebo, sans-serif' }}>
            נקה הכל
          </button>
          <div style={{ fontSize: 18, fontWeight: 800, color: '#1a2e2a' }}>סינון ומיון</div>
          <button onClick={onClose} style={{ background: '#f1f5f9', border: 'none', borderRadius: '50%', width: 32, height: 32, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#64748b" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
          </button>
        </div>

        <FilterSection title="מיון">
          <button onClick={handleProximityToggle} disabled={geoLoading} style={{
            width: '100%', padding: '10px 14px', borderRadius: 12,
            border: `2px solid ${proximityBorderColor}`,
            background: sortByProximity ? '#f0fdf8' : '#fff',
            color: proximityTextColor,
            fontSize: 14, fontWeight: 700, cursor: geoLoading ? 'wait' : 'pointer',
            fontFamily: 'Heebo, sans-serif',
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            transition: 'all 0.2s',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {geoLoading
                ? <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" style={{ animation: 'spin 1s linear infinite' }}><path d="M21 12a9 9 0 1 1-6.219-8.56" /></svg>
                : <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3" /><path d="M12 1v4M12 19v4M1 12h4M19 12h4" /></svg>
              }
              {geoLoading ? 'מאתר מיקום...' : 'מיין לפי קרבה אליי'}
            </div>
            <div style={{ width: 20, height: 20, borderRadius: '50%', flexShrink: 0, border: `2px solid ${sortByProximity ? '#0d9e6e' : '#cbd5e1'}`, background: sortByProximity ? '#0d9e6e' : '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              {sortByProximity && <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>}
            </div>
          </button>
          {geoError && <div style={{ marginTop: 8, fontSize: 12, color: '#ef4444', fontWeight: 600 }}><Glyph e="⚠️" /> {geoError}</div>}
        </FilterSection>

        <FilterSection title="אזור">
          <TagGrid items={dynamicRegions || []} selected={selectedRegions} onToggle={v => toggle(selectedRegions, setSelectedRegions, v)} />
        </FilterSection>
        <FilterSection title="סוג אתר">
          <TagGrid items={dynamicCategories || []} selected={selectedCategories} onToggle={v => toggle(selectedCategories, setSelectedCategories, v)} />
        </FilterSection>
        <FilterSection title="רמת קושי">
          <TagGrid items={DIFFICULTIES} selected={selectedDifficulties} onToggle={v => toggle(selectedDifficulties, setSelectedDifficulties, v)} />
        </FilterSection>
        <FilterSection title="מאפיינים">
          {[
            { label: 'יש מים', state: hasWater, set: setHasWater },
            { label: 'יש צל', state: hasShade, set: setHasShade },
            { label: 'נגיש לעגלות', state: accessible, set: setAccessible },
          ].map(f => (
            <label key={f.label} style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14, cursor: 'pointer', justifyContent: 'flex-end' }}>
              <span style={{ fontSize: 14, color: '#1a2e2a' }}>{f.label}</span>
              <button type="button" onClick={() => f.set(!f.state)} style={{ width: 22, height: 22, borderRadius: 6, flexShrink: 0, border: `2px solid ${f.state ? '#0d9e6e' : '#cbd5e1'}`, background: f.state ? '#0d9e6e' : '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', transition: 'all 0.15s', padding: 0 }}>
                {f.state && <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>}
              </button>
            </label>
          ))}
        </FilterSection>
      </div>
    </div>
  );
}

function formatDistance(m: number): string {
  if (m < 1000) return `${Math.round(m)} מ'`;
  if (m < 10000) return `${(m / 1000).toFixed(1)} ק"מ`;
  return `${Math.round(m / 1000)} ק"מ`;
}

// ── POICard ───────────────────────────────────────────────────────────────────

const POICard = React.memo(function POICard({ poi, onDelete, onBeforeNavigate }: {
  poi: POI;
  onDelete?: (id: string) => void;
  onBeforeNavigate?: () => void;
}) {
  const { isFavorite, toggleFavorite } = useFavorites();
  const { addPoi, removePoi, hasPoi } = useTripBucket();
  const { user, isGuest } = useAuth();
  // Only a difficulty someone set; no colour = an unknown value, not shown.
  const diff = DIFF_COLORS[poi.difficulty];
  const inBucket = hasPoi(poi.id);
  const bucketLock = useGuestLock('הוספה לסל המסלול');
  const favLock = useGuestLock('שמירת מועדפים');
  const [photoFailed, setPhotoFailed] = React.useState(false);
  const hasPhoto = !!(poi.thumbnail || poi.main_image) && !photoFailed;

  const handleBucketToggle = (e: React.MouseEvent) => {
    e.stopPropagation();
    bucketLock.guardAction(() => { if (inBucket) { removePoi(poi.id); } else { addPoi(poi); } });
  };
  const handleFavToggle = (e: React.MouseEvent) => {
    e.stopPropagation();
    favLock.guardAction(() => toggleFavorite(Number(poi.id)));
  };

  const bucketStyleActive = inBucket
    ? { ariaLabel: 'הסר מסל המסלול', border: '1.5px solid #0d9e6e', bg: '#f0fdf8', color: '#0d9e6e' }
    : { ariaLabel: 'הוסף לסל המסלול', border: '1.5px solid #e2e8f0', bg: '#f8fafc', color: '#64748b' };
  const bucketStyle = isGuest
    ? { ariaLabel: 'הוספה לסל המסלול — דרוש חשבון', border: '1.5px solid #e2e8f0', bg: '#f8fafc', color: '#64748b' }
    : bucketStyleActive;

  return (
    <article
      style={{ position: 'relative', background: '#fff', borderRadius: 16, overflow: 'hidden', boxShadow: '0 2px 16px rgba(0,0,0,0.07)', transition: 'transform 0.15s ease', textAlign: 'right', width: '100%' }}>
      {/* The whole card opens the place; the buttons inside sit above this link (no nested buttons). */}
      <Link to={`/POIDetail?id=${poi.id}`} onClick={() => onBeforeNavigate?.()} aria-label={poi.name}
        style={{ position: 'absolute', inset: 0, zIndex: 1, borderRadius: 16 }} />
      <div style={{ position: 'relative', height: 160 }}>
        <img src={poi.thumbnail || poi.main_image || categoryPlaceholder(poi.category)} alt={hasPhoto ? poi.name : ''}
          loading="lazy" decoding="async"
          onError={e => { setPhotoFailed(true); fallbackToCategory(poi.category)(e); }}
          style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />

        {/* The drawing is not a picture of the place: say so. */}
        {!hasPhoto && (
          <div style={{ position: 'absolute', bottom: 8, right: 8, background: 'rgba(255,255,255,0.92)', borderRadius: 5, padding: '2px 7px', fontSize: 11, fontWeight: 600, color: '#374151', fontFamily: 'Heebo, sans-serif', pointerEvents: 'none' }}>
            אין עדיין תמונה
          </div>
        )}
        {/* The credit belongs to the photo: not on the category placeholder. */}
        {poi.photo_credit && hasPhoto && (
          <div style={{ position: 'absolute', bottom: 8, right: 8, background: 'rgba(255,255,255,0.92)', borderRadius: 5, padding: '2px 7px', fontSize: 10, fontWeight: 600, color: '#374151', fontFamily: 'Heebo, sans-serif', direction: 'rtl', pointerEvents: 'none', boxShadow: '0 1px 4px rgba(0,0,0,0.15)', lineHeight: 1.4 }}>
            צילום: {poi.photo_credit}
          </div>
        )}

        <button type="button" onClick={handleFavToggle} aria-label={isGuest ? 'שמירה במועדפים — דרוש חשבון' : isFavorite(poi.id) ? `הסרת ${poi.name} מהמועדפים` : `שמירת ${poi.name} במועדפים`}
          aria-pressed={isGuest ? undefined : isFavorite(poi.id)}
          style={{ position: 'absolute', zIndex: 2, top: 10, right: 10, background: isGuest ? 'rgba(255,255,255,0.85)' : 'rgba(255,255,255,0.9)', border: 'none', borderRadius: '50%', width: 34, height: 34, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          {isGuest
            ? <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>
            : <svg width="16" height="16" viewBox="0 0 24 24" fill={isFavorite(poi.id) ? '#ef4444' : 'none'} stroke={isFavorite(poi.id) ? '#ef4444' : '#64748b'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" /></svg>
          }
        </button>
        {favLock.PromptComponent}

        {user?.is_admin && onDelete && (
          <button type="button" aria-label={`מחיקת ${poi.name}`} onClick={async e => { e.stopPropagation(); if (await askConfirm({ message: `למחוק את "${poi.name}"?`, confirmText: 'מחיקה', danger: true })) onDelete(poi.id); }}
            style={{ position: 'absolute', zIndex: 2, top: 10, left: 10, background: 'rgba(220,38,38,0.9)', border: 'none', borderRadius: '50%', width: 34, height: 34, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 2px 8px rgba(0,0,0,0.2)' }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="3 6 5 6 21 6" /><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" /><path d="M10 11v6" /><path d="M14 11v6" /><path d="M9 6V4h6v2" /></svg>
          </button>

        )}
        {poi.difficulty && diff && <span style={{ position: 'absolute', bottom: 10, left: 10, background: '#fff', color: diff.color, borderRadius: 8, padding: '3px 10px', fontSize: 11, fontWeight: 800, boxShadow: '0 2px 8px rgba(0,0,0,0.12)', fontFamily: 'Heebo, sans-serif' }}>{poi.difficulty}</span>}
      </div>

      <div style={{ padding: '14px 14px 16px', direction: 'rtl' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 6 }}>
          <RatingBadges place={poi} size={13} />
          <span style={{ fontSize: 16, fontWeight: 800, color: '#1a2e2a', fontFamily: 'Heebo, sans-serif' }}>{poi.name}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, color: '#64748b' }}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" /></svg>
            <span style={{ fontSize: 12, fontFamily: 'Heebo, sans-serif' }}>{poi.region}</span>
          </div>
          {poi.distance_meters !== undefined && (
            <span style={{ fontSize: 11, fontWeight: 700, color: '#0d9e6e', background: '#f0fdf4', borderRadius: 8, padding: '2px 8px', border: '1px solid #bbf7d0', display: 'flex', alignItems: 'center', gap: 3, }}>
              <Glyph e="📍" /> {formatDistance(poi.distance_meters)}
            </span>
          )}
        </div>
        <div style={{ display: 'flex', gap: 10, marginTop: 10, justifyContent: 'flex-end', alignItems: 'center' }}>
          {!!poi.duration_minutes && <div style={{ display: 'flex', alignItems: 'center', gap: 4, color: '#64748b', fontSize: 11 }}><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" /></svg>{poi.duration_minutes} דק'</div>}
          {poi.has_water && <div style={{ color: '#0284c7', fontSize: 11, fontWeight: 600 }}>מים</div>}
          {poi.has_shade && <div style={{ color: '#16a34a', fontSize: 11, fontWeight: 600 }}>צל</div>}
        </div>
        {(() => {
          const addLabel = inBucket ? <>✓ נוסף לסל המסלול</> : <>+ הוספה מהירה למסלול</>;
          return (
            <button type="button" onClick={handleBucketToggle}
              aria-label={bucketStyle.ariaLabel}
              style={{ position: 'relative', zIndex: 2, marginTop: 10, width: '100%', padding: '7px', border: bucketStyle.border, borderRadius: 10, background: bucketStyle.bg, color: bucketStyle.color, fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'Heebo, sans-serif', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5, transition: 'all 0.15s' }}>
              {isGuest
                ? <><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg> הוספה לסל — דרוש חשבון</>
                : addLabel
              }
            </button>
          );
        })()}
        {bucketLock.PromptComponent}
      </div>
    </article>
  );
});

// ── Types ─────────────────────────────────────────────────────────────────────

/**
 * The single source of truth for what kind of fetch to perform.
 *
 * - 'normal'  : standard paginated fetch, passes `search=` to the server.
 * - 'city'    : city-mode fetch, fetches all POIs without a `search=` param
 * so the client-side radius filter can narrow them down.
 */
type FetchMode = 'normal' | 'city';

// ── Status label helper ───────────────────────────────────────────────────────

function renderStatusLabel(loading: boolean, poisLength: number, failed: boolean, countLabel: string) {
  if (loading && poisLength === 0) return <span style={{ fontSize: 14, color: '#64748b', fontWeight: 600 }}>טוען אתרים...</span>;
  if (failed && poisLength === 0) return null; // the error box with "נסה שוב" says it
  return <span style={{ fontSize: 14, color: '#64748b', fontWeight: 600 }}>{countLabel}</span>;
}

// ── Main Explore page ─────────────────────────────────────────────────────────

export default function Explore() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const urlCategory = searchParams.get('category') || '';
  // The address owns the search: every fetch uses ?q=. The box below is only a draft of it.
  const debouncedSearch = (searchParams.get('q') || '').trim();
  const { search: address } = useLocation();
  const isBack = useNavigationType() === 'POP';

  // ── Restore persisted state synchronously ────────────────────────────────
  // readRestored() checks for the EXPLORE_FROM_DETAIL marker set by POICard
  // before navigating away, so state is only restored on Back navigation, not
  // on fresh navigation from the nav bar or Home.
  const [restored] = useState(() => readRestored(address, isBack));
  // skipInitialFetchRef prevents the search effect from re-fetching when we
  // already have a cached POI list from the snapshot.
  const skipInitialFetchRef = useRef(!!restored);

  // Restore scroll synchronously before the browser paints — no flash.
  // history.scrollRestoration = 'manual' (set in App.tsx) prevents Chrome from
  // overriding this with its own async scroll restoration.
  useLayoutEffect(() => {
    if (!restored?.snapshot.scrollY) return;
    window.scrollTo({ top: restored.snapshot.scrollY, behavior: 'instant' });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Filter state ──────────────────────────────────────────────────────────
  const [search, setSearch] = useState(debouncedSearch);
  const [selRegions, setSelRegions] = useState<string[]>(() => restored?.state.selRegions ?? []);
  const [selCats, setSelCats] = useState<string[]>(() => restored?.state.selCats ?? (urlCategory ? [urlCategory] : []));
  const [selDiffs, setSelDiffs] = useState<string[]>(() => restored?.state.selDiffs ?? []);
  const [hasWater, setHasWater] = useState(() => restored?.state.hasWater ?? false);
  const [hasShade, setHasShade] = useState(() => restored?.state.hasShade ?? false);
  const [accessible, setAccessible] = useState(() => restored?.state.accessible ?? false);
  const [filterOpen, setFilterOpen] = useState(false);

  // ── Server-side pagination ────────────────────────────────────────────────
  const [pois, setPois] = useState<POI[]>(() => restored?.snapshot.pois ?? []);
  const pageRef = useRef(restored?.snapshot.page ?? 0);
  const [totalCount, setTotalCount] = useState<number | null>(() => restored?.snapshot.totalCount ?? null);
  const [loading, setLoading] = useState(!restored);
  const [failed, setFailed] = useState(false);
  /** Bumped by "נסה שוב" to run the search again. */
  const [retryKey, setRetryKey] = useState(0);
  const hasMore = totalCount === null ? true : pois.length < totalCount;

  // ── Filter dropdown data ──────────────────────────────────────────────────
  // Filter lists come from the shared React Query cache (1h), so returning to Explore refetches nothing
  const { data: regionList } = useRegions();
  const { data: locationMeta } = useLocationMeta();
  const regions = useMemo(() => regionList?.map(r => r.name) ?? [], [regionList]);
  const categories = useMemo(() => locationMeta?.categories ?? [], [locationMeta]);

  // ── Proximity sort (GPS) ──────────────────────────────────────────────────
  const [userCoords, setUserCoords] = useState<{ lat: number; lng: number } | null>(() => restored?.state.userCoords ?? null);
  const [sortByProximity, setSortByProximity] = useState(() => restored?.state.sortByProximity ?? false);
  const [geoLoading, setGeoLoading] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);

  // ── City geocoding state ──────────────────────────────────────────────────
  const [cityResult, setCityResult] = useState<GeocodedCity | null>(null);
  const [citySearching, setCitySearching] = useState(false);

  // ── Search box ↔ address ──────────────────────────────────────────────────
  // Typing settles for 400 ms, then goes to ?q=, and that change runs the search (and the town
  // lookup, in the same pipeline). A ?q= that came from elsewhere (a link, Back) fills the box.
  const ownQueryRef = useRef(debouncedSearch);
  useEffect(() => {
    const next = search.trim();
    if (next === debouncedSearch) return;
    const t = setTimeout(() => {
      ownQueryRef.current = next;
      setSearchParams(prev => {
        const p = new URLSearchParams(prev);
        if (next) p.set('q', next); else p.delete('q');
        return p;
      }, { replace: true });
    }, 400);
    return () => clearTimeout(t);
  }, [search, debouncedSearch, setSearchParams]);
  useEffect(() => {
    if (ownQueryRef.current === debouncedSearch) return; // our own write: don't touch what is being typed
    ownQueryRef.current = debouncedSearch;
    setSearch(debouncedSearch);
  }, [debouncedSearch]);

  // ── Guards ────────────────────────────────────────────────────────────────
  // fetchingRef: prevents concurrent duplicate fetches from IntersectionObserver.
  const fetchingRef = useRef(false);
  // abortRef: cancels in-flight requests when a reset (page=0) is triggered.
  const abortRef = useRef<AbortController | null>(null);
  // fetchModeRef: authoritative source for the current fetch strategy. Set
  // synchronously before any async work so a subsequent effect never reads stale.
  const fetchModeRef = useRef<FetchMode>('normal');
  // cityResultRef: mirrors cityResult so fetchPage can read it in callbacks
  // without depending on it as a reactive value.
  const cityResultRef = useRef<GeocodedCity | null>(null);
  // FIX 4 (City-mode infinite pagination): tracks whether the last city-mode
  // server page returned fewer items than CITY_PAGE_SIZE, meaning the server
  // has no more candidates. When true, the IntersectionObserver will not fire
  // any further page requests even though totalCount (server-side) may be high.
  const cityFetchExhaustedRef = useRef(false);
  // True while the current list came from semantic search (single page, no
  // offset pagination). Cleared whenever a legacy / city fetch replaces it.
  const semanticActiveRef = useRef(false);
  const [semanticMeta, setSemanticMeta] = useState<SemanticMeta | null>(null);

  // ── Persist filter + sort state continuously ──────────────────────────────
  useEffect(() => {
    const state: ExplorePersistedState = {
      search, selRegions, selCats, selDiffs, hasWater, hasShade, accessible, sortByProximity, userCoords,
    };
    sessionStorage.setItem(EXPLORE_STATE_KEY, JSON.stringify(state));
  }, [search, selRegions, selCats, selDiffs, hasWater, hasShade, accessible, sortByProximity, userCoords]);

  /** How the server matched the last free-text search ('name' = the query names places). */
  const lastSearchModeRef = useRef<SemanticMeta['mode'] | null>(null);

  // ── Core fetch ────────────────────────────────────────────────────────────
  // Reads fetchModeRef synchronously at call time so it always reflects the
  // intent of whichever code path triggered it.
  //
  // Returns the array of POIs that were fetched (or null on abort/error) so
  // the search effect can inspect the data without misusing setState as a
  // getter (FIX 2 — setPois-as-getter anti-pattern).
  //
  // FIX (Duplicate POIs): A dedupe guard using a Set<string> is applied
  // before appending to state, making append-mode safe even if the
  // IntersectionObserver fires while a fetch is in flight.
  const fetchPage = useCallback(async (
    pageNum: number,
    gpsCoords?: { lat: number; lng: number } | null,
  ): Promise<POI[] | null> => {
    if (pageNum > 0 && fetchingRef.current) return null;
    // Relevance results are a single page — nothing further to load.
    if (pageNum > 0 && semanticActiveRef.current) return null;
    if (pageNum === 0) {
      abortRef.current?.abort();
      cityFetchExhaustedRef.current = false;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    fetchingRef.current = true;
    setLoading(true);
    setFailed(false);

    const isCityFetch = fetchModeRef.current === 'city';
    let aborted = false;

    try {
      const queryOpts: FetchQueryOptions = {
        selRegions, selCats, selDiffs, hasWater, hasShade, accessible,
        isCityFetch, debouncedSearch, pageNum, gpsCoords,
      };

      if (pageNum === 0) {
        semanticActiveRef.current = false;
        lastSearchModeRef.current = null;
        setSemanticMeta(null);
      }

      // Free-text search → semantic endpoint first; on any non-abort failure
      // (429, 5xx, network) fall through to the legacy ?search= fetch below.
      if (!isCityFetch && pageNum === 0 && debouncedSearch) {
        try {
          const { pois: semanticPois, meta } = await executeSemanticSearch(
            buildSemanticQuery(queryOpts), controller.signal,
          );
          if (controller.signal.aborted) throw controller.signal.reason; // a newer search took over
          semanticActiveRef.current = true;
          lastSearchModeRef.current = meta.mode;
          setSemanticMeta(meta);
          setTotalCount(semanticPois.length);
          setPois(semanticPois);
          return semanticPois;
        } catch (err) {
          if ((err as Error).name === 'AbortError') throw err;
          console.warn('[Explore] semantic search failed, using keyword search:', err);
        }
      }

      const qs = buildFetchQuery(queryOpts);
      const result = await executeFetch({ qs, signal: controller.signal, isCityFetch, pageNum });
      if (!result) return null;
      if (controller.signal.aborted) throw controller.signal.reason;

      const { pois: newPois, total } = result;
      if (total !== null) setTotalCount(total);
      setPois(prev => mergePois(prev, pageNum, newPois));

      if (isCityFetch && newPois.length < CITY_PAGE_SIZE) {
        cityFetchExhaustedRef.current = true;
      }

      return newPois;
    } catch (err) {
      if ((err as Error).name === 'AbortError') { aborted = true; return null; }
      console.warn('[Explore] loading places failed:', err);
      setFailed(true);
      return null;
    } finally {
      if (!aborted) { fetchingRef.current = false; setLoading(false); }
    }
  }, [selRegions, selCats, selDiffs, debouncedSearch, hasWater, hasShade, accessible]);

  // ── Unified search + geocoding effect ────────────────────────────────────
  //
  // FIX (Bug 1 — Competing Timers): Replaces the two separate debounce effects
  // (400 ms POI fetch + 600 ms geocode) with a single pipeline gated on
  // `debouncedSearch`. After the 400 ms debounce fires we attempt geocoding
  // only when the standard DB search yields no strong match. This guarantees
  // the geocode never runs before the POI fetch resolves.
  //
  // FIX (Bug 3 — Clear Duplication): When the search box is cleared,
  // `debouncedSearch` settles to '' and this is the ONLY effect that reacts,
  // performing exactly one reset fetch.
  //
  // FIX (Bug 2 — Filter Blocking): Filters change `fetchPage`'s identity via
  // its `useCallback` deps. That causes `debouncedSearch` to also appear in
  // this effect's dep array (via `fetchPage`), so filter changes re-run this
  // effect and trigger a fresh fetch regardless of whether city mode is active.
  useEffect(() => {
    // On back navigation we already have the cached POI list — skip the fetch.
    if (skipInitialFetchRef.current) {
      skipInitialFetchRef.current = false;
      return;
    }

    let cancelled = false;

    const run = async () => {
      const term = debouncedSearch;

      if (!term) {
        // User cleared the search box — exit city mode and do one normal fetch.
        fetchModeRef.current = 'normal';
        cityResultRef.current = null;
        setCityResult(null);
        setCitySearching(false);
        setPois([]);
        pageRef.current = 0;
        setTotalCount(null);
        fetchingRef.current = false;
        await fetchPage(0, userCoords);
        return;
      }

      // --- Standard POI fetch (always runs first) ---
      fetchModeRef.current = 'normal';
      setPois([]);
      pageRef.current = 0;
      setTotalCount(null);
      fetchingRef.current = false;
      const normalResults = await fetchPage(0, userCoords);

      if (cancelled) return;

      // --- Geocode attempt (only if standard search found no strong match) ---
      // FIX 2 (setPois-as-getter anti-pattern): fetchPage now returns the fetched
      // array directly, so we inspect it here instead of misusing setState as a
      // synchronous read mechanism (which is undefined behaviour — React batches
      // updates and the updater function is not guaranteed to run immediately).
      // A place name wins: "נחל דן" is the reserve, not "places near kibbutz Dan". Only when the
      // server found no place by name do we try the words as a town ("קרוב ל...").
      // A town typed exactly ("חיפה") still means "places near the town".
      const lowered = term.toLowerCase();
      const namedPlaces = lastSearchModeRef.current === 'name';
      const strongMatch = (normalResults ?? []).some(p => p.name.toLowerCase() === lowered)
        || (!namedPlaces && (normalResults ?? []).some(p => p.name.toLowerCase().includes(lowered)));

      if (strongMatch) {
        cityResultRef.current = null;
        setCityResult(null);
        return;
      }

      // Attempt geocoding (the label is always cleared, also when a newer search cancels this one)
      setCitySearching(true);
      let result: GeocodedCity | null = null;
      try {
        result = await geocodeCity(term);
      } catch {
        result = null;
      } finally {
        if (!cancelled) setCitySearching(false);
      }
      if (cancelled) return;

      // When places matched by name, only a town with exactly that name may replace them.
      if (!result || (namedPlaces && result.name.trim().toLowerCase() !== lowered)) {
        cityResultRef.current = null;
        setCityResult(null);
        return;
      }

      // Enter city mode — set the ref BEFORE triggering the city fetch so
      // fetchPage snapshots the correct mode.
      fetchModeRef.current = 'city';
      cityResultRef.current = result;
      setCityResult(result);
      setPois([]);
      pageRef.current = 0;
      setTotalCount(null);
      fetchingRef.current = false;
      // Pass the city's coordinates so the server sorts its 200-item batch by
      // proximity to the city centre. Without this the server returns an
      // arbitrary 200 POIs, and the client-side radius filter finds 0 matches
      // for a city whose POIs sit further down in the un-sorted database.
      await fetchPage(0, { lat: result.lat, lng: result.lng });
    };

    run();

    return () => { cancelled = true; setCitySearching(false); };
    // fetchPage identity changes when filters change, which correctly triggers
    // a re-run of this effect even in city mode — fixing Bug 2.
  }, [debouncedSearch, fetchPage, userCoords, retryKey]);

  // ── URL category param ────────────────────────────────────────────────────
  const lastCategoryRef = useRef(urlCategory);
  useEffect(() => {
    const last = lastCategoryRef.current;
    if (last === urlCategory) return;
    lastCategoryRef.current = urlCategory;
    setSelCats(prev => (urlCategory ? [urlCategory] : prev.filter(c => c !== last)));
  }, [urlCategory]);
  const clearUrlCategory = () => {
    if (!urlCategory) return;
    setSearchParams(prev => { const p = new URLSearchParams(prev); p.delete('category'); return p; }, { replace: true });
  };

  // ── IntersectionObserver — load next page on scroll ───────────────────────
  const observer = useRef<IntersectionObserver | null>(null);

  // FIX 3 (Memory leak): Disconnect the observer when the component unmounts.
  // lastPoiRef only disconnects when a new last-node is assigned; it never runs
  // on unmount, leaving a live observer pointing at a detached DOM node.
  useEffect(() => {
    return () => { observer.current?.disconnect(); };
  }, []);

  /** The point the current list is sorted around. */
  const listCoords = useCallback(() => {
    if (fetchModeRef.current !== 'city') return userCoords;
    return cityResultRef.current ? { lat: cityResultRef.current.lat, lng: cityResultRef.current.lng } : null;
  }, [userCoords]);

  /** Nothing loaded: search again. A later page failed: load just that page again. */
  const retry = () => {
    if (pois.length > 0) void fetchPage(pageRef.current, listCoords());
    else setRetryKey(k => k + 1);
  };

  const lastPoiRef = useCallback((node: HTMLDivElement | null) => {
    if (observer.current) observer.current.disconnect();
    observer.current = new IntersectionObserver(entries => {
      if (entries[0].isIntersecting && hasMore && !fetchingRef.current) {
        // FIX 4 (City-mode infinite pagination): in city mode the server's
        // totalCount may be in the thousands while the radius filter yields
        // only a handful of visible cards. Don't keep paging once the server
        // has confirmed it has no more candidates (short-page signal).
        if (fetchModeRef.current === 'city' && cityFetchExhaustedRef.current) return;

        pageRef.current += 1;
        fetchPage(pageRef.current, listCoords());
      }
    });
    if (node) observer.current.observe(node);
  }, [hasMore, fetchPage, listCoords]);

  // ── Client-side city-radius filter ───────────────────────────────────────
  // Pure display transform — never triggers a fetch.
  const displayedPois = useMemo(() => {
    if (!cityResult || !debouncedSearch) return pois;
    return pois
      .flatMap(p => {
        const dist = haversineDistance(cityResult.lat, cityResult.lng, p.latitude, p.longitude);
        if (dist > CITY_RADIUS_METERS) return [];
        return [{ ...p, distance_meters: dist }];
      })
      .sort((a, b) => (a.distance_meters ?? 0) - (b.distance_meters ?? 0));
  }, [pois, cityResult, debouncedSearch]);

  // Relevance results: the best 20 first, the rest on request.
  const [semanticShown, setSemanticShown] = useState(SEMANTIC_PAGE);
  useEffect(() => { setSemanticShown(SEMANTIC_PAGE); }, [debouncedSearch]);
  const isRelevanceList = !!semanticMeta && !!debouncedSearch && !cityResult;
  const visiblePois = isRelevanceList ? displayedPois.slice(0, semanticShown) : displayedPois;
  const hiddenCount = displayedPois.length - visiblePois.length;

  // ── GPS proximity toggle ──────────────────────────────────────────────────
  const handleProximityToggle = useCallback(async () => {
    if (sortByProximity) {
      setSortByProximity(false);
      setUserCoords(null);
      setGeoError(null);
      return;
    }
    if (!navigator.geolocation) {
      setGeoError('הדפדפן שלך אינו תומך באיתור מיקום');
      return;
    }
    setGeoLoading(true);
    setGeoError(null);
    navigator.geolocation.getCurrentPosition(
      pos => {
        // Exiting city mode when user explicitly requests GPS proximity sort
        fetchModeRef.current = 'normal';
        cityResultRef.current = null;
        setCityResult(null);
        const coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setUserCoords(coords);
        setSortByProximity(true);
        setGeoLoading(false);
      },
      err => {
        setGeoLoading(false);
        setGeoError(err.code === 1
          ? 'אנא אפשרו גישה למיקום בהגדרות הדפדפן'
          : 'לא ניתן לאתר את המיקום');
      },
      { timeout: 10000, maximumAge: 60000 },
    );
  }, [sortByProximity]);

  const handleDeletePoi = useCallback(async (id: string) => {
    await api.locations.delete(id);
    setPois(prev => prev.filter(p => p.id !== id));
    setTotalCount(prev => prev === null ? null : prev - 1);
  }, []);

  const handleBeforePoiNavigate = useCallback(() => {
    const snapshot: ExploreSnapshot = {
      url: address,
      pois,
      totalCount,
      page: pageRef.current,
      scrollY: window.scrollY,
    };
    sessionStorage.setItem(EXPLORE_SNAPSHOT_KEY, JSON.stringify(snapshot));
    sessionStorage.setItem(EXPLORE_FROM_DETAIL, '1');
  }, [pois, totalCount, address]);

  /** A name picked under the search box opens its place. Back returns to the last search that ran. */
  const openSuggested = (p: POI) => {
    // Keep the list for Back only when it is really the answer to what the address asks.
    if (!loading && !failed && search.trim() === debouncedSearch) handleBeforePoiNavigate();
    navigate(`/POIDetail?id=${p.id}`);
  };

  const activeFilterCount =
    selRegions.length + selCats.length + selDiffs.length +
    (hasWater ? 1 : 0) + (hasShade ? 1 : 0) + (accessible ? 1 : 0);

  let countLabel: string;
  if (cityResult) { countLabel = `${displayedPois.length} אתרים · קרוב ל-${cityResult.name}`; }
  else if (semanticMeta && debouncedSearch) {
    countLabel = semanticMeta.translated
      ? `${displayedPois.length} תוצאות · לפי רלוונטיות · חיפשנו: "${semanticMeta.searchedAs}"`
      : `${displayedPois.length} תוצאות · לפי רלוונטיות`;
  }
  else if (sortByProximity) { countLabel = `${totalCount ?? displayedPois.length} אתרים · ממוינים לפי קרבה`; }
  else { countLabel = `${totalCount ?? displayedPois.length} אתרים · ממוינים לפי דירוג`; }

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <div style={{ background: '#f0f4f3', minHeight: '100vh', paddingBottom: 40, direction: 'rtl' }}>
      {urlCategory && (
        <div style={{ background: 'linear-gradient(135deg, #0d9e6e, #0bba7e)', padding: '10px 16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', direction: 'rtl' }}>
          <button type="button" onClick={() => { setSelCats([]); clearUrlCategory(); }} style={{ background: 'rgba(255,255,255,0.2)', border: 'none', borderRadius: 8, padding: '4px 10px', color: '#fff', fontSize: 12, cursor: 'pointer', fontFamily: 'Heebo, sans-serif' }}>נקה</button>
          <span style={{ color: '#fff', fontSize: 14, fontWeight: 700 }}>קטגוריה: {urlCategory}</span>
        </div>
      )}

      {/* Sticky search + filter bar */}
      <div style={{ position: 'sticky', top: 0, zIndex: 100, background: '#fff', padding: '14px 16px 10px', boxShadow: '0 2px 8px rgba(0,0,0,0.05)' }}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <div style={{ position: 'relative' }}>
            <button type="button" onClick={() => setFilterOpen(true)} aria-label={activeFilterCount > 0 ? `סינון (${activeFilterCount} פעילים)` : 'סינון'} aria-haspopup="dialog" style={{ width: 44, height: 44, borderRadius: 14, border: '2px solid #e2e8f0', background: activeFilterCount > 0 ? '#0d9e6e' : '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={activeFilterCount > 0 ? '#fff' : '#64748b'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="4" y1="21" x2="4" y2="14" /><line x1="4" y1="10" x2="4" y2="3" /><line x1="12" y1="21" x2="12" y2="12" /><line x1="12" y1="8" x2="12" y2="3" /><line x1="20" y1="21" x2="20" y2="16" /><line x1="20" y1="12" x2="20" y2="3" /><line x1="1" y1="14" x2="7" y2="14" /><line x1="9" y1="8" x2="15" y2="8" /><line x1="17" y1="16" x2="23" y2="16" /></svg>
            </button>
            {activeFilterCount > 0 && <div style={{ position: 'absolute', top: -6, right: -6, width: 20, height: 20, borderRadius: '50%', background: '#ef4444', color: '#fff', fontSize: 11, fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{activeFilterCount}</div>}
          </div>

          <button onClick={() => navigate('/ContributePOI')}
            style={{ width: 44, height: 44, borderRadius: 14, border: 'none', background: 'linear-gradient(135deg, #0d9e6e, #0bba7e)', color: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, boxShadow: '0 4px 10px rgba(13,158,110,0.2)' }} title="הוסף אתר חדש">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>
          </button>

          <PlaceSearchBox value={search} onChange={setSearch} onPick={openSuggested} region={selRegions[0]}
            placeholder='נסו: "מעיין מוצל לילדים ליד ירושלים"'
            label="חיפוש אתרים — אפשר לכתוב בחופשיות, בעברית או באנגלית"
            boxStyle={{ flex: 1, minWidth: 0, background: '#f8fafc', borderRadius: 14, padding: '10px 14px', display: 'flex', alignItems: 'center', gap: 8, border: '2px solid #e2e8f0' }}
            inputStyle={{ flex: 1, minWidth: 0, border: 'none', background: 'transparent', outline: 'none', fontSize: 15, fontFamily: 'Heebo, sans-serif', textAlign: 'right', color: '#1a2e2a' }}
            after={search
              ? <button type="button" onClick={() => setSearch('')} aria-label="נקה חיפוש" style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0, display: 'flex', alignItems: 'center' }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
              </button>
              : <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" /></svg>
            } />
        </div>

        {/* Status badges */}
        <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          {citySearching && search.trim() && (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: '#fefce8', color: '#ca8a04', borderRadius: 16, padding: '4px 12px', fontSize: 12, fontWeight: 700, border: '1.5px solid #fde68a' }}>מחפש יישוב...</span>
          )}
          {cityResult && search.trim() && !citySearching && (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: '#eff6ff', color: '#2563eb', borderRadius: 16, padding: '4px 12px', fontSize: 12, fontWeight: 700, border: '1.5px solid #bfdbfe' }}>
              <span>אתרים קרוב ל-{cityResult.name}</span>
              <button onClick={() => setSearch('')} aria-label="נקה חיפוש עיר" style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#2563eb', padding: 0, display: 'flex', alignItems: 'center' }}>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
              </button>
            </span>
          )}
          {sortByProximity && (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: '#f0fdf8', color: '#0d9e6e', borderRadius: 16, padding: '4px 12px', fontSize: 12, fontWeight: 700, border: '1.5px solid #0d9e6e' }}>
              <span>מיון לפי קרבה</span>
              <button onClick={handleProximityToggle} aria-label="הסר מיון לפי קרבה" style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#0d9e6e', padding: 0, display: 'flex', alignItems: 'center' }}>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
              </button>
            </span>
          )}
          {geoError && <span style={{ fontSize: 12, color: '#ef4444', fontWeight: 600, background: '#fef2f2', borderRadius: 16, padding: '4px 12px', border: '1.5px solid #fca5a5' }}><Glyph e="⚠️" /> {geoError}</span>}
          {selCats.map(c => (
            <span key={c} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: '#f0fdf8', color: '#0d9e6e', borderRadius: 16, padding: '4px 12px', fontSize: 12, fontWeight: 700, border: '1.5px solid #0d9e6e' }}>
              <span>{c}</span>
              <button onClick={() => setSelCats(prev => prev.filter(x => x !== c))} aria-label={`הסר קטגוריה ${c}`} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#0d9e6e', padding: 0, display: 'flex', alignItems: 'center' }}>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
              </button>
            </span>
          ))}
        </div>
      </div>
      {/* Count bar */}
      <div style={{ padding: '14px 20px 8px', textAlign: 'right' }}>
        {renderStatusLabel(loading, pois.length, failed, countLabel)}
      </div>

      {/* Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 16, padding: '0 16px 24px' }}>
        {visiblePois.map((poi, index) => {
          const isLast = index === visiblePois.length - 1;
          return (
            <div key={poi.id} ref={isLast ? lastPoiRef : null}>
              <POICard poi={poi} onDelete={handleDeletePoi} onBeforeNavigate={handleBeforePoiNavigate} />
            </div>
          );
        })}
        {hiddenCount > 0 && (
          <button type="button" onClick={() => setSemanticShown(n => n + SEMANTIC_PAGE)}
            style={{ gridColumn: '1 / -1', justifySelf: 'center', background: '#fff', border: '1.5px solid #0d9e6e', color: '#0d9e6e', borderRadius: 12, padding: '10px 22px', fontWeight: 700, fontSize: 14, cursor: 'pointer', fontFamily: 'Heebo, sans-serif' }}>
            הצג עוד ({hiddenCount})
          </button>
        )}
        {!loading && !failed && displayedPois.length === 0 && (
          <div role="status" style={{ textAlign: 'center', padding: '48px 20px', color: '#475569', gridColumn: '1 / -1' }}>
            <div style={{ fontSize: 40, marginBottom: 12 }}><Glyph e="🔍" /></div>
            <div style={{ fontWeight: 800, fontSize: 17, color: '#1a2e2a' }}>
              {cityResult ? `לא נמצאו אתרים בקרבת ${cityResult.name}` : debouncedSearch ? `לא מצאנו אתרים עבור "${debouncedSearch}"` : 'לא נמצאו אתרים שמתאימים לסינון'}
            </div>
            <div style={{ fontSize: 14, marginTop: 6 }}>
              {activeFilterCount > 0 ? 'אפשר לנקות חלק מהמסננים, ' : ''}לבדוק את האיות, או לנסות אחד מאלה:
            </div>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap', marginTop: 14 }}>
              {EMPTY_SUGGESTIONS.map(sug => (
                <button key={sug} type="button" onClick={() => setSearch(sug)}
                  style={{ background: '#fff', border: '1.5px solid #0d9e6e', color: '#0d9e6e', borderRadius: 16, padding: '6px 14px', fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'Heebo, sans-serif' }}>
                  {sug}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {failed && !loading && <LoadError message="לא הצלחנו לטעון את האתרים" onRetry={retry} />}

      {loading && pois.length > 0 && (
        <div style={{ textAlign: 'center', padding: '10px 20px 30px', color: '#0d9e6e', fontWeight: 600 }}>
          טוען עוד אתרים...
        </div>
      )}

      <FilterPanel open={filterOpen} onClose={() => setFilterOpen(false)}
        selectedRegions={selRegions} setSelectedRegions={setSelRegions}
        selectedCategories={selCats} setSelectedCategories={setSelCats}
        selectedDifficulties={selDiffs} setSelectedDifficulties={setSelDiffs}
        hasWater={hasWater} setHasWater={setHasWater}
        hasShade={hasShade} setHasShade={setHasShade}
        accessible={accessible} setAccessible={setAccessible}
        dynamicRegions={regions} dynamicCategories={categories}
        sortByProximity={sortByProximity} handleProximityToggle={handleProximityToggle}
        geoLoading={geoLoading} geoError={geoError}
        onClearUrl={clearUrlCategory}
      />

      <TripBucketFab />
      <TripBucketSheet />
      <AssistantLauncher />
    </div>
  );
}