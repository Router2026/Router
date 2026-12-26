// The map's "around me" button, and the blue dot with a move to the closest places.

import { useEffect, useRef } from 'react';
import { Circle, Marker, useMap } from 'react-leaflet';
import L from 'leaflet';
import { LocateFixed } from 'lucide-react';
import type { POI } from '../../api';
import { metresFrom, type MyPosition } from '../../utils/nearMe';

const BLUE = '#2563eb';
/** The map moves to show the user and this many of the closest places. */
const SHOWN = 12;

const ME_ICON = L.divIcon({
  className: '',
  html: `<div style="width:18px;height:18px;border-radius:50%;background:${BLUE};border:3px solid #fff;box-shadow:0 0 0 5px rgba(37,99,235,.25),0 2px 8px rgba(0,0,0,.3);box-sizing:border-box"></div>`,
  iconSize: [18, 18], iconAnchor: [9, 9],
});

export function NearMeLayer({ me, places, ready }: Readonly<{
  me: MyPosition; places: POI[];
  /** The places were loaded (or failed to): time to move the map. */
  ready: boolean;
}>) {
  const map = useMap();
  const movedFor = useRef(0);
  useEffect(() => {
    if (!ready || movedFor.current === me.at) return;
    movedFor.current = me.at;
    const closest = [...places].sort((a, b) => metresFrom(me, a) - metresFrom(me, b)).slice(0, SHOWN);
    if (closest.length === 0) { map.flyTo([me.lat, me.lng], 12, { duration: 1.2 }); return; }
    // Same distance on both sides of the user, so the dot is in the middle of what's around it.
    const dLat = Math.max(...closest.map(p => Math.abs(p.latitude - me.lat)));
    const dLng = Math.max(...closest.map(p => Math.abs(p.longitude - me.lng)));
    map.flyToBounds([[me.lat - dLat, me.lng - dLng], [me.lat + dLat, me.lng + dLng]],
      { paddingTopLeft: [40, 100], paddingBottomRight: [40, 90], maxZoom: 15, duration: 1.2 });
  }, [me, places, ready, map]);

  return (
    <>
      {me.accuracy > 50 && <Circle center={[me.lat, me.lng]} radius={Math.min(me.accuracy, 5000)} interactive={false} pathOptions={{ color: BLUE, weight: 1, fillColor: BLUE, fillOpacity: 0.08 }} />}
      <Marker position={[me.lat, me.lng]} icon={ME_ICON} interactive={false} keyboard={false} zIndexOffset={1900} />
    </>
  );
}

export function NearMeButton({ active, busy, raised, onClick }: Readonly<{
  active: boolean; busy: boolean;
  /** The trip companion's button is in the corner. */
  raised: boolean;
  onClick: () => void;
}>) {
  return (
    <button type="button" onClick={onClick} disabled={busy} aria-label="מה יש סביבי" aria-busy={busy} className={raised ? 'fab-locate raised' : 'fab-locate'}
      style={{
        zIndex: 1100, height: 48, padding: '0 16px 0 18px', borderRadius: 24, border: `2px solid ${active ? BLUE : '#fff'}`, cursor: busy ? 'default' : 'pointer',
        display: 'flex', alignItems: 'center', gap: 8, background: '#fff', color: BLUE, fontSize: 14, fontWeight: 800,
        fontFamily: 'Heebo, sans-serif', boxShadow: '0 4px 18px rgba(0,0,0,0.2)',
      }}>
      {busy
        ? <span aria-hidden="true" style={{ width: 16, height: 16, borderRadius: '50%', border: '2.5px solid #bfdbfe', borderTopColor: BLUE, animation: 'spin 0.8s linear infinite', boxSizing: 'border-box' }} />
        : <LocateFixed size={19} aria-hidden="true" />}
      {busy ? 'מאתר…' : 'סביבי'}
    </button>
  );
}
