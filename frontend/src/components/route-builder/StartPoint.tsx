// Build-it-yourself: where the day starts. Optional. Type a town or address (or paste coordinates /
// a Google Maps link), or use the current location.

import { useEffect, useRef, useState } from 'react';
import { LocateFixed, MapPin, Navigation, Search, X } from 'lucide-react';
import { parseCoordinates, searchPlaces, type PlaceMatch } from '../../utils/geocode';
import type { LatLng } from '../../utils/types';
import { C } from './ui';

const spinner = (color: string, size: number): React.CSSProperties => ({
  width: size, height: size, border: `2px solid ${color}33`, borderTopColor: color, borderRadius: '50%',
  display: 'inline-block', animation: 'spin 0.7s linear infinite', flexShrink: 0,
});

const START_TEXTS = {
  title: 'מאיפה יוצאים?', hint: 'לא חובה · נסדר את האזורים לפי מרחק', chosen: 'יוצאים מ', note: 'האזורים מסודרים לפי המרחק מכאן',
  search: 'חיפוש נקודת יציאה', change: 'שנה נקודת יציאה',
};

export default function StartPoint({ start, label, geoLoading, geoError, onLocate, onPick, onClear, texts = START_TEXTS }: Readonly<{
  start: LatLng | null;
  /** What the start point is called ("המיקום שלכם", "מצפה רמון"). */
  label: string;
  geoLoading: boolean;
  geoError: string;
  /** Missing: no "my location" button. */
  onLocate?: () => void;
  onPick: (point: LatLng, label: string) => void;
  onClear: () => void;
  /** For asking about another point (e.g. where the day ends). */
  texts?: typeof START_TEXTS;
}>) {
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [matches, setMatches] = useState<PlaceMatch[]>([]);
  const [error, setError] = useState('');
  const abortRef = useRef<AbortController | null>(null);
  useEffect(() => () => abortRef.current?.abort(), []);

  const pick = (point: LatLng, name: string) => {
    onPick(point, name);
    setQuery(''); setMatches([]); setError('');
  };

  const submit = async () => {
    const q = query.trim();
    if (!q || searching) return;
    setError(''); setMatches([]);
    const coords = parseCoordinates(q);
    if (coords) { pick(coords, 'הנקודה שבחרתם'); return; }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setSearching(true);
    const found = await searchPlaces(q, controller.signal);
    if (controller.signal.aborted) return;
    setSearching(false);
    if (found.length === 0) setError('לא מצאנו את המקום. נסו שם של יישוב, כתובת או קישור מגוגל מפות.');
    else if (found.length === 1) pick(found[0], found[0].name);
    else setMatches(found);
  };

  if (start) {
    return (
      <div style={{ background: '#fff', borderRadius: 16, padding: '10px 12px', boxShadow: '0 2px 8px rgba(0,0,0,0.04)', display: 'flex', alignItems: 'center', gap: 12 }}>
        <span style={{ width: 38, height: 38, borderRadius: 12, background: '#eff6ff', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
          <Navigation size={18} color="#2563eb" aria-hidden="true" />
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 14, fontWeight: 800, color: '#2563eb', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{texts.chosen}{label}</div>
          <div style={{ fontSize: 12, color: C.muted }}>{texts.note}</div>
        </div>
        <button type="button" onClick={onClear} aria-label={texts.change}
          style={{ padding: '7px 10px', borderRadius: 10, border: `1.5px solid ${C.line}`, background: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0, fontSize: 12, fontWeight: 700, color: C.muted, fontFamily: 'Heebo, sans-serif' }}>
          <X size={14} aria-hidden="true" /> שינוי
        </button>
      </div>
    );
  }

  return (
    <div style={{ background: '#fff', borderRadius: 16, padding: 12, boxShadow: '0 2px 8px rgba(0,0,0,0.04)' }}>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8, marginBottom: 8 }}>
        <span style={{ fontSize: 14, fontWeight: 800, color: C.ink }}>{texts.title}</span>
        <span style={{ fontSize: 11, color: C.faint }}>{texts.hint}</span>
      </div>

      <form onSubmit={e => { e.preventDefault(); submit(); }} style={{ display: 'flex', gap: 8 }}>
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 8, border: `1.5px solid ${error ? '#fca5a5' : C.line}`, borderRadius: 12, padding: '0 10px', background: '#f8fafc', minWidth: 0 }}>
          {searching ? <span aria-hidden="true" style={spinner(C.accent, 15)} /> : <Search size={15} color={C.faint} aria-hidden="true" />}
          <input value={query} onChange={e => { setQuery(e.target.value); setError(''); }}
            placeholder="יישוב, כתובת או קישור מגוגל מפות" aria-label={texts.search} enterKeyHint="search"
            style={{ flex: 1, minWidth: 0, border: 'none', background: 'transparent', outline: 'none', padding: '10px 0', fontSize: 14, fontFamily: 'Heebo, sans-serif', color: C.ink }} />
          {query && !searching && (
            <button type="submit" style={{ border: 'none', background: 'none', color: C.accent, fontSize: 13, fontWeight: 800, cursor: 'pointer', fontFamily: 'Heebo, sans-serif', padding: 0 }}>חפשו</button>
          )}
        </div>
        {onLocate && <button type="button" onClick={onLocate} disabled={geoLoading} title="המיקום הנוכחי שלי"
          style={{ padding: '0 12px', border: `1.5px solid ${C.accent}`, borderRadius: 12, background: C.soft, color: C.accent, fontSize: 13, fontWeight: 800, cursor: geoLoading ? 'default' : 'pointer', fontFamily: 'Heebo, sans-serif', display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0, whiteSpace: 'nowrap' }}>
          {geoLoading ? <span aria-hidden="true" style={spinner(C.accent, 14)} /> : <LocateFixed size={15} aria-hidden="true" />}
          {geoLoading ? 'מאתר...' : 'המיקום שלי'}
        </button>}
      </form>

      {(error || geoError) && <div role="alert" style={{ marginTop: 8, fontSize: 12, color: '#dc2626' }}>{error || geoError}</div>}

      {matches.length > 0 && (
        <ul aria-label="תוצאות" style={{ listStyle: 'none', margin: '8px 0 0', padding: 0, border: `1px solid ${C.line}`, borderRadius: 12, overflow: 'hidden' }}>
          {matches.map((m, i) => (
            <li key={`${m.lat},${m.lng}`} style={{ borderTop: i ? `1px solid ${C.line}` : 'none' }}>
              <button type="button" onClick={() => pick(m, m.name)} className="sp-match"
                style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 10, padding: '9px 12px', border: 'none', background: '#fff', cursor: 'pointer', textAlign: 'right', fontFamily: 'Heebo, sans-serif' }}>
                <MapPin size={15} color={C.accent} aria-hidden="true" style={{ flexShrink: 0 }} />
                <span style={{ minWidth: 0 }}>
                  <span style={{ display: 'block', fontSize: 13, fontWeight: 700, color: C.ink }}>{m.name}</span>
                  {m.detail && <span style={{ display: 'block', fontSize: 11, color: C.faint, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.detail}</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <style>{'.sp-match:hover { background: #f0fdf8 !important; }'}</style>
    </div>
  );
}
