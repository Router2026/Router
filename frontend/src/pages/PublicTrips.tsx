// src/pages/PublicTrips.tsx — the community's published routes.
//
// Search, filters and order run on the server; the page never re-sorts what it loaded, so scrolling
// doesn't reshuffle it. The search and the filters live in the address, so coming back from a route
// (or sending the link) keeps them. The viewer's position never does.

import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Mountain, Plus, RefreshCw, SlidersHorizontal, Sparkles, X } from 'lucide-react';
import { toast } from 'sonner';
import { api, type RouteSort, type RouteSuggestion } from '../api';
import { TRIP_DIFFICULTIES, TRIP_TYPES } from '../components/RouteReview';
import NotificationBell from '../components/NotificationBell';
import AiRouteSearch from '../components/community/AiRouteSearch';
import RouteSearchBox from '../components/community/RouteSearchBox';
import TripCard, { CardSkeleton } from '../components/community/TripCard';
import { C, groupLabel } from '../components/community/routeFacts';
import { useRegions } from '../hooks/useLocations';
import { usePublicTripsInfinite, type PublicTripFilters } from '../hooks/useTrips';
import { findMe } from '../utils/nearMe';
import { TRIP_STYLES } from '../utils/tripStyles';

const DURATIONS = [['short', 'עד שעתיים'], ['half', 'חצי יום'], ['full', 'יום שלם']] as const;
const MAX_KM = [20, 50, 100] as const;
const WITHIN_KM = [15, 30, 60] as const;
const SORTS: [RouteSort, string][] = [['relevance', 'רלוונטיות'], ['new', 'חדשים'], ['top', 'מובילים'], ['rating', 'דירוג'], ['duration', 'משך, מהקצר'], ['near', 'קרוב אליי']];
const FILTER_KEYS = ['region', 'difficulty', 'duration', 'max_km', 'within_km', 'style', 'group_type'] as const;
type FilterKey = (typeof FILTER_KEYS)[number];

const chip = (active: boolean, color: string = '#047857'): CSSProperties => ({
  minHeight: 36, padding: '6px 14px', borderRadius: 999, border: `1.5px solid ${active ? color : C.line}`,
  background: active ? color : '#fff', color: active ? '#fff' : '#475569', fontSize: 13, fontWeight: 700,
  cursor: 'pointer', fontFamily: 'Heebo, sans-serif', whiteSpace: 'nowrap',
});

function FilterGroup({ label, children }: Readonly<{ label: string; children: ReactNode }>) {
  return (
    <div role="group" aria-label={label}>
      <div style={{ fontSize: 12, fontWeight: 800, color: C.muted, marginBottom: 6 }}>{label}</div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>{children}</div>
    </div>
  );
}

const countText = (n: number) => (n === 0 ? 'לא נמצאו מסלולים' : n === 1 ? 'נמצא מסלול אחד' : `נמצאו ${n} מסלולים`);

