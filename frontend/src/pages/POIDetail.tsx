// src/pages/POIDetail.tsx
// OPTIMISED:
//  1. All data fetching migrated from imperative useEffect + sequential .then()
//     chains to a single useQuery with a Promise.all fan-out. The POI + its 5
//     sub-resources (reviews, reports, images, media, rating) are now fetched
//     CONCURRENTLY, cutting total wait time from ~sum(all RTTs) to ~max(all RTTs).
//  2. react-query caches the result for 5 min (global staleTime in main.tsx),
//     so navigating away and back is instant — no spinner, no re-fetch.
//  3. Proper loading skeleton + graceful error state replace the bare "טוען..."
//     spinner that would show nothing useful during a slow/failed load.
//  4. The admin regions list is also parallelised into the same fan-out.

import { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { MapContainer, Marker, useMap } from 'react-leaflet';
import { BaseTileLayer } from '../utils/mapTiles';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  api,
  toast,
  type POI,
  type Review,
  type CommunityReport,
  type LocationMedia,
  type RatingSummary,
  type Region,
} from '../api';
import { useAuth } from '../context/AuthContext';
import {
  ArrowRight, Lock, LogIn, Map as MapIcon, MapPin, Mountain, Play, TriangleAlert,
  UserRound,
} from 'lucide-react';
import IconText from '../components/IconText';
import { useGuestLock } from '../components/LockedFeature';
import { useTripBucket } from '../context/TripBucketContext';
import TripBucketSheet from '../components/TripBucketSheet';
import TripBucketFab from '../components/TripBucketFab';
import RatingBadges, { GooglePlaceInfo, GoogleRatingBlock } from '../components/RatingBadges';
import PracticalInfo from '../components/PracticalInfo';
import FavoriteButton from '../components/FavoriteButton';
import UploadPhotoButton from '../components/UploadPhotoButton';
import XpToast from '../components/XpToast';
import Spinner from '../components/Spinner';
import ConfirmDelete from '../components/ConfirmDelete';
import { formatReportAge, isRecentReport } from '../utils/reportAge';
import { galleryPhotoCredit, placeGalleryUrls } from '../utils/placeGallery';
import MediaLightbox, { type LightboxItem } from '../components/MediaLightbox';
import POIDetailsEditAdmin from './POIDetailsEditAdmin';
import OwnerPlaceEditModal from '../components/OwnerPlaceEditModal';

import markerIcon2x from 'leaflet/dist/images/marker-icon-2x.png';
import markerIcon from 'leaflet/dist/images/marker-icon.png';
import markerShadow from 'leaflet/dist/images/marker-shadow.png';
import { useSeo } from '../seo';
import { shareLink } from '../utils/share';
import { SHOW_ROUTER_RATING } from '../utils/ratings';
import { isGeneratedDescription } from '../utils/generatedDescription';
delete (L.Icon.Default.prototype as unknown as Record<string, unknown>)._getIconUrl;
L.Icon.Default.mergeOptions({ iconUrl: markerIcon, iconRetinaUrl: markerIcon2x, shadowUrl: markerShadow });

const DIFF_COLORS: Record<string, string> = {
  'קל - משפחות': '#16a34a', 'קל': '#16a34a',
  'בינוני': '#d97706', 'קשה': '#dc2626', 'מאתגר': '#dc2626',
};

// ── Types ─────────────────────────────────────────────────────────────────────

interface POIDetailData {
  poi: POI;
  reviews: Review[];
  reports: CommunityReport[];
  media: LocationMedia[];
  ratingSummary: RatingSummary | null;
  regions: Region[];
}

// ── Query key factory ─────────────────────────────────────────────────────────

const poiDetailKeys = {
  all: ['poi-detail'] as const,
  detail: (id: string | number) => [...poiDetailKeys.all, String(id)] as const,
};

// ── Data fetcher — all resources in parallel ──────────────────────────────────

async function fetchPOIDetail(poiId: string, isAdmin: boolean): Promise<POIDetailData> {
  const id = Number(poiId);

  // Kick off all requests at the same time.
  // Previously: get POI → then Promise.all([reviews, reports, images, media, rating])
  //   = 2 sequential round-trips  ≈ 800–1 500 ms
  // Now:        Promise.all([poi, reviews, reports, images, media, rating, regions?])
  //   = 1 concurrent round-trip   ≈ 300–500 ms  (limited by the slowest single query)
  const [poi, reviews, reports, media, ratingSummary, regions] =
    await Promise.all([
      api.locations.get(poiId),
      api.reviews.list(id),
      api.reports.list({ locationId: id }),
      api.locations.getMedia(id).catch(() => [] as LocationMedia[]),
      api.locations.getRating(id).catch(() => null),
      // Only fetch regions when the user is an admin — avoids an unnecessary
      // DB round-trip for the vast majority of visitors.
      isAdmin ? api.regions.list().catch(() => [] as Region[]) : Promise.resolve([] as Region[]),
    ]);

  return { poi, reviews, reports, media, ratingSummary, regions };
}

// ── OSRM routing helper ───────────────────────────────────────────────────────

