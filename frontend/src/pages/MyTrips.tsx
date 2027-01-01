// src/pages/MyTrips.tsx — the user's saved routes, drafts and published.
// Data comes from useMyRoutes() (React Query); every action updates or refreshes that cache.

import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { api, toast, type Trip } from '../api';
import { shareLink, tripShareUrl } from '../utils/share';
import PlanJobsList from '../components/planner/PlanJobsList';
import { usePlanJobs } from '../hooks/usePlanJobs';
import Spinner from '../components/Spinner';
import { useMyRoutes, useDeleteRoute, tripKeys } from '../hooks/useTrips';
import { googleMapsRouteUrl } from '../utils/routeSchedule';
import { listSavedTrips } from '../utils/offlineTrips';
import RecapReminder from '../components/RecapReminder';
import RouteDialog, { type RouteForm } from '../components/community/RouteDialog';
import TripCover from '../components/community/TripCover';
import { groupLabel, hoursText, kmText } from '../components/community/routeFacts';
import { isAiPlanned, visibleTrips, type TripSort, type TripSource, type TripTab } from '../utils/myTrips';
import {
  Bookmark, Car, Clock, Copy, Download, Eye, Globe, Hand, Heart, Map as MapIcon, MapPin, Navigation, Pencil, PenLine, Trash2,
  TriangleAlert, Users,
} from 'lucide-react';
import IconText from '../components/IconText';

const C = { ink: '#1a2e2a', muted: '#64748b', faint: '#94a3b8', line: '#e2e8f0', accent: '#0d9e6e', soft: '#f0fdf8', deep: '#065f46', purple: '#7c3aed' };

const CREATE_OPTIONS = [
  { path: '/TripPlanner', icon: '🤖', title: 'תכנון עם הסוכנים', desc: 'בוחרים אזור וסגנון, והסוכנים בונים יום שלם' },
  { path: '/AgentPlanner', icon: <PenLine size={24} />, title: 'לכתוב במילים שלכם', desc: '"טיול קל עם ילדים בגליל עם מים, מחר מ-9"' },
  { path: '/RouteGenerator', icon: <MapIcon size={24} />, title: 'לבנות בעצמי', desc: 'בוחרים מקומות על המפה ומסדרים מסלול' },
] as const;

function savedLabel(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const days = Math.floor((Date.now() - d.getTime()) / 86_400_000);
  if (days <= 0) return 'נשמר היום';
  if (days === 1) return 'נשמר אתמול';
  if (days < 7) return `נשמר לפני ${days} ימים`;
  return `נשמר ב-${d.toLocaleDateString('he-IL', { day: 'numeric', month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' })}`;
}

function ShareIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" />
      <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" /><line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
    </svg>
  );
}

const actionBtn: React.CSSProperties = {
  display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 5, minHeight: 40, padding: '0 12px',
  borderRadius: 10, border: `1.5px solid ${C.line}`, background: '#fff', color: '#475569', fontSize: 13, fontWeight: 700,
  cursor: 'pointer', fontFamily: 'Heebo, sans-serif', textDecoration: 'none', whiteSpace: 'nowrap',
};
const iconBtn: React.CSSProperties = { ...actionBtn, width: 44, padding: 0, justifyContent: 'center' };

// ── Card ─────────────────────────────────────────────────────────────────────