export default function PublicTrips() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { data: regionList = [] } = useRegions();
  const [searchText, setSearchText] = useState(params.get('q') ?? '');
  const [showFilters, setShowFilters] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [me, setMe] = useState<{ lat: number; lng: number } | null>(null);
  const [locating, setLocating] = useState(false);
  // "New" badges and "2 hours ago" are relative to when the feed was loaded.
  const [now] = useState(() => Date.now());

  const q = params.get('q') ?? '';
  const get = (k: FilterKey) => params.get(k) ?? '';
  const update = (changes: Record<string, string>) => setParams(prev => {
    const next = new URLSearchParams(prev);
    for (const [k, v] of Object.entries(changes)) if (v) next.set(k, v); else next.delete(k);
    return next;
  }, { replace: true });
  const toggle = (k: FilterKey, v: string) => update({ [k]: get(k) === v ? '' : v });

  // The search follows the typing, a moment after it stops.
  useEffect(() => {
    const text = searchText.trim();
    if (text === q) return;
    const t = setTimeout(() => update({ q: text }), 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchText]);

  const asked = SORTS.find(([k]) => k === params.get('sort'))?.[0];
  // By distance only with a position; a link that asks for it falls back.
  const sort: RouteSort = asked && !(asked === 'near' && !me) && !(asked === 'relevance' && !q) ? asked : q ? 'relevance' : 'new';
  const near = me && (sort === 'near' || get('within_km'));
  const filters: PublicTripFilters = {
    q: q || undefined, region: get('region') || undefined, difficulty: get('difficulty') || undefined, style: get('style') || undefined,
    group_type: get('group_type') || undefined, duration: (get('duration') || undefined) as PublicTripFilters['duration'],
    max_km: Number(get('max_km')) || undefined, sort,
    ...(near ? { lat: me.lat, lng: me.lng, within_km: Number(get('within_km')) || undefined } : {}),
  };
  const { data, isLoading, isError, refetch, isFetching, fetchNextPage, hasNextPage, isFetchingNextPage } = usePublicTripsInfinite(filters);
  const { data: popular } = useQuery({ queryKey: ['publicTrips', 'popular'], queryFn: () => api.publicTrips.popular(), staleTime: 10 * 60_000, retry: false });

  // Pages can overlap when routes are published while scrolling: show each once.
  const trips = useMemo(() => {
    const seen = new Set<number>();
    return (data?.pages.flatMap(p => p.items) ?? []).filter(t => !seen.has(t.id) && seen.add(t.id));
  }, [data]);
  const first = data?.pages[0];

  const sentinelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el) return;
    const io = new IntersectionObserver(entries => {
      if (entries[0]?.isIntersecting && hasNextPage && !isFetchingNextPage) fetchNextPage();
    }, { rootMargin: '400px' });
    io.observe(el);
    return () => io.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  /** Runs only after a tap: the browser asks for the position then, and not before. */
  const withPosition = async (then: () => void) => {
    if (me) { then(); return; }
    setLocating(true);
    try { const p = await findMe(); setMe({ lat: p.lat, lng: p.lng }); then(); }
    catch (err) { toast.error(err instanceof Error ? err.message : 'לא הצלחנו לאתר את המיקום'); }
    finally { setLocating(false); }
  };
  const chooseSort = (s: RouteSort) => (s === 'near' ? withPosition(() => update({ sort: s })) : update({ sort: s }));

  const label = (k: FilterKey, v: string): string => {
    if (k === 'duration') return DURATIONS.find(([id]) => id === v)?.[1] ?? v;
    if (k === 'max_km') return `עד ${v} ק״מ נסיעה`;
    if (k === 'within_km') return `עד ${v} ק״מ ממני`;
    if (k === 'group_type') return groupLabel(v) ?? v;
    return v;
  };
  const active = FILTER_KEYS.filter(k => get(k) && (k !== 'within_km' || me));
  const narrowing = active.length > 0 || !!q;
  const clearFilters = Object.fromEntries(FILTER_KEYS.map(k => [k, '']));
  const clearAll = () => { setSearchText(''); update({ ...clearFilters, q: '', sort: '' }); };
  const searchFor = (text: string) => { setSearchText(text); update({ q: text }); };
  const pick = (s: RouteSuggestion) => (s.type === 'route' && s.route_id ? navigate(`/trips/${s.route_id}`) : searchFor(s.text));

  const regionNames = useMemo(() => regionList.map(r => r.name).sort((a, b) => a.localeCompare(b, 'he')), [regionList]);
  const ideas = popular?.popular.length ? popular.popular : popular?.topics ?? [];

  return (
    <div style={{ background: C.bg, minHeight: '100vh', direction: 'rtl', paddingBottom: 96, fontFamily: 'Heebo, sans-serif' }}>
      <header style={{ background: '#047857', padding: '24px 16px 20px' }}>
        <div style={{ maxWidth: 1180, margin: '0 auto', display: 'flex', alignItems: 'center', gap: 8 }}>
          <div style={{ flex: '1 1 0', minWidth: 0 }}>
            <h1 style={{ margin: 0, fontSize: 'clamp(20px, 5.4vw, 26px)', fontWeight: 800, color: '#fff' }}>מסלולים מהקהילה</h1>
            <p style={{ margin: '4px 0 0', fontSize: 14, color: '#d1fae5' }}>מסלולים שמטיילים בנו, טיילו ופרסמו</p>
          </div>
          <button type="button" onClick={() => navigate('/MyTrips')}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minHeight: 44, flexShrink: 0, padding: '0 14px', borderRadius: 12, border: 'none', background: '#fff', color: C.deep, fontWeight: 800, fontSize: 14, cursor: 'pointer', fontFamily: 'inherit' }}>
            <Plus size={16} aria-hidden="true" /> פרסום
          </button>
          <NotificationBell color="#fff" />
        </div>
      </header>

      <div style={{ position: 'sticky', top: 0, zIndex: 20, background: C.bg, borderBottom: `1px solid ${C.line}` }}>
        <div style={{ maxWidth: 1180, margin: '0 auto', padding: '10px 16px', display: 'flex', gap: 8, alignItems: 'center' }}>
          <RouteSearchBox value={searchText} onChange={setSearchText} onPick={pick} />
          <button type="button" onClick={() => setShowFilters(v => !v)} aria-expanded={showFilters} aria-controls="pt-filters"
            style={{ ...chip(showFilters || active.length > 0), minHeight: 46, borderRadius: 12, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <SlidersHorizontal size={15} aria-hidden="true" /> סינון{active.length > 0 ? ` (${active.length})` : ''}
          </button>
        </div>
      </div>

      <main style={{ maxWidth: 1180, margin: '0 auto', padding: '12px 16px 0' }}>
        {showFilters && (
          <div id="pt-filters" style={{ background: '#fff', borderRadius: 14, border: `1px solid ${C.line}`, padding: 16, display: 'grid', gap: 16, marginBottom: 14 }}>
            {regionNames.length > 0 && (
              <FilterGroup label="אזור">
                {regionNames.map(r => <button key={r} type="button" aria-pressed={get('region') === r} onClick={() => toggle('region', r)} style={chip(get('region') === r)}>{r}</button>)}
              </FilterGroup>
            )}
            <FilterGroup label="רמת קושי">
              {TRIP_DIFFICULTIES.map(([d]) => <button key={d} type="button" aria-pressed={get('difficulty') === d} onClick={() => toggle('difficulty', d)} style={chip(get('difficulty') === d)}>{d}</button>)}
            </FilterGroup>
            <FilterGroup label="משך">
              {DURATIONS.map(([id, text]) => <button key={id} type="button" aria-pressed={get('duration') === id} onClick={() => toggle('duration', id)} style={chip(get('duration') === id)}>{text}</button>)}
            </FilterGroup>
            <FilterGroup label="אורך המסלול">
              {MAX_KM.map(km => <button key={km} type="button" aria-pressed={get('max_km') === String(km)} onClick={() => toggle('max_km', String(km))} style={chip(get('max_km') === String(km))}>עד {km} ק״מ</button>)}
            </FilterGroup>
            <FilterGroup label="מרחק ממני">
              {WITHIN_KM.map(km => { const on = !!me && get('within_km') === String(km); return <button key={km} type="button" disabled={locating} aria-pressed={on} onClick={() => withPosition(() => update({ within_km: on ? '' : String(km) }))} style={chip(on)}>עד {km} ק״מ</button>; })}
            </FilterGroup>
            <FilterGroup label="סגנון">
              {TRIP_STYLES.map(s => <button key={s} type="button" aria-pressed={get('style') === s} onClick={() => toggle('style', s)} style={chip(get('style') === s)}>{s}</button>)}
            </FilterGroup>
            <FilterGroup label="מי מטייל">
              {TRIP_TYPES.map(([id, text]) => <button key={id} type="button" aria-pressed={get('group_type') === id} onClick={() => toggle('group_type', id)} style={chip(get('group_type') === id)}>{text}</button>)}
            </FilterGroup>
          </div>
        )}

        {!narrowing && ideas.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
            <span style={{ fontSize: 13, fontWeight: 700, color: C.muted, marginInlineEnd: 4 }}>{popular?.popular.length ? 'חיפושים פופולריים' : 'נושאים במסלולים'}</span>
            {ideas.slice(0, 7).map(t => <button key={t} type="button" onClick={() => searchFor(t)} style={chip(false)}>{t}</button>)}
          </div>
        )}

        {aiOpen ? <AiRouteSearch initial={q} now={now} onClose={() => setAiOpen(false)} /> : (
          <button type="button" onClick={() => setAiOpen(true)}
            style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%', textAlign: 'right', padding: '12px 14px', marginBottom: 14, borderRadius: 14, border: `1.5px dashed ${C.accent}`, background: C.soft, color: C.deep, cursor: 'pointer', fontFamily: 'inherit', fontSize: 14, lineHeight: 1.5 }}>
            <Sparkles size={18} aria-hidden="true" style={{ flexShrink: 0 }} />
            <span><b>חיפוש חכם:</b> תארו במילים שלכם איזה יום מתאים לכם</span>
          </button>
        )}

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
          <span role="status" style={{ fontSize: 15, fontWeight: 800, color: C.ink }}>
            {isLoading || (isFetching && !isFetchingNextPage && !first) ? 'מחפש מסלולים…' : isError ? '' : countText(first?.total ?? 0)}
          </span>
          {active.map(k => (
            <button key={k} type="button" onClick={() => update({ [k]: '' })} aria-label={`הסרת הסינון ${label(k, get(k))}`}
              style={{ ...chip(true), display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              {label(k, get(k))} <X size={13} aria-hidden="true" />
            </button>
          ))}
          {narrowing && (
            <button type="button" onClick={clearAll} style={{ minHeight: 36, border: 'none', background: 'none', color: '#475569', fontSize: 13, fontWeight: 700, cursor: 'pointer', textDecoration: 'underline', fontFamily: 'inherit' }}>נקה סינון</button>
          )}
          <label style={{ marginInlineStart: 'auto', display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, color: C.muted, fontWeight: 700 }}>
            {locating ? 'מאתר מיקום…' : 'מיון'}
            <select value={sort} disabled={locating} onChange={e => chooseSort(e.target.value as RouteSort)}
              style={{ minHeight: 40, padding: '0 10px', borderRadius: 10, border: `1.5px solid ${C.line}`, background: '#fff', color: C.ink, fontWeight: 700, fontSize: 14, fontFamily: 'inherit' }}>
              {SORTS.filter(([k]) => k !== 'relevance' || q).map(([k, text]) => <option key={k} value={k}>{text}</option>)}
            </select>
          </label>
        </div>

        {first?.suggestion && (
          <p style={{ margin: '0 0 14px', fontSize: 14, color: C.text }}>
            אולי התכוונת ל<button type="button" onClick={() => searchFor(first.suggestion!)} style={{ border: 'none', background: 'none', padding: '8px 4px', color: '#047857', fontWeight: 800, fontSize: 14, cursor: 'pointer', textDecoration: 'underline', fontFamily: 'inherit' }}>{first.suggestion}</button>?
          </p>
        )}
        {first?.relaxed && trips.length > 0 && (
          <p style={{ margin: '0 0 14px', padding: '10px 14px', borderRadius: 12, background: '#fffbeb', border: '1px solid #fde68a', fontSize: 14, color: '#92400e' }}>אין עדיין מסלול שמתאים בדיוק. אלה הקרובים ביותר למה שחיפשת.</p>
        )}

        {isLoading && <div className="pt-grid">{Array.from({ length: 4 }, (_, i) => <CardSkeleton key={i} />)}</div>}

        {isError && !isLoading && (
          <div role="alert" style={{ textAlign: 'center', padding: '48px 20px', background: '#fff', borderRadius: 14 }}>
            <div style={{ fontWeight: 800, color: C.ink, marginBottom: 12 }}>לא הצלחנו לטעון את המסלולים</div>
            <button type="button" onClick={() => refetch()} style={{ ...chip(true), display: 'inline-flex', alignItems: 'center', gap: 6 }}><RefreshCw size={14} aria-hidden="true" /> ניסיון נוסף</button>
          </div>
        )}

        {!isLoading && !isError && trips.length === 0 && (
          <div style={{ textAlign: 'center', padding: '40px 20px' }}>
            <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 14 }}><Mountain size={44} color="#94a3b8" strokeWidth={1.5} aria-hidden="true" /></div>
            {narrowing ? (
              <>
                <div style={{ color: C.muted, fontSize: 15, marginBottom: 18 }}>{q ? `אין מסלול שמתאים ל"${q}"${active.length ? ' עם הסינון הזה' : ''}` : 'אין מסלול שמתאים לסינון הזה'}</div>
                <button type="button" onClick={clearAll} style={chip(true)}>נקה סינון</button>
              </>
            ) : (
              <>
                <div style={{ fontSize: 18, fontWeight: 800, color: C.ink, marginBottom: 6 }}>עוד אין מסלולים בקהילה</div>
                <div style={{ color: C.muted, fontSize: 14, marginBottom: 20 }}>אפשר לבנות מסלול ולפרסם אותו ראשונים</div>
                <button type="button" onClick={() => navigate('/MyTrips')} style={chip(true)}>פרסום מסלול</button>
              </>
            )}
          </div>
        )}

        {trips.length > 0 && <div className="pt-grid" style={{ opacity: isFetching && !isFetchingNextPage ? 0.7 : 1 }}>{trips.map(t => <TripCard key={t.id} trip={t} now={now} />)}</div>}

        {hasNextPage && (
          <div ref={sentinelRef} style={{ display: 'flex', justifyContent: 'center', padding: '24px 0' }}>
            {isFetchingNextPage && <span role="status" style={{ fontSize: 13, color: C.muted }}>טוען עוד מסלולים…</span>}
          </div>
        )}
      </main>
    </div>
  );
}