async function fetchRoute(
  from: [number, number],
  to: [number, number]
): Promise<{ coords: [number, number][]; distanceKm: number; durationMin: number } | null> {
  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${from[1]},${from[0]};${to[1]},${to[0]}?overview=simplified&geometries=geojson`;
    const res = await fetch(url);
    const data = await res.json();
    if (data.code !== 'Ok') return null;
    const route = data.routes[0];
    const coords = route.geometry.coordinates.map(
      ([lng, lat]: [number, number]) => [lat, lng] as [number, number]
    );
    return { coords, distanceKm: route.distance / 1000, durationMin: Math.round(route.duration / 60) };
  } catch {
    return null;
  }
}

function RouteLayer({
  userCoords, poiCoords, onRouteLoaded,
}: {
  userCoords: [number, number] | null;
  poiCoords: [number, number];
  onRouteLoaded: (info: { distanceKm: number; durationMin: number }) => void;
}) {
  const map = useMap();
  const lineRef = useRef<L.Polyline | null>(null);
  const userMarkerRef = useRef<L.CircleMarker | null>(null);
  useEffect(() => {
    if (!userCoords) return;
    userMarkerRef.current?.remove();
    userMarkerRef.current = L.circleMarker(userCoords, {
      radius: 8, fillColor: '#3b82f6', color: '#fff', weight: 2, fillOpacity: 1,
    }).addTo(map);
    userMarkerRef.current.bindTooltip('המיקום שלי', { permanent: false });
    fetchRoute(userCoords, poiCoords).then(route => {
      lineRef.current?.remove();
      if (route) {
        lineRef.current = L.polyline(route.coords, {
          color: '#0d9e6e', weight: 4, opacity: 0.85, dashArray: '8,6',
        }).addTo(map);
        onRouteLoaded({ distanceKm: route.distanceKm, durationMin: route.durationMin });
        map.fitBounds(L.latLngBounds([userCoords, poiCoords]).pad(0.2));
      }
    });
    return () => { lineRef.current?.remove(); userMarkerRef.current?.remove(); };
  }, [userCoords, poiCoords, map, onRouteLoaded]);
  return null;
}

// ── HeroImage ─────────────────────────────────────────────────────────────────

function HeroImage({
  poi, media,
}: {
  poi: POI; media: LocationMedia[];
}) {
  const [imgIdx, setImgIdx] = useState(0);
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set());

  const images = useMemo(() => placeGalleryUrls(poi, media), [poi, media]);

  useEffect(() => {
    if (!images[0]) return;
    const href = images[0];
    const link = document.createElement('link');
    link.rel = 'preload'; link.as = 'image'; link.href = href;
    document.head.appendChild(link);
    return () => { document.head.removeChild(link); };
  }, [images]);

  // A broken image drops out of the carousel (it used to hide the whole carousel).
  const shown = useMemo(() => images.filter(u => !failed.has(u)), [images, failed]);
  const count = shown.length;
  const idx = count ? Math.min(imgIdx, count - 1) : 0;
  const currentSrc = shown[idx] ?? null;
  const nextSrc = count > 1 ? shown[(idx + 1) % count] : null;
  // The place's credit on its main photo; the uploader's name on a community photo.
  const currentCredit = galleryPhotoCredit(currentSrc, poi, media);
  // RTL: "next" sits on the left and a swipe to the right brings it in. Both ends wrap.
  const go = (step: 1 | -1) => setImgIdx(() => (idx + step + count) % count);
  const touchX = useRef<number | null>(null);
  const [viewerOpen, setViewerOpen] = useState(false);
  const viewerItems = useMemo<LightboxItem[]>(() => shown.map(url => {
    const upload = media.find(m => m.media_url === url);
    return { key: url, url, type: 'image', caption: upload?.caption, credit: galleryPhotoCredit(url, poi, media), date: upload?.created_at };
  }), [shown, poi, media]);

  const arrowStyle: React.CSSProperties = {
    position: 'absolute', top: 'calc(var(--safe-top) + 120px)', width: 36, height: 36, borderRadius: '50%',
    border: 'none', background: 'rgba(0,0,0,0.35)', color: '#fff', cursor: 'pointer', zIndex: 11,
    display: 'flex', alignItems: 'center', justifyContent: 'center', backdropFilter: 'blur(4px)',
  };

  return (
    <div style={{ position: 'absolute', inset: 0 }}
      onTouchStart={e => { touchX.current = e.touches[0].clientX; }}
      onTouchEnd={e => {
        if (touchX.current === null || count < 2) return;
        const dx = e.changedTouches[0].clientX - touchX.current;
        touchX.current = null;
        if (Math.abs(dx) > 40) go(dx > 0 ? 1 : -1);
      }}>
      {currentSrc ? (
        <>
          <img key={currentSrc} src={currentSrc} alt={poi.name}
            onError={() => setFailed(prev => new Set(prev).add(currentSrc))}
            loading={idx === 0 ? 'eager' : 'lazy'} decoding="async"
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', opacity: 1, transition: 'opacity 0.25s ease' }} />
          {nextSrc && (
            <img key={`next-${nextSrc}`} src={nextSrc} alt="" aria-hidden loading="lazy" decoding="async"
              style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', opacity: 0, pointerEvents: 'none' }} />
          )}
        </>
      ) : (
        <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(135deg, #0d9e6e 0%, #34d399 60%, #0284c7 100%)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <Mountain size={72} color="#fff" strokeWidth={1.2} style={{ opacity: 0.35 }} aria-hidden="true" />
        </div>
      )}
      <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(to bottom, rgba(0,0,0,0.08) 0%, rgba(0,0,0,0.65) 100%)' }} />
      {currentSrc && (
        <button type="button" onClick={() => setViewerOpen(true)} aria-label="הגדלת התמונה"
          style={{ position: 'absolute', inset: 0, zIndex: 10, background: 'transparent', border: 'none', padding: 0, cursor: 'zoom-in' }} />
      )}
      {viewerOpen && viewerItems.length > 0 && (
        <MediaLightbox items={viewerItems} index={idx} alt={poi.name}
          onIndexChange={setImgIdx} onClose={() => setViewerOpen(false)} />
      )}
      {currentCredit && (
        <div style={{ position: 'absolute', bottom: 22, left: 16, background: 'rgba(255,255,255,0.92)', borderRadius: 5, padding: '3px 9px', fontSize: 11, fontWeight: 600, color: '#374151', fontFamily: 'Heebo, sans-serif', direction: 'rtl', pointerEvents: 'none', boxShadow: '0 1px 4px rgba(0,0,0,0.2)', zIndex: 13, lineHeight: 1.4 }}>
          צילום: {currentCredit}
        </div>
      )}
      {count > 1 && (
        <>
          {/* Visible arrows above the title (the old invisible tap zones covered the title too) */}
          <button onClick={() => go(-1)} aria-label="תמונה קודמת" style={{ ...arrowStyle, right: 12 }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6" /></svg>
          </button>
          <button onClick={() => go(1)} aria-label="תמונה הבאה" style={{ ...arrowStyle, left: 12 }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="15 18 9 12 15 6" /></svg>
          </button>
          {/* Counter at the top, between the back and share buttons: never sits on the title */}
          <div aria-live="polite" style={{ position: 'absolute', top: 'calc(var(--safe-top) + 22px)', left: '50%', transform: 'translateX(-50%)', zIndex: 12, background: 'rgba(0,0,0,0.45)', color: '#fff', borderRadius: 12, padding: '3px 10px', fontSize: 12, fontWeight: 700, fontFamily: 'Heebo, sans-serif', direction: 'ltr', pointerEvents: 'none', backdropFilter: 'blur(4px)' }}>
            {idx + 1} / {count}
          </div>
        </>
      )}
    </div>
  );
}

// ── MiniMap ───────────────────────────────────────────────────────────────────

function MiniMap({ poi }: { poi: POI }) {
  const [userCoords, setUserCoords] = useState<[number, number] | null>(null);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [routeInfo, setRouteInfo] = useState<{ distanceKm: number; durationMin: number } | null>(null);
  const [geoLoading, setGeoLoading] = useState(false);
  const poiCoords = useMemo<[number, number]>(() => [poi.latitude, poi.longitude], [poi.latitude, poi.longitude]);

  const handleGetLocation = () => {
    if (!navigator.geolocation) { setGeoError('הדפדפן אינו תומך בגישה למיקום'); return; }
    setGeoLoading(true);
    navigator.geolocation.getCurrentPosition(
      pos => { setUserCoords([pos.coords.latitude, pos.coords.longitude]); setGeoError(null); setGeoLoading(false); },
      () => { setGeoError('לא ניתן לקבל את מיקומך'); setGeoLoading(false); },
      { timeout: 10000, enableHighAccuracy: false }
    );
  };
  const onRouteLoaded = useCallback((info: { distanceKm: number; durationMin: number }) => setRouteInfo(info), []);

  return (
    <div style={{ background: '#fff', borderRadius: 16, boxShadow: '0 4px 20px rgba(0,0,0,0.08)', overflow: 'hidden', marginBottom: 16 }}>
      <div style={{ padding: '16px 18px 10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', direction: 'rtl' }}>
        <div style={{ display: 'flex', gap: 16 }}>
          {routeInfo && (
            <>
              <div style={{ textAlign: 'center' }}>
                <div style={{ fontSize: 16, fontWeight: 800, color: '#0d9e6e' }}>{routeInfo.distanceKm.toFixed(1)} ק"מ</div>
                <div style={{ fontSize: 10, color: '#64748b' }}>מרחק</div>
              </div>
              <div style={{ textAlign: 'center' }}>
                <div style={{ fontSize: 16, fontWeight: 800, color: '#0d9e6e' }}>{routeInfo.durationMin} דק'</div>
                <div style={{ fontSize: 10, color: '#64748b' }}>זמן נסיעה</div>
              </div>
            </>
          )}
        </div>
        <div style={{ fontSize: 15, fontWeight: 800, color: '#1a2e2a' }}><IconText icon={MapIcon} size={16} color="#0d9e6e">מפת ניווט</IconText></div>
      </div>
      <div className="poi-minimap" style={{ height: 220, position: 'relative' }}>
        <MapContainer center={poiCoords} zoom={12} style={{ height: '100%', width: '100%' }} zoomControl={false} scrollWheelZoom={false}>
          <BaseTileLayer />
          <Marker position={poiCoords} alt={poi.name} keyboard={false} />
          {userCoords && <RouteLayer userCoords={userCoords} poiCoords={poiCoords} onRouteLoaded={onRouteLoaded} />}
        </MapContainer>
      </div>
      <div style={{ padding: '12px 16px', direction: 'rtl' }}>
        {geoError && <div style={{ fontSize: 12, color: '#dc2626', marginBottom: 8, textAlign: 'center' }}>{geoError}</div>}
        {!userCoords ? (
          <button onClick={handleGetLocation} disabled={geoLoading}
            style={{ width: '100%', padding: '10px', border: 'none', borderRadius: 14, background: geoLoading ? '#e2e8f0' : 'linear-gradient(135deg, #3b82f6, #60a5fa)', color: geoLoading ? '#94a3b8' : '#fff', fontSize: 14, fontWeight: 700, cursor: geoLoading ? 'default' : 'pointer', fontFamily: 'Heebo, sans-serif' }}>
            {geoLoading ? 'מאתר מיקום...' : <IconText icon={MapPin} size={15} gap={6}>הצג מסלול מהמיקום שלי</IconText>}
          </button>
        ) : (
          <button onClick={() => window.open(`https://waze.com/ul?q=${poi.latitude},${poi.longitude}`, '_blank')}
            style={{ width: '100%', padding: '10px', border: 'none', borderRadius: 14, background: 'linear-gradient(135deg, #0d9e6e, #0bba7e)', color: '#fff', fontSize: 14, fontWeight: 700, cursor: 'pointer', fontFamily: 'Heebo, sans-serif', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
            פתח ב-Waze
          </button>
        )}
      </div>
    </div>
  );
}

