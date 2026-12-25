// Choosing the place of a pinned stop: one of the site's places (search as you type), or anywhere
// else by address, coordinates, a Google Maps link, or a tap on the map.

import { useEffect, useRef, useState } from 'react';
import { MapContainer, Marker, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Map as MapIcon, MapPin, Search } from 'lucide-react';
import { api, type POI } from '../../api';
import { parseCoordinates, searchPlaces, type PlaceMatch } from '../../utils/geocode';
import { BaseTileLayer } from '../../utils/mapTiles';
import { inIsrael } from '../../utils/tripWizard';
import { C, chip } from '../route-builder/ui';

export interface PickedPlace {
  locationId: number | null; name: string; lat: number; lng: number;
  /** Known for the site's places. */
  category?: string; region?: string; image?: string;
}

const PAUSE_MS = 350;
const DOT = L.divIcon({
  className: '',
  html: `<div style="width:20px;height:20px;border-radius:50%;background:${C.accent};border:3px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,.4);box-sizing:border-box"></div>`,
  iconSize: [20, 20], iconAnchor: [10, 10],
});

function TapToPick({ onTap }: Readonly<{ onTap: (p: { lat: number; lng: number }) => void }>) {
  useMapEvents({ click: e => onTap({ lat: e.latlng.lat, lng: e.latlng.lng }) });
  return null;
}

function Row({ name, detail, onPick }: Readonly<{ name: string; detail: string; onPick: () => void }>) {
  return (
    <li>
      <button type="button" onClick={onPick}
        style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 10, padding: '9px 12px', border: 'none', borderBottom: `1px solid ${C.line}`, background: '#fff', cursor: 'pointer', textAlign: 'right', fontFamily: 'inherit' }}>
        <MapPin size={15} color={C.accent} aria-hidden="true" style={{ flexShrink: 0 }} />
        <span style={{ minWidth: 0 }}>
          <span style={{ display: 'block', fontSize: 14, fontWeight: 700, color: C.ink }}>{name}</span>
          {detail && <span style={{ display: 'block', fontSize: 12, color: C.muted }}>{detail}</span>}
        </span>
      </button>
    </li>
  );
}

