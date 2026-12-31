// Build-it-yourself, step 2: browse the region's places as cards (or on a map), open one's page to
// read about it, and add it to the route. Picks live in the shared trip bucket, so places added in
// Explore show up here too. Then build — with the trip agents (Smart Build) or by distance.

import { useEffect, useMemo, useState } from 'react';
import {
  Accessibility, ChevronDown, ChevronUp, Clock, Droplets, List, Map as MapIcon, MapPin, Plus,
  Route, Search, Trees, X,
} from 'lucide-react';
import type { POI, Region } from '../../api';
import PlacePickerMap from '../PlacePickerMap';
import MapPreview from './MapPreview';
import PlaceSearchBox from '../PlaceSearchBox';
import RatingBadges from '../RatingBadges';
import TimeField from '../TimeField';
import { haversineKm } from '../../utils/routeSchedule';
import { C, chip } from './ui';

/** Smart Build accepts up to 15 places (POST /api/trip-bucket/smart-build). */
export const SMART_BUILD_MAX = 15;

/** Cards rendered at first; more on demand (the largest region has ~480 places). */
const PAGE = 30;

type Attr = 'water' | 'shade' | 'accessible';
const ATTRS: { key: Attr; label: string; Icon: typeof Droplets; test: (p: POI) => boolean }[] = [
  { key: 'water', label: 'מים', Icon: Droplets, test: p => !!p.has_water },
  { key: 'shade', label: 'צל', Icon: Trees, test: p => !!p.has_shade },
  { key: 'accessible', label: 'נגיש', Icon: Accessibility, test: p => !!p.accessible },
];

type Sort = 'recommended' | 'near' | 'name';

function recommendedScore(p: POI): number {
  return (p.is_featured ? 10 : 0) + (p.average_rating || 0) + (p.main_image ? 1 : 0) + (p.description ? 0.5 : 0);
}

function distanceKm(p: POI, start: { lat: number; lng: number }): number {
  return haversineKm({ lat: p.latitude, lng: p.longitude }, start);
}

function formatKm(km: number): string {
  return km < 10 ? `${km.toFixed(1)} ק"מ` : `${Math.round(km)} ק"מ`;
}

