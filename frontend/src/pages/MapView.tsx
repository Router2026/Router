// src/pages/MapView.tsx
//
// React Performance changes vs original:
//  1. makePhotoIcon / makeClusterIcon — module-level Map cache keyed by
//     poi.id + main_image + size. Same L.DivIcon object reused every render.
//  2. MarkersLayer — keyed diff instead of clearMarkers() + full rebuild.
//     Only new groups get new DOM nodes; gone groups are removed individually.
//  3. Data fetching moved to useRegions + useLocationsByRegion (React Query).
//     First visit loads from network; back-navigation reads from cache = 0ms.
//  4. Markers are grouped only when they would cover each other (utils/mapClusters).
//  5. useMemo for client-side filter + categories derivation.

import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { MapContainer, Polygon, Tooltip, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { type POI, type Region } from '../api';
import { escapeHtml } from '../utils/helper';
import { useRegions, useLocationsByRegion, usePlacesAround, AROUND_ME_KM, AROUND_ME_LIMIT, REGION_MAP_LIMIT } from '../hooks/useLocations';
import { distanceText, findMe, lastPosition, metresFrom, type MyPosition } from '../utils/nearMe';
import { NearMeButton, NearMeLayer } from '../components/map/NearMe';
import { BaseTileLayer } from '../utils/mapTiles';
import { MARKER_SIZE, SPREAD_ZOOM, clusterPlaces, clusterSize, spreadOffsets } from '../utils/mapClusters';
import { regionLabelShifts } from '../utils/mapLabels';
import { useTripBucket } from '../context/TripBucketContext';
import TripBucketFab from '../components/TripBucketFab';
import RatingBadges from '../components/RatingBadges';
import TripBucketSheet from '../components/TripBucketSheet';
import AssistantLauncher from '../components/assistant/AssistantLauncher';
import RouteLayer from '../components/RouteLayer';
import { useAuth } from '../context/AuthContext';
import { useGuestLock } from '../components/LockedFeature';
import { Lock } from 'lucide-react';
import { toast } from 'sonner';
import markerIcon2x from 'leaflet/dist/images/marker-icon-2x.png';
import markerIcon from 'leaflet/dist/images/marker-icon.png';
import markerShadow from 'leaflet/dist/images/marker-shadow.png';
import LoadError from '../components/LoadError';

delete (L.Icon.Default.prototype as unknown as Record<string, unknown>)._getIconUrl;
L.Icon.Default.mergeOptions({ iconUrl: markerIcon, iconRetinaUrl: markerIcon2x, shadowUrl: markerShadow });

// ── Category maps ─────────────────────────────────────────────────────────────

const CAT_COLOR: Record<string, string> = {
  טבע: '#16a34a', מעיין: '#0284c7', מצפה: '#d97706',
  נחל: '#0891b2', 'אתר היסטורי': '#7c3aed', גיאולוגיה: '#b45309', חוף: '#0ea5e9',
};
const CAT_EMOJI: Record<string, string> = {
  טבע: '🌿', מעיין: '💧', מצפה: '⛰️',
  נחל: '🏞️', 'אתר היסטורי': '🏛️', גיאולוגיה: '🪨', חוף: '🏖️',
};
const DIFFICULTIES = ['קל - משפחות', 'בינוני', 'מאתגר', 'אקסטרים'];

const NO_PLACES: POI[] = [];

// ── POI filter helper ─────────────────────────────────────────────────────────

interface PoiFilterOptions {
  selCats: string[];
  selDiffs: string[];
  hasWater: boolean;
  hasShade: boolean;
  accessible: boolean;
}

function poiMatchesFilter(p: POI, opts: PoiFilterOptions): boolean {
  if (opts.selCats.length && !opts.selCats.includes(p.category)) return false;
  if (opts.selDiffs.length && !opts.selDiffs.includes(p.difficulty ?? '')) return false;
  if (opts.hasWater && !p.has_water) return false;
  if (opts.hasShade && !p.has_shade) return false;
  if (opts.accessible && !p.accessible) return false;
  return true;
}

// ── Icon cache — module-level, lives for the session ─────────────────────────
// Key: `p:{id}:{main_image}:{size}` or `c:{count}:{color}:{size}`
// When none of those change, the exact same L.DivIcon object is returned so
// Leaflet skips the DOM diff entirely.

const _iconCache = new Map<string, L.DivIcon>();
const ICON_CACHE_MAX = 600;

function _cacheSet(key: string, icon: L.DivIcon): L.DivIcon {
  if (_iconCache.size >= ICON_CACHE_MAX) _iconCache.delete(_iconCache.keys().next().value!);
  _iconCache.set(key, icon);
  return icon;
}

function makePhotoIcon(poi: POI, size = 52): L.DivIcon {
  const key = `p:${poi.id}:${poi.main_image ?? ''}:${size}`;
  if (_iconCache.has(key)) return _iconCache.get(key)!;

  if (poi.main_image) {
    const border = CAT_COLOR[poi.category] || '#0d9e6e';
    return _cacheSet(key, L.divIcon({
      html: `<div style="position:relative;width:${size}px;height:${size}px;border-radius:12px;overflow:hidden;border:3px solid ${border};box-shadow:0 3px 12px rgba(0,0,0,0.35);cursor:pointer;background:#e2e8f0;">
        <img src="${escapeHtml(poi.main_image)}" alt="" style="width:100%;height:100%;object-fit:cover;"
          onerror="this.style.display='none';this.parentElement.querySelector('.fb').style.display='flex'"/>
        <div class="fb" style="display:none;width:100%;height:100%;background:${border};align-items:center;justify-content:center;font-size:22px;position:absolute;top:0;left:0;">
          ${CAT_EMOJI[poi.category] || '📍'}
        </div>
      </div>`,
      className: '', iconSize: [size, size], iconAnchor: [size / 2, size / 2], popupAnchor: [0, -size / 2],
    }));
  }

  const color = CAT_COLOR[poi.category] || '#0d9e6e';
  const emoji = CAT_EMOJI[poi.category] || '📍';
  const h = size * 1.23;
  return _cacheSet(key, L.divIcon({
    html: `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${h}" viewBox="0 0 44 54">
      <defs><filter id="ds"><feDropShadow dx="0" dy="3" stdDeviation="3" flood-color="rgba(0,0,0,0.25)"/></filter></defs>
      <path d="M22 2C11.5 2 3 10.5 3 21c0 13 19 31 19 31S41 34 41 21C41 10.5 32.5 2 22 2Z" fill="${color}" filter="url(#ds)" stroke="white" stroke-width="2.5"/>
      <circle cx="22" cy="21" r="13" fill="white" opacity="0.95"/>
      <text x="22" y="26" font-size="14" text-anchor="middle" font-family="Arial">${emoji}</text>
    </svg>`,
    className: '', iconSize: [size, h], iconAnchor: [size / 2, h], popupAnchor: [0, -h],
  }));
}

const _clusterCache = new Map<string, L.DivIcon>();

function makeClusterIcon(count: number, color: string, size = 48): L.DivIcon {
  const key = `c:${count}:${color}:${size}`;
  if (_clusterCache.has(key)) return _clusterCache.get(key)!;
  if (_clusterCache.size >= 200) _clusterCache.delete(_clusterCache.keys().next().value!);
  const icon = L.divIcon({
    html: `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">
      <circle cx="${size / 2}" cy="${size / 2}" r="${size / 2 - 2}" fill="${color}" opacity="0.9" stroke="white" stroke-width="3"/>
      <text x="${size / 2}" y="${size / 2 + 5}" font-size="${count > 99 ? 12 : 15}" font-weight="bold" text-anchor="middle" fill="white" font-family="Heebo,Arial">${count > 999 ? '999+' : count}</text>
    </svg>`,
    className: '', iconSize: [size, size], iconAnchor: [size / 2, size / 2],
  });
  _clusterCache.set(key, icon);
  return icon;
}

/** The colour of the most common category in a group. */
function groupColor(places: POI[]): string {
  const counts = new Map<string, number>();
  for (const p of places) counts.set(p.category, (counts.get(p.category) ?? 0) + 1);
  const [top] = [...counts].sort((a, b) => b[1] - a[1])[0];
  return CAT_COLOR[top] || '#0d9e6e';
}

// ── MarkersLayer — keyed diff, no full rebuild ────────────────────────────────

interface MarkersLayerProps {
  pois: POI[];
  onMarkerClick: (poi: POI) => void;
  onMapClick: () => void;
  zoom: number;
}

function MarkersLayer({ pois, onMarkerClick, onMapClick, zoom }: MarkersLayerProps) {
  const map = useMap();
  const markerMapRef = useRef<Map<string, L.Marker>>(new Map());
  const onClickRef = useRef(onMarkerClick);
  useEffect(() => { onClickRef.current = onMarkerClick; }, [onMarkerClick]);

  const groups = useMemo(() => clusterPlaces(pois, zoom), [pois, zoom]);

  useEffect(() => {
    const nextKeys = new Set<string>();
    const add = (key: string, make: () => L.Marker) => {
      nextKeys.add(key);
      if (!markerMapRef.current.has(key)) markerMapRef.current.set(key, make().addTo(map));
    };
    const addPlace = (key: string, poi: POI, at: L.LatLngExpression) => add(key, () =>
      L.marker(at, { icon: makePhotoIcon(poi, MARKER_SIZE), title: poi.name, alt: poi.name })
        .on('click', e => { L.DomEvent.stopPropagation(e); onClickRef.current(poi); }));

    for (const { places, lat, lng } of groups) {
      if (places.length === 1) { addPlace(String(places[0].id), places[0], [lat, lng]); continue; }
      if (zoom >= SPREAD_ZOOM) {
        const middle = map.project([lat, lng], zoom);
        const offsets = spreadOffsets(places.length);
        places.forEach((p, i) => addPlace(`${p.id}@${zoom}:${places.length}:${i}`, p, map.unproject(middle.add([offsets[i].x, offsets[i].y]), zoom)));
        continue;
      }
      add(places.map(p => p.id).sort((a, b) => Number(a) - Number(b)).join(','), () => {
        const name = `${places.length} אתרים, לחיצה מקרבת`;
        return L.marker([lat, lng], { icon: makeClusterIcon(places.length, groupColor(places), clusterSize(places.length)), title: name, alt: name })
          .on('click', e => {
            L.DomEvent.stopPropagation(e);
            // Close enough to see the group's places apart; always closer than now.
            const bounds = L.latLngBounds(places.map(p => [p.latitude, p.longitude] as [number, number]));
            const fits = map.getBoundsZoom(bounds, false, L.point(80, 220));
            map.flyTo(bounds.getCenter(), Math.min(SPREAD_ZOOM, Math.max(fits, map.getZoom() + 1)), { duration: 0.6 });
          });
      });
    }

    for (const [key, marker] of markerMapRef.current) {
      if (!nextKeys.has(key)) {
        marker.remove();
        markerMapRef.current.delete(key);
      }
    }
  }, [groups, map, zoom]);

  useEffect(() => () => {
    markerMapRef.current.forEach(m => m.remove());
    markerMapRef.current.clear();
  }, []);

  useMapEvents({ click: onMapClick });
  return null;
}

// ── Helper components ─────────────────────────────────────────────

interface ViewTarget {
  /** No center: fit the whole country (the "all regions" view). */
  center?: [number, number];
  zoom?: number;
  id: number;
}

// Israel from Metula to Eilat. The map opens on this box and can't zoom out past it, so on a wide
// screen it doesn't spread to Egypt, Jordan and Iraq (at a fixed zoom 7 a 1900px map reached Baghdad).
const ISRAEL_BOUNDS = L.latLngBounds([29.45, 34.25], [33.35, 35.9]);
// The header (top) and the region strip (bottom) sit on top of the map, so the fit keeps clear of them.
const FIT_PAD = { paddingTopLeft: L.point(16, 88), paddingBottomRight: L.point(16, 80) };
const ISRAEL_PADDING = L.point(32, 168);

/** Sets the lowest zoom to the one that shows all of Israel, and fits it when asked. */
function FitIsrael({ fitOnMount }: Readonly<{ fitOnMount: boolean }>) {
  const map = useMap();
  useEffect(() => {
    const limit = () => map.setMinZoom(map.getBoundsZoom(ISRAEL_BOUNDS, false, ISRAEL_PADDING));
    limit();
    if (fitOnMount) map.fitBounds(ISRAEL_BOUNDS, { ...FIT_PAD, animate: false });
    map.on('resize', limit);
    return () => { map.off('resize', limit); };
  }, [map, fitOnMount]);
  return null;
}

function PanController({ target }: { target: ViewTarget | null }) {
  const map = useMap();
  const prev = useRef<number>(0);
  useEffect(() => {
    if (!target) return;
    if (target.id === prev.current) return;
    prev.current = target.id;
    if (target.center) map.flyTo(target.center, target.zoom, { duration: 1.2 });
    else map.flyToBounds(ISRAEL_BOUNDS, { ...FIT_PAD, duration: 1.2 });
    const t = setTimeout(() => map.invalidateSize(), 500);
    return () => clearTimeout(t);
  }, [target, map]);
  return null;
}

function MapStateTracker({ onChange }: { onChange: (lat: number, lng: number, zoom: number) => void }) {
  const map = useMap();
  const cbRef = useRef(onChange);
  useEffect(() => { cbRef.current = onChange; }, [onChange]);
  useMapEvents({
    moveend() { const c = map.getCenter(); cbRef.current(c.lat, c.lng, map.getZoom()); },
    zoomend() { const c = map.getCenter(); cbRef.current(c.lat, c.lng, map.getZoom()); },
  });
  return null;
}

interface OverlayFilterProps {
  open: boolean; onClose: () => void; categories: string[];
  selCats: string[]; setSelCats: (v: string[]) => void;
  selDiffs: string[]; setSelDiffs: (v: string[]) => void;
  hasWater: boolean; setHasWater: (v: boolean) => void;
  hasShade: boolean; setHasShade: (v: boolean) => void;
  accessible: boolean; setAccessible: (v: boolean) => void;
}

function OverlayFilter({ open, onClose, categories, selCats, setSelCats, selDiffs, setSelDiffs, hasWater, setHasWater, hasShade, setHasShade, accessible, setAccessible }: OverlayFilterProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (open && containerRef.current) {
      L.DomEvent.disableClickPropagation(containerRef.current);
      L.DomEvent.disableScrollPropagation(containerRef.current);
    }
  }, [open]);
  if (!open) return null;

  const toggle = (arr: string[], setArr: (v: string[]) => void, val: string) =>
    setArr(arr.includes(val) ? arr.filter(x => x !== val) : [...arr, val]);
  const chip = (active: boolean): React.CSSProperties => ({
    padding: '5px 10px', borderRadius: 16,
    border: `2px solid ${active ? '#0d9e6e' : '#e2e8f0'}`,
    background: active ? '#0d9e6e' : '#fff',
    color: active ? '#fff' : '#64748b',
    fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: 'Heebo, sans-serif',
  });

  return (
    <div ref={containerRef} style={{ position: 'absolute', top: 60, left: 10, right: 10, zIndex: 1500, background: '#fff', borderRadius: 16, boxShadow: '0 8px 40px rgba(0,0,0,0.18)', padding: '20px', direction: 'rtl', maxHeight: '60vh', overflowY: 'auto' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <button onClick={() => { setSelCats([]); setSelDiffs([]); setHasWater(false); setHasShade(false); setAccessible(false); }} style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 12, color: '#64748b', fontFamily: 'Heebo, sans-serif' }}>נקה</button>
        <div style={{ fontSize: 16, fontWeight: 800, color: '#1a2e2a' }}>סינון מפה</div>
        <button onClick={onClose} style={{ background: '#f1f5f9', border: 'none', borderRadius: '50%', width: 28, height: 28, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#64748b" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
        </button>
      </div>
      <div style={{ marginBottom: 14 }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: '#1a2e2a', marginBottom: 8 }}>סוג אתר</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {categories.map(c => <button key={c} onClick={() => toggle(selCats, setSelCats, c)} style={chip(selCats.includes(c))}>{c}</button>)}
        </div>
      </div>
      <div style={{ marginBottom: 14 }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: '#1a2e2a', marginBottom: 8 }}>רמת קושי</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {DIFFICULTIES.map(d => <button key={d} onClick={() => toggle(selDiffs, setSelDiffs, d)} style={chip(selDiffs.includes(d))}>{d}</button>)}
        </div>
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {[{ label: 'מים', state: hasWater, set: setHasWater }, { label: 'צל', state: hasShade, set: setHasShade }, { label: 'נגיש', state: accessible, set: setAccessible }].map(f => (
          <button key={f.label} onClick={() => f.set(!f.state)} style={chip(f.state)}>{f.label}</button>
        ))}
      </div>
    </div>
  );
}