export default function PinPlacePicker({ center, onPick }: Readonly<{
  /** Where the map opens. */
  center: { lat: number; lng: number };
  /** An empty name asks the user to name it. */
  onPick: (p: PickedPlace) => void;
}>) {
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<{ query: string; places: POI[] } | null>(null);
  const [matches, setMatches] = useState<PlaceMatch[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const [error, setError] = useState('');
  const abortRef = useRef<AbortController | null>(null);
  useEffect(() => () => abortRef.current?.abort(), []);

  const q = query.trim();
  const coords = parseCoordinates(q);
  const siteQuery = q.length >= 2 && !coords && !q.includes('://') ? q : '';

  /** null: nothing searched, or the answer for these words isn't back yet. */
  const places = found && found.query === siteQuery ? found.places : null;

  useEffect(() => {
    if (!siteQuery) return;
    let stale = false;
    const done = (list: POI[]) => { if (!stale) setFound({ query: siteQuery, places: list }); };
    const timer = setTimeout(() => {
      api.locations.list({ search: siteQuery, limit: 6 })
        .then(list => done(list.filter(p => inIsrael({ lat: p.latitude, lng: p.longitude }))))
        .catch(() => done([]));
    }, PAUSE_MS);
    return () => { stale = true; clearTimeout(timer); };
  }, [siteQuery]);

  const pickPoint = (p: { lat: number; lng: number }, name: string) => {
    if (!inIsrael(p)) { setError('המקום הזה מחוץ לישראל. צריך לבחור מקום בארץ.'); return; }
    onPick({ locationId: null, name, lat: p.lat, lng: p.lng });
  };

  // On request only: the address search's usage policy doesn't allow search-as-you-type.
  const searchAddress = async () => {
    if (!q || searching) return;
    setError('');
    if (coords) { pickPoint(coords, ''); return; }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setSearching(true);
    const addresses = await searchPlaces(q, controller.signal);
    if (controller.signal.aborted) return;
    setSearching(false);
    setMatches(addresses);
    if (!addresses.length) setError('לא מצאנו כתובת כזאת. אפשר לסמן את המקום על המפה או להדביק קישור מגוגל מפות.');
  };

  const list: React.CSSProperties = { listStyle: 'none', margin: 0, padding: 0, border: `1px solid ${C.line}`, borderRadius: 12, overflow: 'hidden' };
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 8 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, border: `1.5px solid ${C.line}`, borderRadius: 12, padding: '0 10px', background: '#fff' }}>
        <Search size={15} color={C.faint} aria-hidden="true" />
        <input value={query} autoFocus aria-label="חיפוש מקום לעצירה" placeholder="שם מקום, כתובת או קישור מגוגל מפות" enterKeyHint="search"
          onChange={e => { setQuery(e.target.value); setMatches(null); setError(''); abortRef.current?.abort(); setSearching(false); }}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void searchAddress(); } }}
          style={{ flex: 1, minWidth: 0, border: 'none', background: 'transparent', padding: '11px 0', fontSize: 16, fontFamily: 'inherit', color: C.ink }} />
      </div>

      {places && places.length > 0 && !matches && (
        <ul aria-label="מקומות באתר" style={list}>
          {places.map(p => (
            <Row key={p.id} name={p.name} detail={[p.category, p.region].filter(Boolean).join(' · ')}
              onPick={() => onPick({ locationId: Number(p.id), name: p.name, lat: p.latitude, lng: p.longitude, category: p.category, region: p.region, image: p.thumbnail || p.main_image })} />
          ))}
        </ul>
      )}
      {places?.length === 0 && !matches && <div style={{ fontSize: 13, color: C.muted }}>אין מקום כזה באתר. אפשר לחפש כתובת או לסמן על המפה.</div>}
      {matches && matches.length > 0 && (
        <ul aria-label="כתובות" style={list}>
          {matches.map(m => <Row key={`${m.lat},${m.lng}`} name={m.name} detail={m.detail} onPick={() => pickPoint(m, m.name)} />)}
        </ul>
      )}
      {error && <div role="alert" style={{ fontSize: 13, color: '#dc2626' }}>{error}</div>}

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {q && (
          <button type="button" onClick={() => void searchAddress()} disabled={searching} style={chip(false)}>
            <Search size={13} aria-hidden="true" /> {searching ? 'מחפשים…' : coords ? 'להשתמש בנקודה הזאת' : 'חיפוש כתובת'}
          </button>
        )}
        <button type="button" aria-expanded={mapOpen} onClick={() => setMapOpen(o => !o)} style={chip(mapOpen)}>
          <MapIcon size={13} aria-hidden="true" /> סימון על המפה
        </button>
      </div>
      {mapOpen && (
        <div style={{ height: 240, borderRadius: 12, overflow: 'hidden', isolation: 'isolate' }}>
          <MapContainer center={[center.lat, center.lng]} zoom={10} style={{ height: '100%', width: '100%' }}>
            <BaseTileLayer />
            <TapToPick onTap={p => pickPoint(p, coords || q.includes('://') ? '' : q)} />
          </MapContainer>
        </div>
      )}
    </div>
  );
}

/** The chosen position, small, for checking it; a tap moves it. */
export function PointPreview({ point, onMove }: Readonly<{ point: { lat: number; lng: number }; onMove: (p: { lat: number; lng: number }) => void }>) {
  return (
    <div style={{ height: 160, borderRadius: 12, overflow: 'hidden', isolation: 'isolate' }}>
      <MapContainer center={[point.lat, point.lng]} zoom={13} scrollWheelZoom={false} style={{ height: '100%', width: '100%' }}>
        <BaseTileLayer />
        <Marker position={[point.lat, point.lng]} icon={DOT} />
        <TapToPick onTap={p => { if (inIsrael(p)) onMove(p); }} />
      </MapContainer>
    </div>
  );
}
