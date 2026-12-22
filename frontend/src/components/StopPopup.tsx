// The popup for a route stop on the map: the stop's own data right away (photo, time, category),
// then the place's details from the server (description, difficulty, rating, water/shade/access),
// with links to the place page and to Waze. Details are fetched on first open and cached.

import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, type POI } from '../api';
import RatingBadges from './RatingBadges';
import { hasAnyRating } from '../utils/ratings';
import { fromMinutes, toMinutes } from '../utils/routeSchedule';

export interface PopupStop {
  location_id?: number | null;
  poi_name: string;
  arrival_time?: string | null;
  duration_minutes?: number | null;
  main_image?: string | null;
  category?: string | null;
  latitude?: number | null;
  longitude?: number | null;
}

const cache = new Map<number, POI>();
const C = { ink: '#1a2e2a', muted: '#64748b', accent: '#0d9e6e', soft: '#f0fdf8' };
const pill: React.CSSProperties = { fontSize: 11, fontWeight: 700, borderRadius: 999, padding: '2px 8px', background: '#f1f5f9', color: '#334155', whiteSpace: 'nowrap' };
const action: React.CSSProperties = {
  flex: 1, minHeight: 36, border: 'none', borderRadius: 10, fontSize: 13, fontWeight: 800, cursor: 'pointer',
  fontFamily: 'Heebo, sans-serif', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', textDecoration: 'none',
};

export default function StopPopup({ stop, index }: Readonly<{ stop: PopupStop; index: number }>) {
  const navigate = useNavigate();
  const id = stop.location_id ? Number(stop.location_id) : null;
  const [poi, setPoi] = useState<POI | null>(id ? cache.get(id) ?? null : null);
  const [loading, setLoading] = useState(!!id && !cache.has(id));

  useEffect(() => {
    if (!id || cache.has(id)) return;
    let alive = true;
    api.locations.get(String(id))
      .then(p => { cache.set(id, p); if (alive) setPoi(p); })
      .catch(() => { /* offline or gone: the stop's own data is still shown */ })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [id]);

  const image = stop.main_image || poi?.main_image || poi?.images?.[0] || null;
  const time = stop.arrival_time
    ? `${stop.arrival_time}–${fromMinutes(toMinutes(stop.arrival_time) + (stop.duration_minutes || 60))}`
    : null;
  const lat = stop.latitude ?? poi?.latitude;
  const lng = stop.longitude ?? poi?.longitude;
  const features = poi ? [
    poi.has_water ? 'מים' : null,
    poi.has_shade ? 'צל' : null,
    poi.accessible ? 'נגיש' : null,
  ].filter(Boolean) as string[] : [];
  const description = poi?.description?.trim();

  return (
    <div style={{ width: 260, direction: 'rtl', textAlign: 'right', fontFamily: 'Heebo, sans-serif' }}>
      {image && <img src={image} alt="" loading="lazy" decoding="async" style={{ width: '100%', height: 120, objectFit: 'cover', display: 'block' }} />}
      <div style={{ padding: '10px 12px 12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ minWidth: 22, height: 22, borderRadius: 11, background: C.accent, color: '#fff', fontSize: 12, fontWeight: 800, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{index + 1}</span>
          <div style={{ fontSize: 15, fontWeight: 800, color: C.ink, lineHeight: 1.3 }}>{stop.poi_name}</div>
        </div>
        <div style={{ fontSize: 12, color: C.muted, marginTop: 3 }}>
          {[stop.category || poi?.category, poi?.region].filter(Boolean).join(' · ')}
        </div>

        <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginTop: 8 }}>
          {time && <bdi dir="ltr" style={{ ...pill, background: C.soft, color: C.accent, fontVariantNumeric: 'tabular-nums' }}>{time}</bdi>}
          {poi?.difficulty && <span style={pill}>{poi.difficulty}</span>}
          {poi && hasAnyRating(poi) && <span style={pill}><RatingBadges place={poi} size={11} /></span>}
          {features.map(f => <span key={f} style={pill}>{f}</span>)}
        </div>

        {loading && <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 8 }}>טוען פרטים…</div>}
        {description && (
          <p style={{ fontSize: 12.5, color: '#334155', lineHeight: 1.55, margin: '8px 0 0', display: '-webkit-box', WebkitLineClamp: 4, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
            {description}
          </p>
        )}

        <div style={{ display: 'flex', gap: 6, marginTop: 10 }}>
          {id && (
            <button type="button" style={{ ...action, background: C.accent, color: '#fff' }} onClick={() => navigate(`/POIDetail?id=${id}`)}>
              לעמוד המקום
            </button>
          )}
          {lat != null && lng != null && Number.isFinite(lat) && Number.isFinite(lng) && (
            <a href={`https://waze.com/ul?ll=${lat},${lng}&navigate=yes`} target="_blank" rel="noopener noreferrer"
              style={{ ...action, background: '#f1f5f9', color: '#334155' }}>
              Waze
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