// ── Module-level helpers ──────────────────────────────────────────────────────

function buildUrlParams(lat: number, lng: number, zoom: number, regionName: string): Record<string, string> {
  const p: Record<string, string> = { lat: lat.toFixed(5), lng: lng.toFixed(5), zoom: String(zoom) };
  if (regionName) p.region = regionName;
  return p;
}

function calcActiveFilterCount(selCats: string[], selDiffs: string[], hasWater: boolean, hasShade: boolean, accessible: boolean): number {
  return selCats.length + selDiffs.length +
    (hasWater ? 1 : 0) + (hasShade ? 1 : 0) + (accessible ? 1 : 0);
}

// ── Main page ─────────────────────────────────────────────────────────────────

export default function MapView() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { addPoi, removePoi, hasPoi } = useTripBucket();
  const { user } = useAuth();
  const bucketLock = useGuestLock('הוספה לסל המסלול');
  const isAdmin = !!user && !('isGuest' in user && user.isGuest) && !!(user as { is_admin?: boolean }).is_admin;

  const urlRegion = searchParams.get('region') || '';
  const urlLat = Number.parseFloat(searchParams.get('lat') || '0');
  const urlLng = Number.parseFloat(searchParams.get('lng') || '0');
  const urlZoom = Number.parseFloat(searchParams.get('zoom') || '0');

  const [selectedRegion, setSelectedRegion] = useState<Region | null>(null);
  const [panTarget, setPanTarget] = useState<ViewTarget | null>(null);
  const [selectedPOI, setSelectedPOI] = useState<POI | null>(null);
  const [failedImage, setFailedImage] = useState<string | null>(null);
  const [mapZoom, setMapZoom] = useState(urlZoom || 7);
  const [filterOpen, setFilterOpen] = useState(false);
  const [selCats, setSelCats] = useState<string[]>([]);
  const [selDiffs, setSelDiffs] = useState<string[]>([]);
  const [hasWater, setHasWater] = useState(false);
  const [hasShade, setHasShade] = useState(false);
  const [accessible, setAccessible] = useState(false);

  /** Showing what's around the user instead of a region. The address only says "near", never where. */
  const [me, setMe] = useState<MyPosition | null>(() => (searchParams.get('near') ? lastPosition() : null));
  const [locating, setLocating] = useState(false);
  // Decided once: the address changes as the map moves, and must not send it back to the whole country.
  const [opensOnIsrael] = useState(!(urlLat && urlLng && urlZoom > 7));

  const mapCenterRef = useRef<[number, number]>(
    urlLat && urlLng ? [urlLat, urlLng] : [31.5, 35],
  );
  const urlWriteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (urlWriteTimerRef.current) clearTimeout(urlWriteTimerRef.current); }, []);

  const writeUrl = useCallback((lat: number, lng: number, zoom: number, regionName: string) => {
    if (urlWriteTimerRef.current) clearTimeout(urlWriteTimerRef.current);
    urlWriteTimerRef.current = setTimeout(() => {
      setSearchParams(buildUrlParams(lat, lng, zoom, regionName), { replace: true });
    }, 400);
  }, [setSearchParams]);

  const { data: regions = [], isError, isFetching: regionsFetching, refetch: refetchRegions } = useRegions();
  const regionPlaces = useLocationsByRegion(selectedRegion?.name ?? null);
  const around = usePlacesAround(me);
  const { data: allPois = NO_PLACES, isLoading } = me ? around : regionPlaces;

  useEffect(() => {
    if (urlRegion && regions.length) {
      const found = regions.find(r => r.name === urlRegion);
      if (found) setSelectedRegion(found);
    }
  }, [urlRegion, regions]);

  useEffect(() => {
    if (me) return;
    const [lat, lng] = mapCenterRef.current;
    writeUrl(lat, lng, mapZoom, selectedRegion?.name ?? '');
  }, [selectedRegion, me]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleMapState = useCallback((lat: number, lng: number, zoom: number) => {
    mapCenterRef.current = [lat, lng];
    setMapZoom(zoom);
    if (!me) writeUrl(lat, lng, zoom, selectedRegion?.name ?? '');
  }, [writeUrl, selectedRegion?.name, me]);

  // Region names that don't cover each other at this zoom; the small regions choose first.
  const labelShifts = useMemo(() => {
    const labels = regions.filter(r => r.polygon_coords?.length).map(r => {
      const box = L.latLngBounds(r.polygon_coords!);
      const middle = L.PolyUtil.polygonCenter(r.polygon_coords!, L.CRS.EPSG3857); // where Leaflet centres the tooltip
      return { id: r.id, label: r.name, lat: middle.lat, lng: middle.lng, area: (box.getNorth() - box.getSouth()) * (box.getEast() - box.getWest()) };
    }).sort((a, b) => a.area - b.area);
    const shifts = regionLabelShifts(labels, mapZoom);
    return new Map(labels.map((l, i) => [l.id, shifts[i]]));
  }, [regions, mapZoom]);

  const pois = useMemo(
    () => allPois.filter(p => poiMatchesFilter(p, { selCats, selDiffs, hasWater, hasShade, accessible })),
    [allPois, selCats, selDiffs, hasWater, hasShade, accessible],
  );

  const categories = useMemo(
    () => [...new Set(allPois.map(p => p.category).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    [allPois],
  );

  // The region list stops at REGION_MAP_LIMIT, so a full page means there are more places than shown.
  const capped = !me && allPois.length >= REGION_MAP_LIMIT;
  const activeFilterCount = calcActiveFilterCount(selCats, selDiffs, hasWater, hasShade, accessible);

  // פונקציה מסודרת לאיפוס התצוגה במפה
  const resetView = useCallback(() => {
    setMe(null);
    setSelectedRegion(null);
    setMapZoom(7);
    setPanTarget({ id: Date.now() });
  }, []);

  const handleRegionClick = useCallback((region: Region) => {
    setSelectedPOI(null);
    setFilterOpen(false);
    if (selectedRegion?.id === region.id) {
      resetView();
    } else {
      setMe(null);
      setSelectedRegion(region);
      setPanTarget({ center: [region.center_lat, region.center_lng] as [number, number], zoom: region.zoom, id: Date.now() });
    }
  }, [selectedRegion, resetView]);

  const showAroundMe = async () => {
    setLocating(true);
    try {
      const found = await findMe();
      if (urlWriteTimerRef.current) clearTimeout(urlWriteTimerRef.current);
      setSearchParams({ near: '1' }, { replace: true });
      setSelectedPOI(null);
      setFilterOpen(false);
      setSelectedRegion(null);
      setMe(found);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setLocating(false);
    }
  };

  let countText = `${pois.length} אתרים`;
  if (me) {
    if (around.isError) countText = 'לא הצלחנו לטעון את האתרים. אפשר ללחוץ שוב על "סביבי".';
    else if (allPois.length === 0) countText = `לא מצאנו אתרים עד ${AROUND_ME_KM} ק״מ ממך`;
    else if (allPois.length >= AROUND_ME_LIMIT && !activeFilterCount) countText = `${AROUND_ME_LIMIT} האתרים הקרובים אליך`;
    else countText = `${pois.length} אתרים עד ${AROUND_ME_KM} ק״מ ממך`;
  } else if (regionPlaces.isError) {
    countText = 'האתרים לא נטענו.';
  } else if (capped) {
    countText = activeFilterCount ? `${pois.length} מתוך ${REGION_MAP_LIMIT} המדורגים ביותר` : `${REGION_MAP_LIMIT} האתרים המדורגים ביותר`;
  }

  return (
    <div style={{ position: 'relative', width: '100%', height: 'calc(100dvh - var(--nav-h) - var(--safe-top))', overflow: 'hidden', direction: 'rtl', '--fab-bottom': 'calc(146px + var(--safe-bottom))' } as React.CSSProperties}>
      {/* Top bar */}
      <div style={{ position: 'absolute', top: 0, left: 0, right: 0, zIndex: 1100, background: '#fff', padding: 'calc(var(--safe-top) + 12px) 20px 10px', boxShadow: '0 2px 16px rgba(0,0,0,0.08)', direction: 'rtl', display: 'flex', alignItems: 'center', gap: 12 }}>
        {isError && <div style={{ width: '100%' }}><LoadError message="האזורים לא נטענו" busy={regionsFetching} onRetry={() => { void refetchRegions(); }} /></div>}
        {!isError && (selectedRegion || me) ? (
          <>
            <div style={{ width: 12, height: 12, borderRadius: '50%', background: selectedRegion?.color ?? '#2563eb', flexShrink: 0 }} />
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 17, fontWeight: 800, color: '#1a2e2a' }}>{selectedRegion?.name ?? 'סביבך'}</div>
              <div style={{ fontSize: 12, color: '#64748b', marginTop: 1 }}>
                {isLoading ? 'טוען...' : countText}
                {!me && regionPlaces.isError && !isLoading && (
                  <button type="button" onClick={() => { void regionPlaces.refetch(); }}
                    style={{ marginInlineStart: 8, background: 'none', border: 'none', padding: 0, color: '#0d9e6e', fontSize: 12, fontWeight: 800, cursor: 'pointer', textDecoration: 'underline', fontFamily: 'inherit' }}>נסה שוב</button>
                )}
                {activeFilterCount > 0 ? ` (${activeFilterCount} פילטרים)` : ''}
              </div>
              {capped && !isLoading && (
                <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>
                  המפה מציגה עד {REGION_MAP_LIMIT} אתרים לאזור. לכל האתרים: <a href="/Explore" onClick={e => { e.preventDefault(); navigate('/Explore'); }} style={{ color: '#0d9e6e', fontWeight: 700 }}>חיפוש</a>
                </div>
              )}
            </div>
            <button onClick={() => setFilterOpen(!filterOpen)} style={{ background: activeFilterCount > 0 ? '#0d9e6e' : '#f1f5f9', border: 'none', borderRadius: 10, padding: '6px 12px', cursor: 'pointer', fontSize: 13, color: activeFilterCount > 0 ? '#fff' : '#64748b', fontFamily: 'Heebo, sans-serif', fontWeight: 600, position: 'relative' }}>
              {activeFilterCount > 0 && <span style={{ position: 'absolute', top: -6, right: -6, width: 18, height: 18, borderRadius: '50%', background: '#ef4444', color: '#fff', fontSize: 10, fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{activeFilterCount}</span>}
              סינון
            </button>
            <button onClick={resetView} style={{ background: '#f1f5f9', border: 'none', borderRadius: 10, padding: '6px 12px', cursor: 'pointer', fontSize: 13, color: '#64748b', fontFamily: 'Heebo, sans-serif', fontWeight: 600 }}>
              כל האזורים
            </button>
          </>
        ) : !isError && (
          <div style={{ width: '100%', textAlign: 'center' }}>
            <div style={{ fontSize: 16, fontWeight: 800, color: '#1a2e2a' }}>בחרו אזור לצפייה באתרים</div>
            <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>לחצו על אזור במפה או בתפריט התחתון</div>
          </div>
        )}
      </div>

      <OverlayFilter open={filterOpen} onClose={() => setFilterOpen(false)} categories={categories}
        selCats={selCats} setSelCats={setSelCats} selDiffs={selDiffs} setSelDiffs={setSelDiffs}
        hasWater={hasWater} setHasWater={setHasWater} hasShade={hasShade} setHasShade={setHasShade}
        accessible={accessible} setAccessible={setAccessible} />

      <MapContainer center={urlLat && urlLng ? [urlLat, urlLng] : [31.5, 35]} zoom={urlZoom || 7} minZoom={6} maxZoom={18} zoomSnap={0.5}
        maxBounds={[[29, 34], [33.8, 36.3]]} maxBoundsViscosity={0.85}
        style={{ width: '100%', height: '100%', zIndex: 1 }} zoomControl={false}>
        {/* The shared basemap: the OSM tile server blocks apps, so this map used to load broken tiles. */}
        <BaseTileLayer />
        <FitIsrael fitOnMount={opensOnIsrael} />
        <PanController target={panTarget} />
        <MapStateTracker onChange={handleMapState} />

        {!selectedRegion && !me && regions.map(region => {
          if (!region.polygon_coords) return null;
          const shift = labelShifts.get(region.id);
          return (
            <Polygon key={region.id}
              positions={region.polygon_coords}
              pathOptions={{ color: region.color, fillColor: region.color, fillOpacity: 0.15, weight: 2 }}
              eventHandlers={{ click: () => handleRegionClick(region) }}>
              {/* No room for the name at this zoom: it shows on hover, and is in the strip below. */}
              <Tooltip key={shift ? `${shift.x},${shift.y}` : 'hover'} permanent={!!shift} offset={shift ? [shift.x, shift.y] : [0, 0]}
                direction="center" opacity={1} className="region-label">{region.name}</Tooltip>
            </Polygon>
          );
        })}

        {/* Its name is in the header; on the map it would lie over the places. */}
        {selectedRegion?.polygon_coords && (
          <Polygon
            positions={selectedRegion.polygon_coords}
            pathOptions={{ color: selectedRegion.color, fillColor: selectedRegion.color, fillOpacity: 0.08, weight: 3, dashArray: '6,4' }} />
        )}

        <MarkersLayer
          pois={pois}
          onMarkerClick={setSelectedPOI}
          onMapClick={() => setSelectedPOI(null)}
          zoom={mapZoom}
        />
        {me && <NearMeLayer me={me} places={pois} ready={!around.isLoading} />}
        {/* Admin-only during development, together with the assistant chat. */}
        {isAdmin && <RouteLayer onSelect={setSelectedPOI} />}
      </MapContainer>

      {/* POI popup card */}
      {selectedPOI && (() => {
        const inBucket = hasPoi(selectedPOI.id);
        return (
          <div style={{ position: 'absolute', bottom: 90, left: '50%', transform: 'translateX(-50%)', zIndex: 1200, width: 330, background: '#fff', borderRadius: 16, boxShadow: '0 8px 40px rgba(0,0,0,0.18)', overflow: 'hidden', direction: 'rtl' }}>
            <button onClick={() => setSelectedPOI(null)} style={{ position: 'absolute', top: 10, right: 10, zIndex: 10, background: 'rgba(0,0,0,0.4)', border: 'none', borderRadius: '50%', width: 30, height: 30, cursor: 'pointer', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
            </button>
            <button onClick={e => { e.stopPropagation(); bucketLock.guardAction(() => { if (inBucket) { removePoi(selectedPOI.id); } else { addPoi(selectedPOI); } }); }}
              style={{ position: 'absolute', top: 10, left: 10, zIndex: 10, background: inBucket ? '#0d9e6e' : 'rgba(255,255,255,0.9)', border: 'none', borderRadius: '50%', width: 34, height: 34, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: inBucket ? '0 2px 8px rgba(13,158,110,0.4)' : '0 2px 8px rgba(0,0,0,0.1)', transition: 'all 0.18s ease' }}>
              {inBucket
                ? <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>
                : <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#0d9e6e" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>
              }
            </button>
            {/* A photo that fails takes its box with it (no empty frame, no credit over nothing). */}
            {selectedPOI.main_image && failedImage !== selectedPOI.main_image && (
              <div style={{ height: 140, position: 'relative' }}>
                <img src={selectedPOI.main_image} alt={selectedPOI.name}
                  loading="lazy" decoding="async"
                  style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                  onError={e => { e.currentTarget.style.display = 'none'; e.currentTarget.onerror = null; setFailedImage(selectedPOI.main_image ?? null); }} />
                {/* No credit over an empty box when the photo failed. */}
                {selectedPOI.photo_credit && failedImage !== selectedPOI.main_image && (
                  <div style={{ position: 'absolute', bottom: 8, left: 8, background: 'rgba(255,255,255,0.92)', borderRadius: 5, padding: '2px 7px', fontSize: 10, fontWeight: 600, color: '#374151', fontFamily: 'Heebo, sans-serif', direction: 'rtl', pointerEvents: 'none', boxShadow: '0 1px 4px rgba(0,0,0,0.15)', lineHeight: 1.4 }}>
                    צילום: {selectedPOI.photo_credit}
                  </div>
                )}
              </div>
            )}
            <div style={{ padding: '14px 16px 16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 6 }}>
                <RatingBadges place={selectedPOI} size={13} />
                <div style={{ fontSize: 17, fontWeight: 800, color: '#1a2e2a' }}>{selectedPOI.name}</div>
              </div>
              <div style={{ fontSize: 12, color: '#64748b', textAlign: 'right', marginBottom: 14 }}>{selectedPOI.category}{me && ` · ${distanceText(metresFrom(me, selectedPOI))} ממך`}</div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 8 }}>
                <button onClick={() => navigate(`/POIDetail?id=${selectedPOI.id}`)} style={{ width: '100%', padding: '10px', border: 'none', borderRadius: 12, background: 'linear-gradient(135deg, #0d9e6e, #0bba7e)', color: '#fff', fontSize: 14, fontWeight: 800, cursor: 'pointer', fontFamily: 'Heebo, sans-serif' }}>פרטים נוספים</button>
                <a href={`https://www.google.com/maps/dir/?api=1&destination=${selectedPOI.latitude},${selectedPOI.longitude}`} target="_blank" rel="noopener noreferrer"
                  style={{ textDecoration: 'none', width: '100%', padding: '10px', border: '2px solid #e2e8f0', borderRadius: 12, background: '#fff', color: '#1e293b', fontSize: 14, fontWeight: 800, cursor: 'pointer', fontFamily: 'Heebo, sans-serif', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 8, boxSizing: 'border-box' }}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polygon points="3 11 22 2 13 21 11 13 3 11" /></svg>
                  ניווט
                </a>
              </div>
              <button onClick={e => { e.stopPropagation(); bucketLock.guardAction(() => { if (inBucket) { removePoi(selectedPOI.id); } else { addPoi(selectedPOI); } }); }}
                style={{ width: '100%', padding: '10px', border: `2px solid ${inBucket ? '#0d9e6e' : '#f1f5f9'}`, borderRadius: 12, background: inBucket ? '#f0fdf8' : '#f8fafc', color: inBucket ? '#0d9e6e' : '#64748b', fontSize: 13, fontWeight: 800, cursor: 'pointer', fontFamily: 'Heebo, sans-serif', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, transition: 'all 0.15s' }}>
                {inBucket ? <>✓ נוסף לסל המסלול</> : bucketLock.isGuest ? <><Lock size={13} aria-hidden="true" /> הוספה לסל — דרוש חשבון</> : <>+ הוספה מהירה למסלול</>}
              </button>
            </div>
          </div>
        );
      })()}

      {/* Bottom region bar */}
      <div style={{ position: 'absolute', bottom: 0, left: 0, right: 0, zIndex: 1100, background: 'rgba(255,255,255,0.97)', backdropFilter: 'blur(12px)', padding: '10px 16px 12px', boxShadow: '0 -4px 20px rgba(0,0,0,0.06)' }}>
        <div style={{ display: 'flex', gap: 8, overflowX: 'auto', scrollbarWidth: 'none', msOverflowStyle: 'none', alignItems: 'center' }}>
          {(selectedRegion || me) && (
            <button onClick={resetView} style={{ flexShrink: 0, padding: '7px 14px', borderRadius: 16, border: '2px solid #e2e8f0', background: '#f8fafc', color: '#64748b', fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'Heebo, sans-serif', whiteSpace: 'nowrap' }}>כל האזורים</button>
          )}
          {regions.map(region => {
            const active = selectedRegion?.id === region.id;
            return (
              <button key={region.id} onClick={() => handleRegionClick(region)}
                style={{ flexShrink: 0, display: 'flex', alignItems: 'center', gap: 5, padding: '7px 14px', borderRadius: 16, border: `2px solid ${active ? region.color : '#e2e8f0'}`, background: active ? region.color : '#fff', color: active ? '#fff' : '#64748b', fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'Heebo, sans-serif', whiteSpace: 'nowrap', transition: 'all 0.15s ease' }}>
                <div style={{ width: 8, height: 8, borderRadius: '50%', background: active ? 'rgba(255,255,255,0.75)' : region.color, flexShrink: 0 }} />
                {region.name}
              </button>
            );
          })}
        </div>
      </div>

      {bucketLock.PromptComponent}
      <NearMeButton active={!!me} busy={locating} raised={isAdmin} onClick={() => { void showAroundMe(); }} />
      <TripBucketFab />
      <TripBucketSheet />
      <AssistantLauncher />
    </div>
  );
}