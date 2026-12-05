// Build-it-yourself, map view: the tapped place's details in a card over the map — photos, rating,
// facts, a short description — with add / remove and a link to the full page.

import { Accessibility, Check, ChevronLeft, Clock, Droplets, MapPin, Plus, Star, Trees, X } from 'lucide-react';
import type { POI } from '../../api';
import { useLocation } from '../../hooks/useLocations';
import { C } from './ui';

export default function MapPreview({ place: listed, n, onToggle, onOpen, onClose }: Readonly<{
  place: POI;
  /** Its number in the route, 0 when not picked. */
  n: number;
  onToggle: () => void;
  onOpen: () => void;
  onClose: () => void;
}>) {
  // The region list leaves out the description and the gallery: load the full place (cached, and
  // shared with the place page).
  const { data: full, isLoading } = useLocation(listed.id);
  const place = full ?? listed;
  const picked = n > 0;

  const photos = [place.main_image, ...(place.images ?? [])].filter((u, i, a): u is string => !!u && a.indexOf(u) === i).slice(0, 6);
  const facts = [
    place.duration_minutes ? { Icon: Clock, label: `${place.duration_minutes} דק'`, color: C.muted } : null,
    place.has_water ? { Icon: Droplets, label: 'מים', color: '#0284c7' } : null,
    place.has_shade ? { Icon: Trees, label: 'צל', color: '#16a34a' } : null,
    place.accessible ? { Icon: Accessibility, label: 'נגיש', color: '#7c3aed' } : null,
  ].filter(Boolean) as { Icon: typeof Clock; label: string; color: string }[];

  return (
    <div role="dialog" aria-label={place.name}
      style={{ position: 'absolute', left: 10, right: 10, bottom: 10, zIndex: 1000, background: '#fff', borderRadius: 16, boxShadow: '0 8px 30px rgba(0,0,0,0.25)', overflow: 'hidden', direction: 'rtl', fontFamily: 'Heebo, sans-serif', animation: 'mapPreviewIn 0.18s ease' }}>
      <style>{'@keyframes mapPreviewIn { from { transform: translateY(12px); opacity: 0 } to { transform: none; opacity: 1 } }'}</style>

      {/* Photos */}
      {photos.length > 0 ? (
        <div style={{ display: 'flex', gap: 4, overflowX: 'auto', scrollSnapType: 'x mandatory', height: 120, background: '#e2e8f0' }}>
          {photos.map(src => (
            <img key={src} src={src} alt={place.name} loading="lazy" decoding="async"
              style={{ width: photos.length > 1 ? '72%' : '100%', height: '100%', objectFit: 'cover', flexShrink: 0, scrollSnapAlign: 'start', display: 'block' }}
              onError={e => { e.currentTarget.style.display = 'none'; }} />
          ))}
        </div>
      ) : (
        <div style={{ height: 56, background: C.soft, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <MapPin size={24} color={C.accent} strokeWidth={1.6} aria-hidden="true" />
        </div>
      )}
      <button type="button" onClick={onClose} aria-label="סגור"
        style={{ position: 'absolute', top: 8, left: 8, width: 30, height: 30, borderRadius: '50%', border: 'none', background: 'rgba(255,255,255,0.92)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 2px 6px rgba(0,0,0,0.15)' }}>
        <X size={16} color={C.ink} aria-hidden="true" />
      </button>
      {picked && (
        <span style={{ position: 'absolute', top: 8, right: 8, background: C.accent, color: '#fff', borderRadius: 999, padding: '3px 10px', fontSize: 11, fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          <Check size={12} strokeWidth={3} aria-hidden="true" /> עצירה {n} במסלול
        </span>
      )}

      <div style={{ padding: '10px 12px 12px' }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
          <div style={{ fontSize: 16, fontWeight: 800, color: C.ink, lineHeight: 1.25 }}>{place.name}</div>
          {place.average_rating > 0 && (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 13, fontWeight: 800, color: '#d97706', flexShrink: 0 }}>
              <Star size={13} fill="#fbbf24" color="#fbbf24" aria-hidden="true" />{place.average_rating.toFixed(1)}
            </span>
          )}
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, marginTop: 3, fontSize: 12, color: C.muted }}>
          <span>{[place.category, place.difficulty].filter(Boolean).join(' · ')}</span>
          {facts.map(f => (
            <span key={f.label} style={{ display: 'inline-flex', alignItems: 'center', gap: 3, color: f.color, fontWeight: 600 }}>
              <f.Icon size={13} aria-hidden="true" />{f.label}
            </span>
          ))}
        </div>

        {isLoading && !place.description ? (
          <div aria-hidden="true" style={{ display: 'grid', gap: 5, marginTop: 8 }}>
            {[100, 75].map(w => <div key={w} style={{ height: 10, width: `${w}%`, borderRadius: 5, background: '#eef2f1' }} />)}
          </div>
        ) : place.description ? (
          <p style={{ margin: '8px 0 0', fontSize: 12.5, color: '#334155', lineHeight: 1.55, display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{place.description}</p>
        ) : null}

        <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
          <button type="button" onClick={onToggle}
            style={{ flex: 3, padding: '10px', borderRadius: 12, fontSize: 14, fontWeight: 800, cursor: 'pointer', fontFamily: 'Heebo, sans-serif', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
              ...(picked
                ? { border: `1.5px solid ${C.line}`, background: '#fff', color: C.muted }
                : { border: 'none', background: C.grad, color: '#fff' }) }}>
            {picked ? <><X size={16} aria-hidden="true" /> הסרה מהמסלול</> : <><Plus size={17} aria-hidden="true" /> הוספה למסלול</>}
          </button>
          <button type="button" onClick={onOpen}
            style={{ flex: 2, padding: '10px', borderRadius: 12, border: `1.5px solid ${C.accent}`, background: '#fff', color: C.accent, fontSize: 13, fontWeight: 800, cursor: 'pointer', fontFamily: 'Heebo, sans-serif', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4 }}>
            לכל הפרטים <ChevronLeft size={15} aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