function TripCard({
  trip, confirming, deleting, sharing, shared, copying,
  onOpen, onAskDelete, onDelete, onCancelDelete, onShare, onPublish, onEdit, onCopy,
}: Readonly<{
  trip: Trip;
  confirming: boolean; deleting: boolean; sharing: boolean; shared: boolean; copying: boolean;
  onOpen: () => void; onAskDelete: () => void; onDelete: () => void; onCancelDelete: () => void;
  onShare: () => void; onPublish: () => void; onEdit: () => void; onCopy: () => void;
}>) {
  const stops = trip.stops ?? [];
  const cover = useMemo(() => (trip.stops ?? []).map((s, i) => ({ id: i, latitude: Number(s.latitude), longitude: Number(s.longitude), main_image: s.main_image })), [trip.stops]);
  const published = !!trip.is_public;
  const withCoords = stops.filter(s => s.latitude != null && s.longitude != null);
  const mapsUrl = googleMapsRouteUrl(withCoords.map(s => ({ lat: s.latitude as number, lng: s.longitude as number })));
  const names = stops.map(s => s.poi_name).filter(Boolean);
  const ai = isAiPlanned(trip);
  const km = kmText(trip.total_distance_km), hours = hoursText(trip.total_duration_hours), group = groupLabel(trip.group_type);

  return (
    <article style={{ background: '#fff', borderRadius: 14, overflow: 'hidden', boxShadow: '0 4px 16px rgba(0,0,0,0.06)', border: `1px solid ${confirming ? '#fecaca' : '#eef2f1'}`, display: 'flex', flexDirection: 'column' }}>
      {/* Cover — the whole top opens the trip */}
      <button type="button" onClick={onOpen} aria-label={`פתח את ${trip.name}`}
        style={{ position: 'relative', height: 140, flexShrink: 0, overflow: 'hidden', padding: 0, border: 'none', cursor: 'pointer', background: 'linear-gradient(160deg, #0d9e6e 0%, #34d399 100%)', display: 'block', width: '100%' }}>
        <TripCover stops={cover} />
        <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(transparent 30%, rgba(0,0,0,0.65))' }} />
        {(ai || trip.planned_by === 'manual') && (
          <span style={{ position: 'absolute', top: 10, right: 10, fontSize: 11, fontWeight: 800, borderRadius: 999, padding: '3px 9px', background: ai ? 'rgba(255,255,255,0.94)' : 'rgba(15,23,42,0.65)', color: ai ? C.deep : '#fff' }}>
            {ai ? '🤖 תוכנן ע״י הסוכנים' : <IconText icon={Hand} size={11} gap={4}>נבנה ידנית</IconText>}
          </span>
        )}
        {trip.is_shared && (
          <span style={{ position: 'absolute', top: 10, left: 10, fontSize: 11, fontWeight: 800, borderRadius: 999, padding: '3px 9px', background: 'rgba(124,58,237,0.92)', color: '#fff' }}>
            <IconText icon={Users} size={11} gap={4}>משותף איתי</IconText>
          </span>
        )}
        <div style={{ position: 'absolute', bottom: 10, right: 12, left: 12, textAlign: 'right', direction: 'rtl' }}>
          <div style={{ fontSize: 16, fontWeight: 800, color: '#fff', lineHeight: 1.25, textShadow: '0 1px 4px rgba(0,0,0,0.4)' }}>{trip.name}</div>
          <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.92)', marginTop: 3 }}>
            {[!trip.is_shared && (published ? 'מפורסם' : 'טיוטה'), trip.region, savedLabel(trip.created_at)].filter(Boolean).join(' · ')}
          </div>
        </div>
      </button>

      <div style={{ padding: '12px 14px 14px', direction: 'rtl', display: 'flex', flexDirection: 'column', gap: 10, flex: 1 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, fontSize: 12, color: C.muted, fontWeight: 600 }}>
          <IconText icon={MapPin} size={13} gap={4}>{stops.length === 1 ? 'עצירה אחת' : `${stops.length} עצירות`}</IconText>
          {hours && <IconText icon={Clock} size={13} gap={4}>{hours}</IconText>}
          {km && <IconText icon={Car} size={13} gap={4}>{km}</IconText>}
          {group && <IconText icon={Users} size={13} gap={4}>{group}</IconText>}
        </div>

        {names.length > 0 && (
          <div style={{ fontSize: 13, color: '#334155', lineHeight: 1.5 }}>
            {names.slice(0, 3).join(' ← ')}{names.length > 3 ? ` ← ועוד ${names.length - 3}` : ''}
          </div>
        )}

        {published && !trip.is_shared && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 16px', fontSize: 13, fontWeight: 700, color: C.ink, background: '#f8fafc', borderRadius: 10, padding: '8px 12px' }}>
            <IconText icon={Eye} size={14} color={C.muted}>{trip.views_count ?? 0} צפיות</IconText>
            <IconText icon={Heart} size={14} color={C.muted}>{trip.likes_count ?? 0} לייקים</IconText>
            <IconText icon={Bookmark} size={14} color={C.muted}>{trip.saves_count ?? 0} שמירות</IconText>
            {trip.review_status === 'pending' && <span style={{ flexBasis: '100%', fontSize: 12, fontWeight: 600, color: C.muted }}>ממתין לאישור הצוות</span>}
          </div>
        )}

        {!published && trip.review_status === 'rejected' && <div style={{ fontSize: 13, lineHeight: 1.5, color: '#92400e' }}>הצוות הוריד את המסלול מהקהילה. הסיבה נמצאת בהתראות, ואפשר לתקן ולפרסם שוב.</div>}

        {confirming ? (
          <div role="alert" style={{ display: 'flex', alignItems: 'center', gap: 8, background: '#fef2f2', borderRadius: 12, padding: '8px 10px', marginTop: 'auto' }}>
            <span style={{ flex: 1, fontSize: 13, fontWeight: 700, color: '#b91c1c' }}>למחוק את המסלול?</span>
            <button type="button" onClick={onCancelDelete} style={actionBtn}>ביטול</button>
            <button type="button" onClick={onDelete} disabled={deleting}
              style={{ ...actionBtn, background: '#ef4444', borderColor: '#ef4444', color: '#fff' }}>
              {deleting ? 'מוחק…' : 'מחק'}
            </button>
          </div>
        ) : (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 'auto' }}>
            <button type="button" onClick={onOpen} style={{ ...actionBtn, background: '#047857', borderColor: '#047857', color: '#fff' }}>פתיחה</button>
            {/* Editing, copying, publishing and deleting belong to the owner; a joined member only plans along. */}
            {!trip.is_shared && <button type="button" onClick={onEdit} style={actionBtn}><Pencil size={13} aria-hidden="true" /> עריכה</button>}
            {!trip.is_shared && (published ? (
              <Link to={`/trips/${trip.id}`} style={{ ...actionBtn, borderColor: C.accent, color: '#047857', background: C.soft }}><Globe size={13} aria-hidden="true" /> בקהילה</Link>
            ) : (
              <button type="button" onClick={onPublish} style={{ ...actionBtn, borderColor: C.accent, color: '#047857' }}><Globe size={13} aria-hidden="true" /> פרסום</button>
            ))}
            {mapsUrl && (
              <a href={mapsUrl} target="_blank" rel="noopener noreferrer" aria-label={`ניווט אל ${trip.name}`} title="ניווט" style={iconBtn}><Navigation size={15} aria-hidden="true" /></a>
            )}
            <button type="button" onClick={onShare} disabled={sharing} aria-label={shared ? 'שותף' : `שיתוף ${trip.name}`} title="שיתוף" style={{ ...iconBtn, ...(shared ? { borderColor: C.accent, color: '#047857', background: C.soft } : {}) }}>
              <ShareIcon />
            </button>
            {!trip.is_shared && <button type="button" onClick={onCopy} disabled={copying} aria-busy={copying} aria-label={`שכפול ${trip.name}`} title="שכפול" style={{ ...iconBtn, opacity: copying ? 0.5 : 1 }}><Copy size={15} aria-hidden="true" /></button>}
            {!trip.is_shared && (
              <button type="button" onClick={onAskDelete} aria-label={`מחק את ${trip.name}`} title="מחיקה"
                style={{ ...iconBtn, marginInlineStart: 'auto' }}><Trash2 size={15} aria-hidden="true" /></button>
            )}
          </div>
        )}
      </div>
    </article>
  );
}