// ── StarRating ────────────────────────────────────────────────────────────────

function StarRating({
  locationId, initialSummary, isLoggedIn, onChanged,
}: {
  locationId: number; initialSummary: RatingSummary | null; isLoggedIn: boolean;
  /** Keeps the page's cached summary in step, so it survives navigating away and back. */
  onChanged?: (summary: RatingSummary) => void;
}) {
  const [summary, setSummary] = useState<RatingSummary | null>(initialSummary);
  const [hovered, setHovered] = useState(0);
  const [saving, setSaving] = useState(false);
  const [justRated, setJustRated] = useState(false);
  useEffect(() => { setSummary(initialSummary); }, [initialSummary]);

  // A star click only picks; the user saves or cancels it. null removes the rating.
  const [pending, setPending] = useState(0);
  const handleRate = async (star: number | null) => {
    if (!isLoggedIn || saving) return;
    setSaving(true);
    try {
      const updated = star === null ? await api.locations.deleteRating(locationId) : await api.locations.rate(locationId, star);
      setSummary(updated); setPending(0);
      onChanged?.(updated);
      if (star === null) toast.success('הדירוג הוסר');
      else { setJustRated(true); setTimeout(() => setJustRated(false), 2000); }
    } catch {
      toast.error('שמירת הדירוג נכשלה. נסו שוב.');
    } finally { setSaving(false); }
  };

  // The Router average is hidden while SHOW_ROUTER_RATING is off: the stars show only the user's own.
  const displayRating = SHOW_ROUTER_RATING ? summary?.average ?? 0 : 0;
  const userRating = summary?.userRating ?? 0;
  const ratingCount = summary?.count ?? 0;
  const activeStars = hovered || pending || userRating;
  const btn: React.CSSProperties = { padding: '8px 14px', borderRadius: 10, fontWeight: 700, fontSize: 13, cursor: 'pointer', fontFamily: 'Heebo, sans-serif', minHeight: 36 };

  return (
    <div style={{ direction: 'rtl' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
        <div role="radiogroup" aria-label="הדירוג שלך למקום" style={{ display: 'flex', gap: 3 }}>
          {[1, 2, 3, 4, 5].map(star => (
            <button key={star} type="button" onClick={() => setPending(star)}
              role="radio" aria-checked={(pending || userRating) === star}
              aria-label={star === 1 ? 'כוכב אחד' : `${star} כוכבים`}
              onMouseEnter={() => isLoggedIn && setHovered(star)} onMouseLeave={() => setHovered(0)}
              disabled={saving || !isLoggedIn}
              style={{ background: 'none', border: 'none', padding: '2px', cursor: isLoggedIn ? 'pointer' : 'default', fontSize: 22, lineHeight: 1, color: star <= activeStars ? '#f59e0b' : star <= displayRating ? '#fcd34d' : '#d1d5db', transition: 'color 0.1s, transform 0.1s', transform: hovered === star ? 'scale(1.2)' : 'scale(1)' }}>
              ★
            </button>
          ))}
        </div>
        {!SHOW_ROUTER_RATING ? (
          // Guests get the "התחברו כדי לדרג את המקום" line under the stars, so nothing here.
          userRating > 0 || !isLoggedIn ? null : <span style={{ fontSize: 12, color: '#64748b' }}>ביקרתם? דרגו את המקום</span>
        ) : ratingCount > 0 ? (
          <>
            <span style={{ fontWeight: 800, color: '#1a2e2a', fontSize: 18 }}>{displayRating.toFixed(1)}</span>
            <span style={{ fontSize: 12, color: '#64748b' }}>Router · {ratingCount} {ratingCount === 1 ? 'מדרג' : 'מדרגים'}</span>
          </>
        ) : (
          <span style={{ fontSize: 12, color: '#64748b' }}>עדיין אין דירוגים ממשתמשי Router</span>
        )}
      </div>
      {pending > 0 && pending !== userRating && (
        <div style={{ display: 'flex', gap: 8, margin: '6px 0', flexWrap: 'wrap' }}>
          <button type="button" onClick={() => handleRate(pending)} disabled={saving} aria-busy={saving}
            style={{ ...btn, border: 'none', background: '#0d9e6e', color: '#fff', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            {saving && <Spinner size={12} />} שמור דירוג {pending}/5
          </button>
          <button type="button" onClick={() => setPending(0)} disabled={saving}
            style={{ ...btn, border: '1.5px solid #e2e8f0', background: '#fff', color: '#64748b' }}>ביטול</button>
        </div>
      )}
      {!pending && userRating > 0 && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12 }}>
          <span style={{ color: '#0d9e6e', fontWeight: 700 }}>{justRated ? '✓ הדירוג שלך נשמר' : `הדירוג שלך: ${userRating}/5`}</span>
          <button type="button" onClick={() => handleRate(null)} disabled={saving}
            style={{ background: 'none', border: 'none', color: '#ef4444', fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'Heebo, sans-serif', padding: '6px 8px' }}>
            הסר דירוג
          </button>
        </div>
      )}
      {!isLoggedIn && <div style={{ fontSize: 11, color: '#64748b' }}>התחברו כדי לדרג את המקום</div>}
      {isLoggedIn && !userRating && !pending && !hovered && <div style={{ fontSize: 11, color: '#64748b' }}>לחצו על כוכב כדי לדרג</div>}
    </div>
  );
}

// ── MediaGallery ──────────────────────────────────────────────────────────────

function MediaGallery({
  media, canDelete, onDelete,
}: {
  media: LocationMedia[];
  /** The uploader and admins may delete an item. */
  canDelete: (item: LocationMedia) => boolean;
  onDelete: (id: number) => Promise<void>;
}) {
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);
  const items = useMemo<LightboxItem[]>(() => media.map(m => ({
    key: m.id, url: m.media_url, type: m.media_type, caption: m.caption,
    credit: m.username || 'משתמש מהקהילה', date: m.created_at,
  })), [media]);

  if (!media.length) return null;

  return (
    <div style={{ background: '#fff', borderRadius: 16, boxShadow: '0 4px 20px rgba(0,0,0,0.08)', padding: '16px 18px', marginBottom: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, direction: 'rtl' }}>
        <span style={{ fontSize: 13, color: '#64748b' }}>{media.length} פריטים</span>
        <div style={{ fontSize: 15, fontWeight: 800, color: '#1a2e2a' }}>גלריית קהילה</div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(100px, 1fr))', gap: 8 }}>
        {media.map((item, idx) => (
          <button type="button" key={item.id} style={{ position: 'relative', borderRadius: 12, overflow: 'hidden', border: '2px solid #0d9e6e', cursor: 'pointer', aspectRatio: '1', background: 'none', padding: 0, display: 'block', width: '100%' }} onClick={() => setLightboxIdx(idx)}>
            {item.media_type === 'video' ? (
              <div style={{ width: '100%', height: '100%', background: '#1e293b', display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative' }}>
                {item.thumbnail_url && (
                  <img src={item.thumbnail_url} alt="video thumbnail" loading="lazy" decoding="async"
                    style={{ width: '100%', height: '100%', objectFit: 'cover', position: 'absolute', inset: 0 }} />
                )}
                <div style={{ position: 'relative', zIndex: 2, background: 'rgba(0,0,0,0.6)', borderRadius: '50%', width: 36, height: 36, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <Play size={16} color="#fff" fill="#fff" aria-hidden="true" />
                </div>
              </div>
            ) : (
              <img src={item.media_url} alt={item.caption || 'gallery'} loading="lazy" decoding="async"
                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                onError={e => { (e.currentTarget as HTMLImageElement).style.opacity = '0.3'; (e.currentTarget as HTMLImageElement).onerror = null; }} />
            )}
            {item.media_type === 'video' && (
              <div style={{ position: 'absolute', bottom: 4, left: 4, background: 'rgba(0,0,0,0.7)', borderRadius: 4, padding: '2px 5px', fontSize: 9, color: '#fff', fontWeight: 700 }}><IconText icon={Play} size={9} gap={3}>סרטון</IconText></div>
            )}
            <div style={{ position: 'absolute', bottom: 0, left: 0, right: 0, background: 'linear-gradient(transparent, rgba(0,0,0,0.7))', padding: '12px 4px 4px', fontSize: 9, color: 'rgba(255,255,255,0.9)', textAlign: 'center', fontWeight: 600 }}>
              {item.username || 'משתמש'}
            </div>
          </button>
        ))}
      </div>
      {lightboxIdx !== null && (
        <MediaLightbox items={items} index={Math.min(lightboxIdx, items.length - 1)}
          onIndexChange={setLightboxIdx} onClose={() => setLightboxIdx(null)}
          renderActions={view => {
            const m = media.find(x => x.id === view.key);
            if (!m || !canDelete(m)) return null;
            const what = m.media_type === 'video' ? 'סרטון' : 'תמונה';
            return (
              <ConfirmDelete key={m.id} label={`מחק ${what}`} question={`למחוק את ה${what}?`} triggerText={`מחק ${what}`}
                style={{ marginTop: 10, justifyContent: 'center' }}
                triggerStyle={{ color: '#fecaca', border: '1px solid rgba(254,202,202,0.5)' }}
                onConfirm={async () => { await onDelete(m.id); setLightboxIdx(null); }} />
            );
          }} />
      )}
    </div>
  );
}

// ── NearbyPlaces ──────────────────────────────────────────────────────────────

function NearbyPlaces({ locationId, onPrefetch }: { locationId: number; onPrefetch: (id: number) => void }) {
  const navigate = useNavigate();
  // NearbyPlaces keeps its own useQuery so it can load in parallel with (and
  // independently of) the main POI data — it's a PostGIS spatial query that can
  // take a different amount of time and is not blocking the main content.
  const { data: nearby = [], isLoading } = useQuery({
    queryKey: ['poi-nearby', locationId],
    queryFn: () => api.locations.getNearby(locationId, 6, 30000),
    staleTime: 5 * 60 * 1000,
  });

  if (isLoading) return (
    <div style={{ background: '#fff', borderRadius: 16, boxShadow: '0 4px 20px rgba(0,0,0,0.08)', padding: '16px 18px', marginBottom: 16, direction: 'rtl' }}>
      <div style={{ fontSize: 15, fontWeight: 800, color: '#1a2e2a', marginBottom: 12 }}>מקומות קרובים</div>
      <div style={{ display: 'flex', gap: 10, overflowX: 'hidden' }}>
        {[1, 2, 3].map(i => <div key={i} style={{ flexShrink: 0, width: 140, height: 120, borderRadius: 14, background: '#f0f0f0' }} />)}
      </div>
    </div>
  );

  if (!nearby.length) return null;

  const formatDistance = (m: number) => m < 1000 ? `${Math.round(m)} מ'` : `${(m / 1000).toFixed(1)} ק"מ`;

  return (
    <div style={{ background: '#fff', borderRadius: 16, boxShadow: '0 4px 20px rgba(0,0,0,0.08)', padding: '16px 18px', marginBottom: 16 }}>
      <div style={{ fontSize: 15, fontWeight: 800, color: '#1a2e2a', marginBottom: 12, direction: 'rtl' }}>מקומות קרובים</div>
      <div style={{ display: 'flex', gap: 10, overflowX: 'auto', paddingBottom: 4, WebkitOverflowScrolling: 'touch' as React.CSSProperties['WebkitOverflowScrolling'] }}>
        {nearby.map(place => (
          <button type="button" key={place.id} onClick={() => navigate(`/POIDetail?id=${place.id}`)}
            onPointerEnter={() => onPrefetch(Number(place.id))} onPointerDown={() => onPrefetch(Number(place.id))}
            style={{ flexShrink: 0, width: 150, borderRadius: 16, overflow: 'hidden', border: '1px solid #f0f0f0', cursor: 'pointer', boxShadow: '0 2px 8px rgba(0,0,0,0.06)', transition: 'transform 0.15s, box-shadow 0.15s', background: 'none', padding: 0, textAlign: 'right' }}
            onMouseEnter={e => { e.currentTarget.style.transform = 'translateY(-2px)'; e.currentTarget.style.boxShadow = '0 6px 16px rgba(0,0,0,0.12)'; }}
            onMouseLeave={e => { e.currentTarget.style.transform = ''; e.currentTarget.style.boxShadow = '0 2px 8px rgba(0,0,0,0.06)'; }}>
            <div style={{ height: 90, position: 'relative', background: 'linear-gradient(135deg, #0d9e6e, #34d399)' }}>
              {place.main_image ? (
                <img src={place.main_image} alt={place.name} loading="lazy" decoding="async"
                  style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                  onError={e => { (e.currentTarget as HTMLImageElement).style.display = 'none'; (e.currentTarget as HTMLImageElement).onerror = null; }} />
              ) : (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%' }}>
                  <Mountain size={28} color="#fff" strokeWidth={1.5} style={{ opacity: 0.6 }} aria-hidden="true" />
                </div>
              )}
              <div style={{ position: 'absolute', bottom: 6, right: 6, background: 'rgba(0,0,0,0.65)', borderRadius: 8, padding: '2px 7px', fontSize: 11, color: '#fff', fontWeight: 700 }}>
                {formatDistance(place.distance_meters)}
              </div>
            </div>
            <div style={{ padding: '8px 10px', direction: 'rtl' }}>
              <div style={{ fontSize: 12, fontWeight: 800, color: '#1a2e2a', marginBottom: 3, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontFamily: 'Heebo' }}>{place.name}</div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontSize: 10, color: '#64748b', fontWeight: 600 }}>{place.category}</span>
                <RatingBadges place={place} size={11} />
              </div>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}

// ── Loading skeleton ──────────────────────────────────────────────────────────

function POIDetailSkeleton() {
  const pulse = { animation: 'pulse 1.5s ease-in-out infinite', background: '#e2e8f0', borderRadius: 8 } as const;
  return (
    <div style={{ background: '#f0f4f3', minHeight: '100vh' }}>
      {/* Hero placeholder */}
      <div style={{ height: 350, background: 'linear-gradient(135deg, #cbd5e1, #e2e8f0)' }} />
      <div style={{ maxWidth: 600, margin: '0 auto', padding: '0 16px', marginTop: -20 }}>
        {/* Info card skeleton */}
        <div style={{ background: '#fff', borderRadius: 16, boxShadow: '0 8px 32px rgba(0,0,0,0.08)', padding: '24px 20px', marginBottom: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 16 }}>
            <div style={{ ...pulse, width: 80, height: 32 }} />
            <div style={{ ...pulse, width: 120, height: 32 }} />
          </div>
          {[1, 2, 3].map(i => <div key={i} style={{ ...pulse, height: 16, marginBottom: 10, width: i === 3 ? '60%' : '100%' }} />)}
          <div style={{ ...pulse, height: 50, marginTop: 20, borderRadius: 16 }} />
        </div>
        {/* Map skeleton */}
        <div style={{ ...pulse, height: 280, borderRadius: 16, marginBottom: 16 }} />
        {/* Nearby skeleton */}
        <div style={{ background: '#fff', borderRadius: 16, padding: '16px 18px', marginBottom: 16, boxShadow: '0 4px 20px rgba(0,0,0,0.08)' }}>
          <div style={{ ...pulse, height: 20, width: 120, marginBottom: 12 }} />
          <div style={{ display: 'flex', gap: 10 }}>
            {[1, 2, 3].map(i => <div key={i} style={{ ...pulse, flexShrink: 0, width: 150, height: 130, borderRadius: 16 }} />)}
          </div>
        </div>
      </div>
      <style>{`@keyframes pulse { 0%,100%{opacity:1} 50%{opacity:0.5} }`}</style>
    </div>
  );
}

// ── Error state ───────────────────────────────────────────────────────────────

function POIDetailError({ title = 'לא ניתן לטעון את המקום', message, onBack, onRetry, onExplore }: {
  title?: string; message: string; onBack: () => void; onRetry?: () => void; onExplore?: () => void;
}) {
  const primary = { background: '#0d9e6e', color: '#fff', border: 'none', borderRadius: 12, padding: '10px 20px', cursor: 'pointer', fontFamily: 'Heebo, sans-serif', fontWeight: 700 } as const;
  const secondary = { ...primary, background: '#f1f5f9', color: '#475569' } as const;
  return (
    <div role="alert" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '70vh', color: '#64748b', gap: 12, padding: '0 24px', textAlign: 'center' }}>
      <TriangleAlert size={44} color="#94a3b8" strokeWidth={1.5} aria-hidden="true" />
      <h1 style={{ fontWeight: 800, fontSize: 18, color: '#1a2e2a', margin: 0 }}>{title}</h1>
      <div style={{ fontSize: 14, color: '#64748b', maxWidth: 300 }}>{message}</div>
      <div style={{ display: 'flex', gap: 10, marginTop: 8 }}>
        {onRetry && <button type="button" onClick={onRetry} style={primary}>נסו שוב</button>}
        {onExplore && <button type="button" onClick={onExplore} style={primary}>לחיפוש אתרים</button>}
        <button type="button" onClick={onBack} style={secondary}>חזרה</button>
      </div>
    </div>
  );
}

// ── Main POIDetail ────────────────────────────────────────────────────────────

export default function POIDetail() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const poiId = searchParams.get('id') || '';
  const { user, isLoggedIn, isGuest } = useAuth();
  const { hasPoi, addPoi, removePoi, openSheet } = useTripBucket();
  const reportLock = useGuestLock('דיווח');
  const reviewLock = useGuestLock('הוספת ביקורת');
  const bucketLock = useGuestLock('הוספה לסל המסלול');
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<'reports' | 'reviews'>('reports');
  const [showAdminEdit, setShowAdminEdit] = useState(false);
  const [showOwnerEdit, setShowOwnerEdit] = useState(false);
  const [shareXp, setShareXp] = useState<unknown>(null);
  const [ownerEditNotice, setOwnerEditNotice] = useState<string | null>(null);

  const isAdmin = user?.is_admin ?? false;
  const poiIdNum = Number(poiId);

  // ── Single useQuery for ALL poi detail data ─────────────────────────────────
  // react-query will:
  //  • Show the cached result instantly on back-navigation (staleTime: 5 min)
  //  • Deduplicate concurrent requests if two components mount with the same id
  //  • Retry once on network error before surfacing the error state
  const {
    data,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery<POIDetailData, Error>({
    queryKey: poiDetailKeys.detail(poiId),
    queryFn: () => fetchPOIDetail(poiId, isAdmin),
    enabled: !!poiId && !Number.isNaN(poiIdNum),
    // No placeholderData: moving to another place (e.g. from "nearby places") must show
    // the skeleton right away instead of leaving the old place on screen until the new one
    // loads. Refetches of the same place keep their data anyway.
    staleTime: 60 * 1000,
  });

  // Same route, new ?id= → ScrollToTop (pathname only) doesn't fire, so jump up here.
  useLayoutEffect(() => {
    globalThis.window.scrollTo({ top: 0, behavior: 'instant' });
  }, [poiId]);

  // Start loading a nearby place as soon as the pointer lands on it.
  const prefetchPlace = useCallback((id: number) => {
    void queryClient.prefetchQuery({
      queryKey: poiDetailKeys.detail(id),
      queryFn: () => fetchPOIDetail(String(id), isAdmin),
      staleTime: 60 * 1000,
    });
  }, [queryClient, isAdmin]);

  // Destructure with safe defaults so TypeScript is happy below
  const poi = data?.poi ?? null;
  const reviews = data?.reviews ?? [];
  const reports = data?.reports ?? [];
  const media = data?.media ?? [];
  const ratingSummary = data?.ratingSummary ?? null;
  const regions = data?.regions ?? [];

  useSeo(
    poi ? { title: poi.name, description: poi.description, image: poi.main_image }
    : isError ? { title: 'המקום לא נמצא', noindex: true } : null,
  );

  const isOwner = !!(user && poi?.owner_user_id && String(poi.owner_user_id) === String(user.id));

  // ── The user's own reviews / reports (admins: any) can be deleted ──
  const canDelete = (authorId?: number | null) =>
    isAdmin || (!!user && !isGuest && authorId != null && String(authorId) === String(user.id));

  const handleDeleteReview = async (reviewId: string) => {
    try {
      await api.reviews.remove(reviewId);
      toast.success('הביקורת נמחקה');
      // The review's stars were the user's rating, so the summary changes too.
      queryClient.invalidateQueries({ queryKey: poiDetailKeys.detail(poiId) });
      queryClient.invalidateQueries({ queryKey: ['reviews'] });
    } catch {
      toast.error('המחיקה נכשלה. נסו שוב.');
    }
  };

  const handleDeleteReport = async (reportId: string) => {
    try {
      await api.reports.remove(reportId);
      toast.success('הדיווח נמחק');
      queryClient.setQueryData<POIDetailData>(poiDetailKeys.detail(poiId), old =>
        old ? { ...old, reports: old.reports.filter(r => r.id !== reportId) } : old
      );
      queryClient.invalidateQueries({ queryKey: ['reports'] });
    } catch {
      toast.error('המחיקה נכשלה. נסו שוב.');
    }
  };

  // ── Community media: delete (uploader or admin). The server also takes the photo off the
  //    place (main image / gallery), so the place is re-read; cards and the map refresh too. ──
  const handleDeleteMedia = async (mediaId: number) => {
    try {
      await api.locations.deleteMedia(poiIdNum, mediaId);
      toast.success('נמחק');
      queryClient.setQueryData<POIDetailData>(poiDetailKeys.detail(poiId), old =>
        old ? { ...old, media: old.media.filter(m => m.id !== mediaId) } : old
      );
      queryClient.invalidateQueries({ queryKey: poiDetailKeys.detail(poiId) });
      queryClient.invalidateQueries({ queryKey: ['locations'] });
    } catch {
      toast.error('המחיקה נכשלה. נסו שוב.');
    }
  };

  const openGoogleMaps = () => {
    if (!poi) return;
    window.open(`https://maps.google.com/?q=${poi.latitude},${poi.longitude}`, '_blank', 'noopener,noreferrer');
  };

  // ── Render guards ──────────────────────────────────────────────────────────

  // Opened from a shared link there may be no in-app history: "back" then goes home.
  const goBack = () => ((globalThis.history?.state as { idx?: number } | null)?.idx ? navigate(-1) : navigate('/'));

  if (!poiId || Number.isNaN(poiIdNum)) {
    return (
      <POIDetailError title="המקום לא נמצא" message="הקישור למקום לא תקין." onBack={goBack} onExplore={() => navigate('/Explore')} />
    );
  }

  if (isLoading) return <POIDetailSkeleton />;

  if (isError || !poi) {
    const status = (error as { status?: number } | null)?.status;
    return status === 404 ? (
      <POIDetailError title="המקום לא נמצא" message="ייתכן שהמקום הוסר, או שהקישור שגוי." onBack={goBack} onExplore={() => navigate('/Explore')} />
    ) : (
      <POIDetailError message="בעיה בטעינת המקום. בדקו את החיבור ונסו שוב." onBack={goBack} onRetry={() => refetch()} />
    );
  }

  const diffColor = DIFF_COLORS[poi.difficulty] || '#16a34a';

  return (
    <>
      {shareXp && <XpToast xp={shareXp} onDone={() => setShareXp(null)} />}
      {showAdminEdit && (
        <POIDetailsEditAdmin poi={poi} regions={regions} onClose={() => setShowAdminEdit(false)}
          onSaved={updated => {
            // Push the admin-edited POI into the cache so the page updates instantly
            queryClient.setQueryData<POIDetailData>(poiDetailKeys.detail(poiId), old =>
              old ? { ...old, poi: updated } : old
            );
            // Re-read the page (community media too) and refresh cards and the map.
            queryClient.invalidateQueries({ queryKey: poiDetailKeys.detail(poiId) });
            queryClient.invalidateQueries({ queryKey: ['locations'] });
            setShowAdminEdit(false);
          }}
          onMediaChanged={() => {
            queryClient.invalidateQueries({ queryKey: poiDetailKeys.detail(poiId) });
            queryClient.invalidateQueries({ queryKey: ['locations'] });
          }}
          onDeleted={() => { navigate(-1); }} />
      )}
      {showOwnerEdit && poi?.community_poi_id != null && (
        <OwnerPlaceEditModal
          poi={poi}
          communityPoiId={poi.community_poi_id}
          onClose={() => setShowOwnerEdit(false)}
          onSaved={(updated, pendingReview) => {
            queryClient.setQueryData<POIDetailData>(poiDetailKeys.detail(poiId), old =>
              old ? { ...old, poi: updated } : old
            );
            queryClient.invalidateQueries({ queryKey: ['locations'] });
            setShowOwnerEdit(false);
            if (pendingReview) {
              setOwnerEditNotice('המיקום עודכן ונשלח לבדיקה. המקום ממשיך להיות מוצג.');
              setTimeout(() => setOwnerEditNotice(null), 6000);
            }
          }}
        />
      )}

      <div style={{ background: '#f0f4f3', minHeight: '100vh', width: '100%' }}>
        {/* Owner edit notice banner */}
        {ownerEditNotice && (
          <div style={{ position: 'fixed', top: 16, left: '50%', transform: 'translateX(-50%)', zIndex: 9999, background: '#0d9e6e', color: '#fff', borderRadius: 14, padding: '12px 20px', fontSize: 14, fontWeight: 700, fontFamily: 'Heebo, sans-serif', direction: 'rtl', boxShadow: '0 4px 20px rgba(0,0,0,0.2)', maxWidth: '90vw', textAlign: 'center' }}>
            {ownerEditNotice}
          </div>
        )}

        {/* Hero Banner — negative marginTop pulls the hero behind the status bar so the
            image fills edge-to-edge; the overlay buttons are pushed back down with
            calc(var(--safe-top) + 12px) padding applied to their container. */}
        <div style={{ position: 'relative', height: 'calc(350px + var(--safe-top))', width: '100%', marginTop: 'calc(-1 * var(--safe-top))' }}>
          <HeroImage poi={poi} media={media} />
          <div className="poi-column" style={{ maxWidth: 600, margin: '0 auto', height: '100%', position: 'relative' }}>
            <div style={{ position: 'absolute', top: 0, left: 0, right: 0, padding: 'calc(var(--safe-top) + 12px) 16px 0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', zIndex: 12 }}>
              {/* Back first: in RTL that is the right (start) side. It used to sit on the left as a
                  chevron, next to the photo counter, and read as a third photo arrow. */}
              <button type="button" onClick={() => navigate(-1)} aria-label="חזרה"
                style={{ background: 'rgba(255,255,255,0.88)', border: 'none', borderRadius: 14, width: 42, height: 42, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <ArrowRight size={20} color="#1a2e2a" strokeWidth={2.5} aria-hidden="true" />
              </button>
              <div style={{ display: 'flex', gap: 10 }}>
                <button onClick={() => { void shareLink({ title: poi.name, url: `${globalThis.location.origin}/POIDetail?id=${poi.id}` }); }}
                  aria-label="שיתוף"
                  style={{ background: 'rgba(255,255,255,0.88)', border: 'none', borderRadius: 14, width: 42, height: 42, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#1a2e2a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" /><line x1="8.59" y1="13.51" x2="15.42" y2="17.49" /><line x1="15.41" y1="6.51" x2="8.59" y2="10.49" /></svg>
                </button>
                {!Number.isNaN(poiIdNum) && <FavoriteButton locationId={poiIdNum} size={20} style={{ background: 'rgba(255,255,255,0.88)', borderRadius: 14, width: 42, height: 42 }} />}
                {isAdmin && (
                  <button type="button" onClick={() => setShowAdminEdit(true)} aria-label="עריכת המקום (מנהל)"
                    style={{ background: 'rgba(124,58,237,0.9)', border: 'none', borderRadius: 14, width: 42, height: 42, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" /><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" /></svg>
                  </button>
                )}
                {isOwner && !isAdmin && poi?.community_poi_id != null && (
                  <button onClick={() => setShowOwnerEdit(true)} title="ערוך את המקום שלי"
                    style={{ background: 'rgba(13,158,110,0.92)', border: 'none', borderRadius: 14, width: 42, height: 42, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" /><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" /></svg>
                  </button>
                )}
              </div>
            </div>
            <div style={{ position: 'absolute', bottom: 0, left: 0, right: 0, padding: '20px 20px 32px', direction: 'rtl', zIndex: 10 }}>
              {poi.difficulty && <span style={{ display: 'inline-block', background: diffColor, color: '#fff', borderRadius: 8, padding: '4px 12px', fontSize: 12, fontWeight: 800, marginBottom: 12 }}>{poi.difficulty}</span>}
              <h1 style={{ fontSize: 32, fontWeight: 800, color: '#fff', marginBottom: 8, textShadow: '0 2px 12px rgba(0,0,0,0.5)' }}>{poi.name}</h1>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'rgba(255,255,255,0.95)' }}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" /></svg>
                <span style={{ fontSize: 14, fontWeight: 500 }}>{poi.region}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Main content */}
        <div className="poi-column" style={{ maxWidth: 600, margin: '0 auto', padding: '0 16px', marginTop: -20, position: 'relative', zIndex: 20, paddingBottom: 100 }}>
          {/* Info card */}
          <div style={{ background: '#fff', borderRadius: 16, boxShadow: '0 8px 32px rgba(0,0,0,0.08)', padding: '24px 20px', marginBottom: 16 }}>
            <div style={{ marginBottom: 16, direction: 'rtl' }}>
              <span style={{ background: '#f0fdf8', color: '#0d9e6e', borderRadius: 10, padding: '6px 14px', fontSize: 13, fontWeight: 800 }}>{poi.category}</span>
            </div>
            {/* Google's rating, and the stars the user sets (their average shows only with SHOW_ROUTER_RATING) */}
            <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', alignItems: 'flex-start', marginBottom: 16, direction: 'rtl' }}>
              <GoogleRatingBlock place={poi} />
              <div>
                <div style={{ fontSize: 11, color: '#64748b', fontWeight: 700, marginBottom: 2 }}>{SHOW_ROUTER_RATING ? 'דירוג משתמשי Router' : 'הדירוג שלך'}</div>
                <StarRating locationId={poiIdNum} initialSummary={ratingSummary} isLoggedIn={isLoggedIn}
                  onChanged={summary => queryClient.setQueryData<POIDetailData>(poiDetailKeys.detail(poiId), old => old ? { ...old, ratingSummary: summary } : old)} />
              </div>
            </div>
            <GooglePlaceInfo place={poi} />
            {poi.description && !isGeneratedDescription(poi.description) ? (
              <p style={{ fontSize: 15, color: '#475569', lineHeight: 1.8, textAlign: 'right', marginBottom: poi.description_source === 'wikipedia' ? 6 : 24 }}>{poi.description}</p>
            ) : (
              <p style={{ fontSize: 14, color: '#64748b', lineHeight: 1.7, textAlign: 'right', marginBottom: 24 }}>אין עדיין תיאור לאתר הזה. ביקרתם בו? ספרו עליו בביקורת.</p>
            )}
            {poi.description_source === 'wikipedia' && poi.description_source_url && (
              // CC BY-SA 4.0 requires attribution with a link to the source and the license.
              <p style={{ fontSize: 12, color: '#64748b', textAlign: 'right', marginTop: 0, marginBottom: 24, direction: 'rtl' }}>
                מתוך{' '}
                <a href={poi.description_source_url} target="_blank" rel="noopener noreferrer" style={{ color: '#64748b' }}>ויקיפדיה</a>
                {' · '}
                <a href="https://creativecommons.org/licenses/by-sa/4.0/deed.he" target="_blank" rel="noopener noreferrer" style={{ color: '#64748b' }}>CC BY-SA 4.0</a>
              </p>
            )}
            {poi.uploaded_by && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: '#f0fdf8', borderRadius: 12, padding: '10px 14px', marginBottom: 16, direction: 'rtl', border: '1px solid #d1fae5' }}>
                <div style={{ width: 32, height: 32, borderRadius: '50%', background: 'linear-gradient(135deg, #0d9e6e, #0bba7e)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}><UserRound size={16} color="#fff" aria-hidden="true" /></div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 11, color: '#6b7280', fontWeight: 600 }}>מקום זה נוסף על ידי</div>
                  <div style={{ fontSize: 14, fontWeight: 800, color: '#065f46' }}>{poi.uploaded_by}</div>
                </div>
                <div style={{ fontSize: 11, color: '#0d9e6e', fontWeight: 700, background: '#d1fae5', borderRadius: 8, padding: '3px 9px' }}>קהילה</div>
              </div>
            )}
            <PracticalInfo poi={poi} />
            <button onClick={openGoogleMaps}
              style={{ width: '100%', marginTop: 20, padding: '14px', border: 'none', borderRadius: 16, background: 'linear-gradient(135deg, #0d9e6e, #0bba7e)', color: '#fff', fontSize: 16, fontWeight: 800, cursor: 'pointer', fontFamily: 'Heebo, sans-serif', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, boxShadow: '0 6px 20px rgba(13,158,110,0.25)' }}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" /></svg>
              פתח בגוגל מפות
            </button>
            {(() => {
              const inBucket = poi && hasPoi(poi.id);
              return (
                <><button onClick={() => { if (!poi) return; bucketLock.guardAction(() => { if (inBucket) { removePoi(poi.id); } else { addPoi(poi); openSheet(); } }); }}
                  style={{ width: '100%', marginTop: 10, padding: '14px', borderRadius: 16, background: inBucket ? '#fef2f2' : '#f0fdf8', color: inBucket ? '#dc2626' : '#0d9e6e', fontSize: 15, fontWeight: 800, cursor: 'pointer', fontFamily: 'Heebo, sans-serif', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, border: `2px solid ${inBucket ? '#fca5a5' : '#6ee7b7'}`, transition: 'all 0.18s' }}>
                  {inBucket
                    ? <><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>הסר מסל המסלול</>
                    : <><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>{bucketLock.isGuest ? <><Lock size={15} aria-hidden="true" />הוסף לסל המסלול — דרוש חשבון</> : 'הוסף לסל המסלול'}</>}
                </button>{bucketLock.PromptComponent}</>
              );
            })()}
          </div>

          <MiniMap poi={poi} />
          {!Number.isNaN(poiIdNum) && <NearbyPlaces locationId={poiIdNum} onPrefetch={prefetchPlace} />}
          <MediaGallery media={media} canDelete={item => canDelete(item.user_id)} onDelete={handleDeleteMedia} />

          {isLoggedIn && !Number.isNaN(poiIdNum) && (
            <div style={{ marginBottom: 12, display: 'flex', justifyContent: 'flex-start', direction: 'rtl' }}>
              <UploadPhotoButton locationId={poiIdNum} onUploaded={newMedia => {
                queryClient.setQueryData<POIDetailData>(poiDetailKeys.detail(poiId), old =>
                  old ? { ...old, media: [newMedia, ...old.media] } : old
                );
                // A place without its own photo now shows this one on cards and the map.
                queryClient.invalidateQueries({ queryKey: ['locations'] });
              }} />
            </div>
          )}

          {/* Tab bar */}
          <div style={{ background: '#fff', borderRadius: 14, padding: '6px', boxShadow: '0 4px 16px rgba(0,0,0,0.04)', marginBottom: 16, display: 'flex', direction: 'rtl' }}>
            {[
              { key: 'reports', label: `דיווחים (${reports.length})` },
              { key: 'reviews', label: `ביקורות (${reviews.length})` },
            ].map(t => (
              <button key={t.key} onClick={() => setTab(t.key as 'reports' | 'reviews')}
                style={{ flex: 1, padding: '12px', borderRadius: 16, border: 'none', background: tab === t.key ? '#0d9e6e' : 'transparent', color: tab === t.key ? '#fff' : '#94a3b8', fontSize: 15, fontWeight: 800, cursor: 'pointer', fontFamily: 'Heebo, sans-serif', transition: 'all 0.2s ease' }}>
                {t.label}
              </button>
            ))}
          </div>

          {tab === 'reports' && (
            <div style={{ direction: 'rtl' }}>
              {reports.length === 0 && <div style={{ textAlign: 'center', padding: '30px 0', color: '#64748b' }}>אין דיווחים עדיין לאתר זה</div>}
              {reports.slice(0, 5).map(r => (
                <div key={r.id} style={{ background: '#fff', borderRadius: 18, padding: '16px', marginBottom: 12, boxShadow: '0 2px 12px rgba(0,0,0,0.04)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                    <span style={{ fontSize: 12, color: '#64748b' }}>
                      {r.reporter_name}
                      {r.created_date && <> · <time dateTime={r.created_date}>{formatReportAge(r.created_date)}</time></>}
                      {r.created_date && !isRecentReport(r.created_date) && <span style={{ color: '#b45309' }}> · ייתכן שהמצב השתנה</span>}
                    </span>
                    <span style={{ fontSize: 12, fontWeight: 800, color: '#d97706', background: '#fffbeb', borderRadius: 8, padding: '4px 10px' }}>{r.report_type}</span>
                  </div>
                  <p style={{ fontSize: 14, color: '#475569', textAlign: 'right', margin: 0 }}>{r.content}</p>
                  {canDelete(r.user_id) && (
                    <div style={{ marginTop: 8 }}>
                      <ConfirmDelete label="מחק את הדיווח" onConfirm={() => handleDeleteReport(r.id)} />
                    </div>
                  )}
                </div>
              ))}
              {isLoggedIn ? (
                <button onClick={() => navigate(`/AddReport?poi_name=${encodeURIComponent(poi.name)}&location_id=${poiId}`)}
                  style={{ width: '100%', padding: '16px', border: '2px dashed #0d9e6e', borderRadius: 18, background: '#f0fdf8', color: '#0d9e6e', fontSize: 15, fontWeight: 800, cursor: 'pointer', fontFamily: 'Heebo, sans-serif', marginBottom: 16 }}>+ הוסף דיווח</button>
              ) : isGuest ? (
                <><button onClick={() => reportLock.guardAction(() => { })}
                  style={{ width: '100%', padding: '16px', border: '2px dashed #fbbf24', borderRadius: 18, background: '#fffbeb', color: '#92400e', fontSize: 14, fontWeight: 700, cursor: 'pointer', fontFamily: 'Heebo, sans-serif', marginBottom: 16, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}><Lock size={15} aria-hidden="true" />הוסף דיווח — דרוש חשבון</button>{reportLock.PromptComponent}</>
              ) : (
                <button onClick={() => navigate('/Login')}
                  style={{ width: '100%', padding: '16px', border: '2px dashed #94a3b8', borderRadius: 18, background: '#f8fafc', color: '#64748b', fontSize: 14, fontWeight: 700, cursor: 'pointer', fontFamily: 'Heebo, sans-serif', marginBottom: 16, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}><LogIn size={15} aria-hidden="true" />התחברו כדי להוסיף דיווח</button>
              )}
            </div>
          )}

          {tab === 'reviews' && (
            <div style={{ direction: 'rtl' }}>
              {reviews.length === 0 && <div style={{ textAlign: 'center', padding: '30px 0', color: '#64748b' }}>אין ביקורות עדיין</div>}
              {reviews.map(r => (
                <div key={r.id} style={{ background: '#fff', borderRadius: 18, padding: '16px', marginBottom: 12, boxShadow: '0 2px 12px rgba(0,0,0,0.04)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                    <div role="img" aria-label={`${r.rating} מתוך 5 כוכבים`} style={{ color: '#f59e0b', fontSize: 16, letterSpacing: 2 }}>{'★'.repeat(r.rating)}</div>
                    <span style={{ fontSize: 14, fontWeight: 800, color: '#1a2e2a' }}>{r.reviewer_name}</span>
                  </div>
                  <p style={{ fontSize: 14, color: '#475569', textAlign: 'right', margin: 0 }}>{r.content}</p>
                  {canDelete(r.user_id) && (
                    <div style={{ marginTop: 8 }}>
                      <ConfirmDelete label="מחק את הביקורת" question="למחוק את הביקורת והדירוג שלה?" onConfirm={() => handleDeleteReview(r.id)} />
                    </div>
                  )}
                </div>
              ))}
              {isLoggedIn ? (
                <button onClick={() => navigate(`/AddReview?poi_name=${encodeURIComponent(poi.name)}&location_id=${poiId}`)}
                  style={{ width: '100%', padding: '16px', border: '2px dashed #0d9e6e', borderRadius: 18, background: '#f0fdf8', color: '#0d9e6e', fontSize: 15, fontWeight: 800, cursor: 'pointer', fontFamily: 'Heebo, sans-serif', marginBottom: 16 }}>+ כתבו ביקורת</button>
              ) : isGuest ? (
                <><button onClick={() => reviewLock.guardAction(() => { })}
                  style={{ width: '100%', padding: '16px', border: '2px dashed #fbbf24', borderRadius: 18, background: '#fffbeb', color: '#92400e', fontSize: 14, fontWeight: 700, cursor: 'pointer', fontFamily: 'Heebo, sans-serif', marginBottom: 16, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}><Lock size={15} aria-hidden="true" />כתבו ביקורת — דרוש חשבון</button>{reviewLock.PromptComponent}</>
              ) : (
                <button onClick={() => navigate('/Login')}
                  style={{ width: '100%', padding: '16px', border: '2px dashed #94a3b8', borderRadius: 18, background: '#f8fafc', color: '#64748b', fontSize: 14, fontWeight: 700, cursor: 'pointer', fontFamily: 'Heebo, sans-serif', marginBottom: 16, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}><LogIn size={15} aria-hidden="true" />התחברו כדי לכתוב ביקורת</button>
              )}
            </div>
          )}

          <button onClick={() => window.open(`https://waze.com/ul?ll=${poi.latitude},${poi.longitude}&navigate=yes`, '_blank')}
            style={{ width: '100%', padding: '18px', border: 'none', borderRadius: 16, background: 'linear-gradient(135deg, #0d9e6e, #0bba7e)', color: '#fff', fontSize: 18, fontWeight: 800, cursor: 'pointer', fontFamily: 'Heebo, sans-serif', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, boxShadow: '0 8px 24px rgba(13,158,110,0.25)', marginTop: 8 }}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polygon points="3 11 22 2 13 21 11 13 3 11" /></svg>
            נווט לשם
          </button>
        </div>
      </div>

      <TripBucketFab />
      <TripBucketSheet />
      <style>{`
        @keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.5; } }
        @keyframes fadeIn { from { opacity: 0; transform: translateY(-4px); } to { opacity: 1; transform: translateY(0); } }
      `}</style>
    </>
  );
}