export default function PlacesStep({
  region, places, loading, picked, start, dayStart, onDayStart, onToggle, onClear, onChangeRegion, onOpenPlace, onBuildSmart, onBuildDistance,
}: Readonly<{
  region: Region | null;
  places: POI[];
  loading: boolean;
  picked: POI[];
  start: { lat: number; lng: number } | null;
  /** When the user leaves, for both ways to build. */
  dayStart: string;
  onDayStart: (hhmm: string) => void;
  onToggle: (p: POI) => void;
  onClear: () => void;
  onChangeRegion: () => void;
  /** Opens the place's own page; picks are in the trip bucket and the region is in the URL, so back returns here. */
  onOpenPlace: (p: POI) => void;
  onBuildSmart: () => void;
  onBuildDistance: () => void;
}>) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [attrs, setAttrs] = useState<Set<Attr>>(new Set());
  const [sort, setSort] = useState<Sort>(start ? 'near' : 'recommended');
  const [view, setView] = useState<'list' | 'map'>('list');
  const [focus, setFocus] = useState<POI | null>(null);
  // The place tapped on the map, shown in a card over it.
  const [preview, setPreview] = useState<POI | null>(null);
  const [shown, setShown] = useState(PAGE);
  const [pickedOpen, setPickedOpen] = useState(false);

  // Most common categories first; the long tail stays reachable through search.
  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of places) if (p.category) counts.set(p.category, (counts.get(p.category) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([c]) => c);
  }, [places]);

  const visible = useMemo(() => {
    const q = search.trim();
    const list = places.filter(p =>
      (!q || p.name.includes(q) || (p.category ?? '').includes(q))
      && (!category || p.category === category)
      && ATTRS.every(a => !attrs.has(a.key) || a.test(p)));
    if (sort === 'near' && start) return list.sort((a, b) => distanceKm(a, start) - distanceKm(b, start));
    if (sort === 'name') return list.sort((a, b) => a.name.localeCompare(b.name, 'he'));
    return list.sort((a, b) => recommendedScore(b) - recommendedScore(a));
  }, [places, search, category, attrs, sort, start]);

  // A new filter or sort starts from the top of the list again.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { setShown(PAGE); }, [search, category, attrs, sort, places]);

  const visibleIds = useMemo(() => new Set(visible.map(p => p.id)), [visible]);
  const pickedIndex = useMemo(() => new Map(picked.map((p, i) => [p.id, i + 1])), [picked]);

  const toggleAttr = (a: Attr) => setAttrs(prev => { const n = new Set(prev); if (n.has(a)) n.delete(a); else n.add(a); return n; });
  const clearFilters = () => { setSearch(''); setCategory(''); setAttrs(new Set()); };
  const filtersActive = !!search.trim() || !!category || attrs.size > 0;
  const canBuild = picked.length >= 2;
  const smartDisabled = !canBuild || picked.length > SMART_BUILD_MAX;

  /** A name picked in the search joins the route, also from another region; it never takes one out. */
  const pickByName = (p: POI) => { if (!pickedIndex.has(p.id)) onToggle(p); setSearch(''); };

  const showOnMap = (p: POI) => { setFocus(p); setPreview(p); setView('map'); globalThis.scrollTo({ top: 0, behavior: 'smooth' }); };

  return (
    <>
      {/* Title */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, marginBottom: 12 }}>
        <div>
          <div style={{ fontSize: 17, fontWeight: 800, color: C.ink }}>מה בא לכם לראות ב{region?.name}?</div>
          <div style={{ fontSize: 12, color: C.muted }}>{loading ? 'טוען מקומות...' : `${places.length} מקומות · לחצו על מקום לכל הפרטים`}</div>
        </div>
        <button type="button" onClick={onChangeRegion}
          style={{ background: 'none', border: 'none', color: C.accent, fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'Heebo, sans-serif', flexShrink: 0 }}>שנה אזור</button>
      </div>

      {/* Search + list/map toggle */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
        <PlaceSearchBox value={search} onChange={setSearch} onPick={pickByName} region={region?.name}
          hint={p => (pickedIndex.has(p.id) ? 'כבר במסלול' : 'הוספה')}
          label="חיפוש מקום" placeholder="חיפוש מקום..."
          boxStyle={{ flex: 1, display: 'flex', alignItems: 'center', gap: 8, background: '#fff', border: `1.5px solid ${C.line}`, borderRadius: 14, padding: '9px 12px', minWidth: 0 }}
          inputStyle={{ flex: 1, border: 'none', background: 'transparent', outline: 'none', fontSize: 14, fontFamily: 'Heebo, sans-serif', color: C.ink, minWidth: 0 }}
          before={<Search size={16} color={C.faint} aria-hidden="true" />}
          after={search && (
            <button type="button" onClick={() => setSearch('')} aria-label="נקה חיפוש" style={{ border: 'none', background: 'none', cursor: 'pointer', padding: 0, display: 'flex' }}>
              <X size={16} color={C.faint} aria-hidden="true" />
            </button>
          )} />
        <div role="group" aria-label="תצוגה" style={{ display: 'flex', background: '#fff', border: `1.5px solid ${C.line}`, borderRadius: 14, padding: 3, flexShrink: 0 }}>
          {([['list', List, 'רשימה'], ['map', MapIcon, 'מפה']] as const).map(([v, Icon, label]) => (
            <button key={v} type="button" onClick={() => setView(v)} aria-pressed={view === v}
              style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '6px 10px', borderRadius: 11, border: 'none', cursor: 'pointer', fontFamily: 'Heebo, sans-serif', fontSize: 12, fontWeight: 700,
                background: view === v ? C.accent : 'transparent', color: view === v ? '#fff' : C.muted }}>
              <Icon size={14} aria-hidden="true" />{label}
            </button>
          ))}
        </div>
      </div>

      {/* Filters */}
      <div style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 4, marginBottom: 8 }}>
        <button type="button" style={chip(!category)} onClick={() => setCategory('')}>הכל</button>
        {categories.map(c => <button key={c} type="button" style={chip(category === c)} onClick={() => setCategory(category === c ? '' : c)}>{c}</button>)}
        <span aria-hidden="true" style={{ width: 1, background: C.line, margin: '0 4px', flexShrink: 0 }} />
        {ATTRS.map(a => (
          <button key={a.key} type="button" style={chip(attrs.has(a.key))} aria-pressed={attrs.has(a.key)} onClick={() => toggleAttr(a.key)}>
            <a.Icon size={13} aria-hidden="true" />{a.label}
          </button>
        ))}
      </div>

      {/* Sort (list only) */}
      {view === 'list' && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
          <span style={{ fontSize: 12, color: C.faint }}>{loading ? '' : `${visible.length} מקומות`}</span>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: C.muted }}>
            מיון:
            <select value={sort} onChange={e => setSort(e.target.value as Sort)}
              style={{ border: `1.5px solid ${C.line}`, borderRadius: 10, padding: '4px 8px', fontSize: 12, fontFamily: 'Heebo, sans-serif', color: C.ink, background: '#fff' }}>
              <option value="recommended">מומלצים</option>
              {start && <option value="near">הכי קרוב אליי</option>}
              <option value="name">לפי שם</option>
            </select>
          </label>
        </div>
      )}

      {view === 'map' && (
        <div style={{ marginBottom: 10, position: 'relative' }}>
          <PlacePickerMap
            places={places}
            visibleIds={visibleIds}
            picked={picked}
            start={start}
            focus={focus}
            activeId={preview?.id ?? null}
            height={460}
            fallback={region ? { lat: region.center_lat, lng: region.center_lng, zoom: region.zoom || 10 } : null}
            onSelect={setPreview}
          />
          {preview && (
            <MapPreview key={preview.id} place={preview} n={pickedIndex.get(preview.id) ?? 0}
              onToggle={() => onToggle(preview)} onOpen={() => onOpenPlace(preview)} onClose={() => setPreview(null)} />
          )}
        </div>
      )}

      {/* List */}
      {view === 'list' && (loading ? (
        <div style={{ display: 'grid', gap: 10 }} aria-hidden="true">
          {Array.from({ length: 5 }, (_, i) => <div key={i} style={{ height: 112, borderRadius: 16, background: '#e8eeec' }} />)}
        </div>
      ) : visible.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '28px 16px', color: C.muted, fontSize: 14 }}>
          {places.length === 0 ? 'לא מצאנו מקומות באזור הזה' : 'אין מקומות שמתאימים לסינון'}
          {filtersActive && (
            <div style={{ marginTop: 10 }}>
              <button type="button" style={chip(false)} onClick={clearFilters}>נקה סינון</button>
            </div>
          )}
        </div>
      ) : (
        <>
          <ul className="cards-2col" style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 10 }}>
            {visible.slice(0, shown).map(p => (
              <li key={p.id}>
                <PlaceRow place={p} n={pickedIndex.get(p.id) ?? 0} start={start}
                  onOpen={() => onOpenPlace(p)} onToggle={() => onToggle(p)} onMap={() => showOnMap(p)} />
              </li>
            ))}
          </ul>
          {visible.length > shown && (
            <button type="button" onClick={() => setShown(s => s + PAGE)}
              style={{ ...chip(false), margin: '14px auto 0', display: 'flex', padding: '9px 18px', fontSize: 13 }}>
              הצג עוד {Math.min(PAGE, visible.length - shown)} מקומות
            </button>
          )}
        </>
      ))}

      {/* Spacer so the fixed bar doesn't cover the last places */}
      <div style={{ height: picked.length ? (pickedOpen ? 240 : 190) : 80 }} />

      {/* Bottom bar: what's picked + build. Sits just above the app's bottom nav (Layout: 72px + safe area). */}
      <div style={{ position: 'fixed', bottom: 'calc(80px + env(safe-area-inset-bottom, 0px))', left: 0, right: 0, zIndex: 1500, padding: '0 12px', pointerEvents: 'none' }}>
        <div className="build-bar" style={{ maxWidth: 576, margin: '0 auto', background: '#fff', borderRadius: 18, boxShadow: '0 -4px 30px rgba(0,0,0,0.15)', padding: '10px 12px 12px', pointerEvents: 'auto', direction: 'rtl' }}>
          {picked.length === 0 ? (
            <div style={{ fontSize: 13, color: C.muted, textAlign: 'center', padding: '4px 0', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
              <Plus size={15} color={C.accent} aria-hidden="true" /> הוסיפו לפחות 2 מקומות כדי לבנות מסלול
            </div>
          ) : (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                <button type="button" onClick={() => setPickedOpen(o => !o)} aria-expanded={pickedOpen}
                  style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1, minWidth: 0, background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontFamily: 'Heebo, sans-serif' }}>
                  <span style={{ display: 'flex', flexShrink: 0 }}>
                    {picked.slice(0, 4).map((p, i) => (
                      <span key={p.id} style={{ width: 30, height: 30, borderRadius: '50%', border: '2px solid #fff', marginInlineStart: i ? -10 : 0, background: C.soft, overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 1px 4px rgba(0,0,0,0.15)' }}>
                        {p.main_image
                          ? <img loading="lazy" decoding="async" src={p.main_image} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                          : <MapPin size={14} color={C.accent} aria-hidden="true" />}
                      </span>
                    ))}
                  </span>
                  <span style={{ fontSize: 14, fontWeight: 800, color: C.ink }}>{picked.length === 1 ? 'מקום אחד במסלול' : `${picked.length} מקומות במסלול`}</span>
                  {pickedOpen ? <ChevronDown size={16} color={C.muted} aria-hidden="true" /> : <ChevronUp size={16} color={C.muted} aria-hidden="true" />}
                </button>
                <button type="button" onClick={onClear} style={{ border: 'none', background: 'none', color: C.faint, fontSize: 12, cursor: 'pointer', fontFamily: 'Heebo, sans-serif', flexShrink: 0 }}>נקה</button>
              </div>

              {pickedOpen && (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10, maxHeight: 96, overflowY: 'auto' }}>
                  {picked.map((p, i) => (
                    <span key={p.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 2, background: C.soft, color: C.accent, borderRadius: 999, padding: '3px 4px 3px 10px', fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap' }}>
                      {i + 1}. {p.name}
                      <button type="button" onClick={() => onToggle(p)} aria-label={`הסר את ${p.name}`}
                        style={{ border: 'none', background: 'none', cursor: 'pointer', padding: '0 4px', display: 'flex' }}>
                        <X size={13} color={C.accent} aria-hidden="true" />
                      </button>
                    </span>
                  ))}
                </div>
              )}

              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10, fontSize: 13, fontWeight: 700, color: C.muted }}>
                <Clock size={14} aria-hidden="true" /> שעת יציאה
                <TimeField label="שעת יציאה" idPrefix="build-start" value={dayStart} onChange={onDayStart}
                  style={{ border: `1.5px solid ${C.line}`, borderRadius: 10, padding: '2px 8px', color: C.ink, background: '#fff' }} />
              </div>

              <div style={{ display: 'flex', gap: 8 }}>
                <BuildButton primary disabled={smartDisabled} onClick={onBuildSmart} emoji="🤖"
                  label="בנייה חכמה"
                  sub={!canBuild ? 'עוד מקום אחד' : picked.length > SMART_BUILD_MAX ? `עד ${SMART_BUILD_MAX} מקומות` : 'לפי שעות היום ומזג האוויר'} />
                <BuildButton disabled={!canBuild} onClick={onBuildDistance} Icon={Route}
                  label="לפי מרחק" sub="הדרך הקצרה ביותר" />
              </div>
            </>
          )}
        </div>
      </div>

    </>
  );
}