function SkeletonCard() {
  return (
    <div aria-hidden="true" style={{ background: '#fff', borderRadius: 14, overflow: 'hidden', boxShadow: '0 4px 16px rgba(0,0,0,0.06)' }}>
      <div className="mytrips-shimmer" style={{ height: 140 }} />
      <div style={{ padding: 14, display: 'grid', gap: 8 }}>
        <div className="mytrips-shimmer" style={{ height: 12, width: '60%', borderRadius: 6 }} />
        <div className="mytrips-shimmer" style={{ height: 12, width: '85%', borderRadius: 6 }} />
      </div>
    </div>
  );
}

// ── Page ─────────────────────────────────────────────────────────────────────

export default function MyTrips() {
  const navigate = useNavigate();
  const qc = useQueryClient();

  const { data: trips = [], isLoading, isError, refetch } = useMyRoutes();
  const deleteRoute = useDeleteRoute();

  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<TripTab>('all');
  // In the address, so a notification or a refresh comes back to it.
  const [params, setParams] = useSearchParams();
  const showPlans = params.get('tab') === 'plans';
  const { data: jobs = [], isError: jobsFailed, isLoading: jobsLoading } = usePlanJobs();
  const openTab = (key: TripTab | 'plans') => {
    if (key !== 'plans') setTab(key);
    setParams(key === 'plans' ? { tab: 'plans' } : {}, { replace: true });
  };
  const [sort, setSort] = useState<TripSort>('date');
  const [source, setSource] = useState<TripSource>('all');
  const [region, setRegion] = useState<string>('');
  const [showCreate, setShowCreate] = useState(false);

  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [sharingId, setSharingId] = useState<string | null>(null);
  const [sharedIds, setSharedIds] = useState<Set<string>>(new Set());
  const [copyingId, setCopyingId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ mode: 'publish' | 'edit'; trip: Trip } | null>(null);
  const [saving, setSaving] = useState(false);

  // A pending delete confirmation goes away by itself.
  useEffect(() => {
    if (!confirmId) return;
    const t = setTimeout(() => setConfirmId(null), 6000);
    return () => clearTimeout(t);
  }, [confirmId]);

  const regions = useMemo(
    () => [...new Set(trips.map(t => t.region).filter((r): r is string => !!r))].sort((a, b) => a.localeCompare(b, 'he')),
    [trips],
  );
  const publishedCount = trips.filter(t => t.is_public).length;
  const hasSources = trips.some(t => t.planned_by === 'ai') && trips.some(t => t.planned_by !== 'ai');
  const visible = useMemo(() => visibleTrips(trips, { tab, source, region, query, sort }), [trips, tab, source, region, query, sort]);

  // ── Handlers ──────────────────────────────────────────────────────────────

  const handleDelete = (id: string) => {
    deleteRoute.mutate(id, {
      onSuccess: () => { setConfirmId(null); toast.success('המסלול נמחק'); },
      onError: () => toast.error('המחיקה נכשלה. נסו שוב.'),
    });
  };

  const handleShare = (id: string) => {
    if (sharingId === id) return;
    // Open the share sheet first, inside the tap (see utils/share.ts); the server share runs alongside.
    const trip = trips.find(t => String(t.id) === id);
    const title = trip?.name || 'מסלול ב־Router';
    // The list carries each trip's link key; without it (older cache) the link waits for the server.
    if (trip?.share_key) void shareLink({ title, url: tripShareUrl(id, trip.share_key) });
    setSharingId(id);
    api.trips.share(id)
      .then(result => {
        if (!trip?.share_key) void shareLink({ title, url: tripShareUrl(id, result.share_key) });
        setSharedIds(prev => new Set(prev).add(id));
      })
      .catch(err => {
        console.error('Share failed:', err);
        // Without the server share a private trip's link shows "not found" to whoever opens it.
        toast.error('לא הצלחנו לפתוח את המסלול לצפייה. נסו לשתף שוב.');
      })
      .finally(() => setSharingId(null));
  };

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['publicTrips'] });
    qc.invalidateQueries({ queryKey: tripKeys.routes() });
    qc.invalidateQueries({ queryKey: ['users', 'me'] });
  };

  const handleSubmit = async (form: RouteForm) => {
    if (!dialog) return;
    const { trip, mode } = dialog;
    setSaving(true);
    try {
      const name = form.name.trim(), description = form.description.trim();
      // The route itself carries the text, so an emptied description is really gone.
      await api.trips.update(trip.id, {
        ...(name !== trip.name ? { name } : {}),
        ...(description !== (trip.description ?? '') ? { description } : {}),
        ...(form.difficulty ? { difficulty: form.difficulty } : {}), ...(form.group_type ? { group_type: form.group_type } : {}),
        ...form.practical,
      });
      if (mode === 'publish') {
        // The route itself is published, not a copy.
        await api.publicTrips.publish(Number(trip.id), {
          points_of_interest: form.points_of_interest.trim() || undefined,
          recommended_stops: form.recommended_stops.trim() || undefined,
        });
      }
      setDialog(null);
      toast.success(mode === 'publish' ? 'המסלול פורסם לקהילה' : 'השינויים נשמרו');
      refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : mode === 'publish' ? 'הפרסום לא הצליח' : 'השמירה לא הצליחה');
    } finally { setSaving(false); }
  };

  const handleCopy = async (trip: Trip) => {
    setCopyingId(trip.id);
    try {
      await api.trips.duplicate(trip.id);
      setTab(t => (t === 'published' ? 'drafts' : t));
      toast.success('נוצר עותק בטיוטות');
      refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'השכפול לא הצליח');
    } finally { setCopyingId(null); }
  };

  const selected = showPlans ? 'plans' : tab;
  const filtersActive = !!query.trim() || source !== 'all' || !!region || tab !== 'all';

  const chip = (active: boolean): React.CSSProperties => ({
    padding: '6px 12px', borderRadius: 999, border: `1.5px solid ${active ? C.accent : C.line}`,
    background: active ? C.soft : '#fff', color: active ? C.accent : C.muted, fontSize: 12, fontWeight: 700,
    cursor: 'pointer', fontFamily: 'Heebo, sans-serif', whiteSpace: 'nowrap',
  });

  return (
    <>
      <style>{`
        @keyframes mytripsShimmer { 0% { background-position: -400px 0 } 100% { background-position: 400px 0 } }
        .mytrips-shimmer { background: linear-gradient(90deg, #eef2f1 25%, #f8fafc 50%, #eef2f1 75%); background-size: 800px 100%; animation: mytripsShimmer 1.4s infinite linear; }
        @media (prefers-reduced-motion: reduce) { .mytrips-shimmer { animation: none } }
      `}</style>

      <div style={{ background: '#f8fafc', minHeight: '100vh', width: '100%', direction: 'rtl' }}>
        {/* Header */}
        <div style={{ background: 'linear-gradient(160deg, #0d9e6e 0%, #0bba7e 100%)', width: '100%' }}>
          <div className="wide-on-desktop" style={{ maxWidth: 860, margin: '0 auto', padding: '40px 20px 56px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 12 }}>
            <div>
              <h1 style={{ color: '#fff', fontSize: 24, fontWeight: 800, margin: 0 }}>המסלולים שלי</h1>
              <p style={{ color: 'rgba(255,255,255,0.85)', fontSize: 13, margin: '4px 0 0' }}>
                {trips.length > 0 ? `${trips.length === 1 ? 'מסלול שמור אחד' : `${trips.length} מסלולים שמורים`}${publishedCount ? `, ${publishedCount} מפורסמים` : ''}` : 'כל המסלולים שיצרת במקום אחד'}
              </p>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
              <button type="button" onClick={() => navigate('/plans')}
                style={{ background: 'rgba(255,255,255,0.18)', border: '1.5px solid rgba(255,255,255,0.7)', borderRadius: 14, padding: '10px 14px', cursor: 'pointer', color: '#fff', fontSize: 14, fontWeight: 800, display: 'flex', alignItems: 'center', gap: 6, fontFamily: 'Heebo, sans-serif', flexShrink: 0 }}>
                <Users size={16} aria-hidden="true" /> תכנון קבוצתי
              </button>
              <button type="button" onClick={() => setShowCreate(true)}
                style={{ background: '#fff', border: 'none', borderRadius: 14, padding: '10px 16px', cursor: 'pointer', color: C.accent, fontSize: 14, fontWeight: 800, display: 'flex', alignItems: 'center', gap: 6, fontFamily: 'Heebo, sans-serif', boxShadow: '0 4px 12px rgba(0,0,0,0.12)', flexShrink: 0 }}>
                <span aria-hidden="true" style={{ fontSize: 18, lineHeight: 1 }}>+</span> מסלול חדש
              </button>
            </div>
          </div>
        </div>

        <div className="wide-on-desktop" style={{ maxWidth: 860, margin: '-32px auto 0', padding: '0 16px 100px' }}>
          {/* Search + filters */}
          <RecapReminder />

          {(trips.length > 0 || jobs.length > 0 || showPlans) && (
            <div style={{ background: '#fff', borderRadius: 18, padding: 12, boxShadow: '0 4px 16px rgba(0,0,0,0.06)', marginBottom: 16, display: 'grid', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <div role="tablist" aria-label="מצב המסלול" style={{ display: 'flex', flex: '1 1 320px', background: '#e8efec', borderRadius: 12, padding: 4 }}>
                  {([['all', 'הכל', trips.length], ['drafts', 'טיוטות', trips.length - publishedCount], ['published', 'פורסמו', publishedCount], ['plans', 'תכנונים', jobs.length]] as const).map(([key, text, n]) => (
                    <button key={key} type="button" role="tab" aria-selected={selected === key} onClick={() => openTab(key)}
                      style={{ flex: 1, minHeight: 40, border: 'none', borderRadius: 9, fontSize: 14, fontWeight: 800, cursor: 'pointer', fontFamily: 'Heebo, sans-serif', whiteSpace: 'nowrap', background: selected === key ? '#fff' : 'transparent', color: selected === key ? C.deep : '#475569' }}>
                      {text} ({n})
                    </button>
                  ))}
                </div>
                {!showPlans && trips.length > 0 && <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700, color: C.muted }}>
                  מיון
                  <select value={sort} onChange={e => setSort(e.target.value as TripSort)}
                    style={{ minHeight: 40, padding: '0 10px', borderRadius: 10, border: `1.5px solid ${C.line}`, background: '#fff', color: C.ink, fontWeight: 700, fontSize: 14, fontFamily: 'Heebo, sans-serif' }}>
                    <option value="date">תאריך</option><option value="views">צפיות</option><option value="likes">לייקים</option>
                  </select>
                </label>}
              </div>
              {!showPlans && trips.length > 0 && <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: '#f8fafc', border: `1.5px solid ${C.line}`, borderRadius: 12, padding: '8px 12px' }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={C.faint} strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" /></svg>
                <input value={query} onChange={e => setQuery(e.target.value)} placeholder="חיפוש לפי שם, אזור או מקום..." aria-label="חיפוש מסלולים"
                  style={{ flex: 1, border: 'none', outline: 'none', background: 'transparent', fontSize: 14, fontFamily: 'Heebo, sans-serif', color: C.ink, minWidth: 0 }} />
                {query && <button type="button" onClick={() => setQuery('')} aria-label="נקה חיפוש" style={{ border: 'none', background: 'none', color: C.faint, cursor: 'pointer', fontSize: 16 }}>×</button>}
              </div>}
              {!showPlans && (hasSources || regions.length > 1) && <div style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 2 }}>
                {hasSources && <button type="button" aria-pressed={source === 'ai'} style={chip(source === 'ai')} onClick={() => setSource(source === 'ai' ? 'all' : 'ai')}>🤖 של הסוכנים</button>}
                {hasSources && <button type="button" aria-pressed={source === 'manual'} style={chip(source === 'manual')} onClick={() => setSource(source === 'manual' ? 'all' : 'manual')}><IconText icon={Hand} size={12} gap={4}>נבנו ידנית</IconText></button>}
                {regions.length > 1 && regions.map(r => (
                  <button key={r} type="button" aria-pressed={region === r} style={chip(region === r)} onClick={() => setRegion(region === r ? '' : r)}>{r}</button>
                ))}
              </div>}
            </div>
          )}

          {showPlans && (jobsLoading ? <div style={{ padding: 24, textAlign: 'center' }}><Spinner size={20} color="#0d9e6e" /></div>
            : jobsFailed && !jobs.length ? <div role="alert" style={{ background: '#fff', borderRadius: 14, padding: 24, textAlign: 'center', color: C.ink }}>התכנונים לא נטענו. אפשר לרענן את העמוד.</div>
              : <PlanJobsList jobs={jobs} />)}

          {!showPlans && isLoading && (
            <>
              <output aria-live="polite" style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 32, color: '#475569', fontSize: 14, fontWeight: 600 }}>
                <Spinner size={16} color="#0d9e6e" /> טוען את המסלולים שלך…
              </output>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 16, marginTop: 16 }}>
                <SkeletonCard /><SkeletonCard /><SkeletonCard />
              </div>
            </>
          )}

          {!showPlans && isError && !isLoading && (
            <div role="alert" style={{ background: '#fff', borderRadius: 14, padding: '40px 20px', textAlign: 'center', marginTop: 48, boxShadow: '0 4px 16px rgba(0,0,0,0.06)' }}>
              <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 8 }}><TriangleAlert size={36} color={C.faint} strokeWidth={1.6} aria-hidden="true" /></div>
              <div style={{ fontSize: 16, fontWeight: 800, color: C.ink, marginBottom: 12 }}>לא הצלחנו לטעון את המסלולים</div>
              <button type="button" onClick={() => refetch()} style={{ ...actionBtn, background: C.accent, borderColor: C.accent, color: '#fff', padding: '0 20px', minHeight: 40 }}>נסו שוב</button>
              <OfflineSavedList onOpen={id => navigate(`/TripDetail?id=${id}`)} />
            </div>
          )}

          {!showPlans && !isLoading && !isError && trips.length > 0 && (
            visible.length > 0 ? (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 16 }}>
                {visible.map(trip => {
                  const id = String(trip.id);
                  return (
                    <TripCard
                      key={id}
                      trip={trip}
                      confirming={confirmId === id}
                      deleting={deleteRoute.isPending && deleteRoute.variables === id}
                      sharing={sharingId === id}
                      shared={sharedIds.has(id)}
                      copying={copyingId === id}
                      onOpen={() => navigate(`/TripDetail?id=${id}`)}
                      onAskDelete={() => setConfirmId(id)}
                      onCancelDelete={() => setConfirmId(null)}
                      onDelete={() => handleDelete(id)}
                      onShare={() => handleShare(id)}
                      onPublish={() => setDialog({ mode: 'publish', trip })}
                      onEdit={() => setDialog({ mode: 'edit', trip })}
                      onCopy={() => handleCopy(trip)}
                    />
                  );
                })}
              </div>
            ) : (
              <div style={{ textAlign: 'center', padding: '40px 20px', color: C.muted }}>
                <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 10 }}>{tab === 'published' && !publishedCount ? 'עוד לא פרסמת מסלול' : tab === 'drafts' && publishedCount === trips.length ? 'אין טיוטות. כל המסלולים שלך מפורסמים' : 'אין מסלולים שמתאימים לחיפוש'}</div>
                {filtersActive && (
                  <button type="button" onClick={() => { setQuery(''); setSource('all'); setRegion(''); setTab('all'); }} style={actionBtn}>נקה סינון</button>
                )}
              </div>
            )
          )}

          {!showPlans && !isLoading && !isError && trips.length === 0 && (
            <div style={{ background: '#fff', borderRadius: 16, padding: '36px 20px 24px', textAlign: 'center', marginTop: 48, boxShadow: '0 4px 16px rgba(0,0,0,0.06)' }}>
              <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 12 }}><MapIcon size={44} color={C.faint} strokeWidth={1.5} aria-hidden="true" /></div>
              <div style={{ fontSize: 20, fontWeight: 800, color: C.ink, marginBottom: 6 }}>אין מסלולים עדיין</div>
              <div style={{ fontSize: 14, color: C.muted, marginBottom: 20 }}>בחרו איך להתחיל:</div>
              <div style={{ display: 'grid', gap: 10, textAlign: 'right' }}>
                {CREATE_OPTIONS.map(o => (
                  <button key={o.path} type="button" onClick={() => navigate(o.path)}
                    style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '14px 16px', borderRadius: 16, border: `1.5px solid ${C.line}`, background: '#fff', cursor: 'pointer', fontFamily: 'Heebo, sans-serif', textAlign: 'right' }}>
                    <span style={{ fontSize: 26, lineHeight: 1, display: 'flex', color: C.accent }} aria-hidden="true">{o.icon}</span>
                    <span style={{ flex: 1 }}>
                      <span style={{ display: 'block', fontSize: 15, fontWeight: 800, color: C.ink }}>{o.title}</span>
                      <span style={{ display: 'block', fontSize: 12, color: C.muted }}>{o.desc}</span>
                    </span>
                    <span aria-hidden="true" style={{ color: C.accent, fontWeight: 800 }}>←</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ── "New route" chooser ───────────────────────────────────────── */}
      {showCreate && (
        <div role="dialog" aria-modal="true" aria-label="מסלול חדש" style={{ position: 'fixed', inset: 0, zIndex: 9999, display: 'flex', alignItems: 'flex-end', justifyContent: 'center', direction: 'rtl' }}>
          <button type="button" aria-label="סגור" onClick={() => setShowCreate(false)} style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.45)', border: 'none', cursor: 'default', padding: 0 }} />
          <div style={{ position: 'relative', background: '#fff', borderRadius: '24px 24px 0 0', width: '100%', maxWidth: 520, padding: '18px 16px 28px', boxShadow: '0 -8px 40px rgba(0,0,0,0.18)' }}>
            <div style={{ width: 40, height: 4, borderRadius: 2, background: '#cbd5e1', margin: '0 auto 14px' }} />
            <div style={{ fontSize: 17, fontWeight: 800, color: C.ink, marginBottom: 12 }}>איך תרצו לבנות את המסלול?</div>
            <div style={{ display: 'grid', gap: 10 }}>
              {CREATE_OPTIONS.map(o => (
                <button key={o.path} type="button" onClick={() => { setShowCreate(false); navigate(o.path); }}
                  style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '14px 16px', borderRadius: 16, border: `1.5px solid ${C.line}`, background: '#fff', cursor: 'pointer', fontFamily: 'Heebo, sans-serif', textAlign: 'right' }}>
                  <span style={{ fontSize: 26, lineHeight: 1, display: 'flex', color: C.accent }} aria-hidden="true">{o.icon}</span>
                  <span style={{ flex: 1 }}>
                    <span style={{ display: 'block', fontSize: 15, fontWeight: 800, color: C.ink }}>{o.title}</span>
                    <span style={{ display: 'block', fontSize: 12, color: C.muted }}>{o.desc}</span>
                  </span>
                  <span aria-hidden="true" style={{ color: C.accent, fontWeight: 800 }}>←</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {dialog && (
        <RouteDialog key={`${dialog.mode}-${dialog.trip.id}`} mode={dialog.mode} trip={dialog.trip} busy={saving} onClose={() => setDialog(null)} onSubmit={handleSubmit}
          footer={dialog.mode === 'edit' && dialog.trip.is_public
            ? <Link to={`/trips/${dialog.trip.id}`} style={{ fontSize: 14, fontWeight: 700, color: '#047857' }}>עריכת העצירות והתמונות</Link> : undefined} />
      )}
    </>
  );
}

/** Trips saved on this device; shown when the list can't be loaded (usually: no signal). */
function OfflineSavedList({ onOpen }: Readonly<{ onOpen: (id: string) => void }>) {
  const saved = useMemo(() => listSavedTrips(), []);
  if (saved.length === 0) return null;
  return (
    <div style={{ marginTop: 24, textAlign: 'right' }}>
      <div style={{ fontSize: 14, fontWeight: 800, color: C.deep, marginBottom: 10 }}><IconText icon={Download} size={15}>שמורים במכשיר – נפתחים גם בלי קליטה</IconText></div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {saved.map(({ trip }) => (
          <button key={trip.id} type="button" onClick={() => onOpen(trip.id)}
            style={{ ...actionBtn, justifyContent: 'space-between', width: '100%', minHeight: 44, padding: '0 14px', background: C.soft, borderColor: C.soft, color: C.ink }}>
            <span style={{ fontWeight: 800 }}>{trip.name}</span>
            <span style={{ fontSize: 12, color: C.muted }}>{trip.stops?.length || 0} עצירות</span>
          </button>
        ))}
      </div>
    </div>
  );
}