function PlaceRow({ place: p, n, start, onOpen, onToggle, onMap }: Readonly<{
  place: POI; n: number; start: { lat: number; lng: number } | null;
  onOpen: () => void; onToggle: () => void; onMap: () => void;
}>) {
  const sel = n > 0;
  const meta = [p.category, start ? formatKm(distanceKm(p, start)) : ''].filter(Boolean).join(' · ');
  return (
    <div style={{ display: 'flex', gap: 12, background: '#fff', borderRadius: 16, padding: 10, boxShadow: '0 2px 10px rgba(0,0,0,0.05)', outline: sel ? `2px solid ${C.accent}` : 'none', outlineOffset: -2 }}>
      <button type="button" onClick={onOpen} aria-label={`פרטים על ${p.name}`}
        style={{ flex: 1, display: 'flex', gap: 12, background: 'none', border: 'none', padding: 0, cursor: 'pointer', textAlign: 'right', fontFamily: 'Heebo, sans-serif', minWidth: 0, alignItems: 'stretch' }}>
        <span style={{ width: 92, height: 92, borderRadius: 12, overflow: 'hidden', flexShrink: 0, background: C.soft, display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative' }}>
          {p.main_image
            ? <img src={p.main_image} alt="" loading="lazy" decoding="async" style={{ width: '100%', height: '100%', objectFit: 'cover' }} onError={e => { e.currentTarget.style.display = 'none'; }} />
            : <MapPin size={26} color={C.accent} strokeWidth={1.6} aria-hidden="true" />}
          {/* Real ratings only (Google / Router users, labelled); average_rating is a ranking score. */}
          <RatingBadges place={p} tone="dark" size={11} style={{ position: 'absolute', bottom: 5, right: 5 }} />
        </span>
        <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3 }}>
          <span style={{ fontSize: 15, fontWeight: 800, color: C.ink, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name}</span>
          <span style={{ fontSize: 11, color: C.faint }}>{meta}</span>
          <span style={{ display: 'flex', gap: 8, marginTop: 'auto', color: C.faint, fontSize: 11, alignItems: 'center' }}>
            {p.duration_minutes ? <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}><Clock size={12} aria-hidden="true" />{p.duration_minutes} דק'</span> : null}
            {p.has_water && <span title="מים" style={{ display: 'inline-flex' }}><Droplets size={13} color="#0284c7" aria-label="מים" /></span>}
            {p.has_shade && <span title="צל" style={{ display: 'inline-flex' }}><Trees size={13} color="#16a34a" aria-label="צל" /></span>}
            {p.accessible && <span title="נגיש" style={{ display: 'inline-flex' }}><Accessibility size={13} color="#7c3aed" aria-label="נגיש" /></span>}
          </span>
        </span>
      </button>
      <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', alignItems: 'center', flexShrink: 0 }}>
        <button type="button" onClick={onToggle} aria-pressed={sel} aria-label={`${sel ? 'הסר' : 'הוסף'} את ${p.name} ${sel ? 'מהמסלול' : 'למסלול'}`}
          style={{ width: 38, height: 38, borderRadius: '50%', border: sel ? 'none' : `2px solid ${C.accent}`, background: sel ? C.accent : '#fff', color: sel ? '#fff' : C.accent, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, fontWeight: 800, fontFamily: 'Heebo, sans-serif' }}>
          {sel ? n : <Plus size={20} aria-hidden="true" />}
        </button>
        <button type="button" onClick={onMap} aria-label={`הצג את ${p.name} על המפה`} title="הצג על המפה"
          style={{ width: 32, height: 32, borderRadius: 10, border: `1.5px solid ${C.line}`, background: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <MapPin size={15} color={C.muted} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

function BuildButton({ primary, disabled, onClick, Icon, emoji, label, sub }: Readonly<{
  primary?: boolean; disabled: boolean; onClick: () => void; label: string; sub: string;
  /** A line icon, or an emoji (the agents keep their 🤖). */
  Icon?: typeof Route; emoji?: string;
}>) {
  const style: React.CSSProperties = primary
    ? { flex: 3, border: 'none', background: disabled ? C.line : C.grad, color: disabled ? C.faint : '#fff' }
    : { flex: 2, border: `2px solid ${disabled ? C.line : C.accent}`, background: '#fff', color: disabled ? C.faint : C.accent };
  return (
    <button type="button" onClick={onClick} disabled={disabled}
      style={{ ...style, padding: '8px 10px', borderRadius: 14, cursor: disabled ? 'not-allowed' : 'pointer', fontFamily: 'Heebo, sans-serif', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1 }}>
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 14, fontWeight: 800 }}>{emoji ? <span aria-hidden="true">{emoji}</span> : Icon && <Icon size={16} aria-hidden="true" />}{label}</span>
      <span style={{ fontSize: 10.5, fontWeight: 600, opacity: 0.85 }}>{sub}</span>
    </button>
  );
}
