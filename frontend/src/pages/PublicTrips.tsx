/* eslint-disable @typescript-eslint/no-explicit-any */
// src/pages/PublicTrips.tsx — the community feed of published routes.
//
// - Order is decided by the server: "new" (default, so a route you just
//   published is first) or "top" (best rated). The page never re-sorts the
//   loaded pages, so infinite scroll doesn't reshuffle what you've seen.
// - Search and filters run on the server (q, region, difficulty, style,
//   group_type), so they find routes that aren't loaded yet.
// - Filter values are the ones the route builder saves (RouteReview).
// - Cards draw the route as a small SVG sketch or a photo collage instead of
//   one Leaflet map per card.
// - Likes and ratings are seeded from the list payload; the per-user "liked"
//   state is fetched per card only for signed-in users.

import { useState, useEffect, useRef, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, type PublicTrip, type RouteComment } from '../api';
import { useAuth } from '../context/AuthContext';
import {
  Car, Clock, Heart, MapPin, MessageCircle, Mountain, Plus, RefreshCw, Search,
  Share2, SlidersHorizontal, Sparkles, Star, Users, X,
} from 'lucide-react';
import { toast } from 'sonner';
import CommunityTripShareSheet from '../components/CommunityTripShareSheet';
import IconText from '../components/IconText';
import { TRIP_DIFFICULTIES, TRIP_STYLES, TRIP_TYPES } from '../components/RouteReview';
import { usePublicTripsInfinite, type PublicTripFilters } from '../hooks/useTrips';
import { useRegions } from '../hooks/useLocations';

const C = { ink: '#1a2e2a', text: '#334155', muted: '#64748b', faint: '#94a3b8', line: '#e2e8f0', accent: '#0d9e6e', soft: '#f0fdf8', deep: '#065f46', purple: '#7c3aed', bg: '#f4f7f6' };

const DIFF_COLOR: Record<string, string> = Object.fromEntries([
  ...TRIP_DIFFICULTIES.map(([d, color]) => [d, color] as const),
  ['קל', '#16a34a'],
]);
/** Routes store Hebrew group names; very old rows used English keys. */
const GROUP_LABEL: Record<string, string> = {
  solo: 'יחיד', couple: 'זוג', family: 'משפחה', friends: 'חברים',
  יחיד: 'יחיד', זוג: 'זוג', משפחה: 'משפחה', חברים: 'חברים',
};

type Sort = 'new' | 'top';
const DAY_MS = 24 * 60 * 60 * 1000;

function timeAgo(iso: string, now: number): string {
  const ms = now - new Date(iso).getTime();
  if (!Number.isFinite(ms)) return '';
  const min = Math.floor(ms / 60000);
  if (min < 1) return 'עכשיו';
  if (min < 60) return `לפני ${min} דק׳`;
  const h = Math.floor(min / 60);
  if (h < 24) return h === 1 ? 'לפני שעה' : `לפני ${h} שעות`;
  const d = Math.floor(h / 24);
  if (d === 1) return 'אתמול';
  if (d < 7) return `לפני ${d} ימים`;
  return new Date(iso).toLocaleDateString('he-IL', { day: 'numeric', month: 'short' });
}

function isOwnerOfTrip(user: unknown, tripUserId: number): boolean {
  const u = user as { id?: unknown; isGuest?: boolean } | null;
  return !!(u?.id && !u.isGuest && Number(u.id) === tripUserId);
}

/** The search box updates the query a moment after typing stops. */
function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

// ── Cover: photo collage, or a sketch of the route ───────────────────────────

/** The stops drawn as a numbered line, scaled into the cover. No map tiles. */
function RouteSketch({ trip }: Readonly<{ trip: PublicTrip }>) {
  const pts = trip.locations.filter(l => Number.isFinite(l.latitude) && Number.isFinite(l.longitude) && (l.latitude || l.longitude));
  if (!pts.length) {
    return <span aria-hidden="true" style={{ position: 'absolute', top: 18, left: 18, opacity: 0.35, display: 'flex' }}><Mountain size={40} color="#fff" strokeWidth={1.5} /></span>;
  }
  const W = 320, H = 150, PAD = 22;
  const lats = pts.map(p => p.latitude), lngs = pts.map(p => p.longitude);
  const minLat = Math.min(...lats), maxLat = Math.max(...lats), minLng = Math.min(...lngs), maxLng = Math.max(...lngs);
  // Keep the shape's proportions (longitude degrees shrink with latitude).
  const kx = Math.cos(((minLat + maxLat) / 2) * Math.PI / 180);
  const spanX = Math.max((maxLng - minLng) * kx, 1e-4), spanY = Math.max(maxLat - minLat, 1e-4);
  const scale = Math.min((W - 2 * PAD) / spanX, (H - 2 * PAD) / spanY);
  const offX = (W - spanX * scale) / 2, offY = (H - spanY * scale) / 2;
  const xy = pts.map(p => [offX + (p.longitude - minLng) * kx * scale, H - (offY + (p.latitude - minLat) * scale)] as const);
  const path = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" aria-hidden="true"
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}>
      {xy.length > 1 && <path d={path} fill="none" stroke="rgba(255,255,255,0.85)" strokeWidth={2.5} strokeDasharray="7 5" strokeLinecap="round" strokeLinejoin="round" />}
      {xy.map(([x, y], i) => (
        <g key={`${trip.locations[i]?.id ?? i}-${i}`}>
          <circle cx={x} cy={y} r={10} fill="#fff" stroke={C.deep} strokeWidth={1.5} />
          <text x={x} y={y + 3.5} textAnchor="middle" fontSize={10} fontWeight={800} fill={C.deep} fontFamily="Heebo, Arial">{i + 1}</text>
        </g>
      ))}
    </svg>
  );
}

function TripCover({ trip, isNew, isOwner, onOpen }: Readonly<{ trip: PublicTrip; isNew: boolean; isOwner: boolean; onOpen: () => void }>) {
  const images = useMemo(() => {
    const own = trip.image_url ? [trip.image_url] : [];
    const fromStops = trip.locations.map(l => l.main_image).filter((x): x is string => !!x);
    return [...new Set([...own, ...fromStops])].slice(0, 3);
  }, [trip.image_url, trip.locations]);
  const [broken, setBroken] = useState(0);
  const showPhotos = images.length > 0 && broken < images.length;

  return (
    <button type="button" onClick={onOpen} aria-label={`פתח את ${trip.title}`}
      style={{ position: 'relative', height: 160, flexShrink: 0, overflow: 'hidden', padding: 0, border: 'none', cursor: 'pointer', background: 'linear-gradient(160deg, #0d9e6e 0%, #34d399 100%)', display: 'block', width: '100%' }}>
      {showPhotos ? (
        // minmax(0, …) so a tall photo can't stretch its track past the cover
        <div aria-hidden="true" style={{ position: 'absolute', inset: 0, display: 'grid', gridTemplateColumns: images.length === 1 ? 'minmax(0, 1fr)' : 'minmax(0, 2fr) minmax(0, 1fr)', gridTemplateRows: images.length === 3 ? 'repeat(2, minmax(0, 1fr))' : 'minmax(0, 1fr)', gap: 2 }}>
          {images.map((src, i) => (
            <img key={src} src={src} alt="" loading="lazy" decoding="async"
              onError={e => { e.currentTarget.style.visibility = 'hidden'; setBroken(b => b + 1); }}
              style={{ width: '100%', height: '100%', minWidth: 0, minHeight: 0, display: 'block', objectFit: 'cover', gridRow: i === 0 && images.length === 3 ? '1 / span 2' : undefined }} />
          ))}
        </div>
      ) : <RouteSketch trip={trip} />}
      <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(transparent 35%, rgba(0,0,0,0.6))', pointerEvents: 'none' }} />
      <div style={{ position: 'absolute', top: 10, right: 10, display: 'flex', gap: 6 }}>
        {isNew && (
          <span style={{ fontSize: 11, fontWeight: 800, borderRadius: 999, padding: '3px 9px', background: 'rgba(255,255,255,0.94)', color: C.deep }}>
            <IconText icon={Sparkles} size={11} gap={4}>חדש</IconText>
          </span>
        )}
        {isOwner && (
          <span style={{ fontSize: 11, fontWeight: 800, borderRadius: 999, padding: '3px 9px', background: 'rgba(124,58,237,0.92)', color: '#fff' }}>המסלול שלך</span>
        )}
      </div>
      {trip.difficulty && (
        <span style={{ position: 'absolute', top: 10, left: 10, fontSize: 11, fontWeight: 800, borderRadius: 999, padding: '3px 9px', background: 'rgba(255,255,255,0.94)', color: DIFF_COLOR[trip.difficulty] || C.muted }}>
          {trip.difficulty}
        </span>
      )}
      <div style={{ position: 'absolute', bottom: 10, right: 12, left: 12, textAlign: 'right', direction: 'rtl' }}>
        <div style={{ fontSize: 17, fontWeight: 800, color: '#fff', lineHeight: 1.25, textShadow: '0 1px 4px rgba(0,0,0,0.45)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{trip.title}</div>
        {trip.region && <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.92)', marginTop: 2 }}>{trip.region}</div>}
      </div>
    </button>
  );
}

// ── Comments & rating (unchanged) ────────────────────────────────────────────

function StarRating({ value, onChange, readonly, size = 22 }: { value: number; onChange?: (v: number) => void; readonly?: boolean; size?: number }) {
  const [hover, setHover] = useState(0);
  return (
    <div style={{ display: 'flex', gap: 2 }}>
      {[1, 2, 3, 4, 5].map(i => (
        <button key={i} type="button" onClick={() => !readonly && onChange?.(i)}
          onMouseEnter={() => !readonly && setHover(i)}
          onMouseLeave={() => !readonly && setHover(0)}
          style={{ background: 'none', border: 'none', padding: 0, cursor: readonly ? 'default' : 'pointer', lineHeight: 0 }}>
          <svg width={size} height={size} viewBox="0 0 24 24"
            fill={i <= (hover || value) ? '#f59e0b' : 'none'}
            stroke={i <= (hover || value) ? '#f59e0b' : '#d1d5db'} strokeWidth="2"
            style={{ transition: 'transform 0.12s', transform: !readonly && i <= hover ? 'scale(1.3)' : 'scale(1)' }}>
            <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
          </svg>
        </button>
      ))}
    </div>
  );
}

function CommentsPanel({ tripId, isOpen, onClose, currentUser, onCountChange }: {
  tripId: number; isOpen: boolean; onClose: () => void; currentUser: any; onCountChange?: (n: number) => void;
}) {
  const [comments, setComments] = useState<RouteComment[]>([]);
  const [loading, setLoading] = useState(false);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setLoading(true);
    api.publicTrips.getComments(tripId)
      .then(cs => { setComments(cs); onCountChange?.(cs.length); })
      .catch(() => { })
      .finally(() => setLoading(false));
    setTimeout(() => inputRef.current?.focus(), 300);
  }, [isOpen, tripId, onCountChange]);

  useEffect(() => {
    if (isOpen) setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 100);
  }, [comments.length, isOpen]);

  const send = async () => {
    if (!text.trim() || sending) return;
    setSending(true);
    try {
      const c = await api.publicTrips.addComment(tripId, text.trim());
      const updated = [...comments, c];
      setComments(updated);
      onCountChange?.(updated.length);
      setText('');
    } catch { /* intentional */ } finally { setSending(false); }
  };

  if (!isOpen) return null;

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 9999, display: 'flex', alignItems: 'flex-end', direction: 'rtl' }}>
      <button type="button" aria-label="סגור" onClick={onClose} style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.6)', border: 'none', cursor: 'default', padding: 0 }} />
      <div style={{ background: '#fff', borderRadius: '24px 24px 0 0', width: '100%', maxWidth: 640, margin: '0 auto', maxHeight: '82vh', display: 'flex', flexDirection: 'column', boxShadow: '0 -12px 48px rgba(0,0,0,0.22)', position: 'relative', zIndex: 1 }}>
        <div style={{ display: 'flex', justifyContent: 'center', paddingTop: 10, paddingBottom: 4 }}>
          <div style={{ width: 36, height: 4, borderRadius: 2, background: '#e2e8f0' }} />
        </div>
        <div style={{ padding: '8px 20px 14px', borderBottom: '1px solid #f1f5f9', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ fontWeight: 800, fontSize: 16, color: '#111' }}>
            תגובות {comments.length > 0 && <span style={{ color: '#94a3b8', fontWeight: 500, fontSize: 14 }}>({comments.length})</span>}
          </div>
          <button onClick={onClose} style={{ border: 'none', background: '#f1f5f9', borderRadius: '50%', width: 32, height: 32, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#64748b', fontSize: 18, fontWeight: 600 }}>×</button>
        </div>
        <div style={{ flex: 1, overflowY: 'auto', padding: '12px 20px' }}>
          {loading && (
            <div style={{ textAlign: 'center', color: '#94a3b8', padding: 32 }}>
              <div>טוען תגובות...</div>
            </div>
          )}
          {!loading && !comments.length && (
            <div style={{ textAlign: 'center', padding: '40px 20px' }}>
              <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 8 }}><MessageCircle size={40} color="#94a3b8" strokeWidth={1.6} aria-hidden="true" /></div>
              <div style={{ fontWeight: 700, color: '#374151', marginBottom: 4 }}>אין תגובות עדיין</div>
              <div style={{ fontSize: 13, color: '#94a3b8' }}>היו הראשונים להגיב!</div>
            </div>
          )}
          {comments.map(c => (
            <div key={c.id} style={{ display: 'flex', gap: 10, marginBottom: 16, alignItems: 'flex-start' }}>
              <div style={{ width: 36, height: 36, borderRadius: '50%', background: 'linear-gradient(135deg,#0d9e6e,#34d399)', flexShrink: 0, overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, color: '#fff', fontWeight: 800 }}>
                {c.avatar_url ? <img src={c.avatar_url} loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover' }} alt="" /> : c.username.charAt(0).toUpperCase()}
              </div>
              <div style={{ flex: 1 }}>
                <div style={{ background: '#f8fafc', borderRadius: '4px 16px 16px 16px', padding: '10px 14px' }}>
                  <div style={{ fontWeight: 700, fontSize: 13, color: '#0d9e6e', marginBottom: 3 }}>{c.username}</div>
                  <div style={{ fontSize: 14, color: '#334155', lineHeight: 1.55 }}>{c.content}</div>
                </div>
                <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 4, paddingRight: 4 }}>{new Date(c.created_at).toLocaleDateString('he-IL', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}</div>
              </div>
            </div>
          ))}
          <div ref={bottomRef} />
        </div>
        {currentUser && !currentUser.isGuest ? (
          <div style={{ padding: '12px 16px 20px', borderTop: '1px solid #f1f5f9', display: 'flex', gap: 10, alignItems: 'center' }}>
            <div style={{ width: 32, height: 32, borderRadius: '50%', background: 'linear-gradient(135deg,#0d9e6e,#34d399)', flexShrink: 0, overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, color: '#fff', fontWeight: 800 }}>
              {currentUser.avatar_url ? <img src={currentUser.avatar_url} loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover' }} alt="" /> : (currentUser.username || 'U').charAt(0).toUpperCase()}
            </div>
            <input
              ref={inputRef}
              value={text}
              onChange={e => setText(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && send()}
              placeholder="הוסף תגובה..."
              style={{ flex: 1, padding: '10px 16px', borderRadius: 16, border: '1.5px solid #e2e8f0', fontSize: 14, fontFamily: 'Heebo, sans-serif', outline: 'none', background: '#f8fafc', transition: 'border-color 0.2s' }}
              onFocus={e => e.currentTarget.style.borderColor = '#0d9e6e'}
              onBlur={e => e.currentTarget.style.borderColor = '#e2e8f0'}
            />
            <button onClick={send} disabled={!text.trim() || sending}
              style={{ width: 40, height: 40, borderRadius: '50%', border: 'none', background: text.trim() ? 'linear-gradient(135deg,#0d9e6e,#059669)' : '#e2e8f0', color: '#fff', cursor: text.trim() ? 'pointer' : 'default', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, transition: 'all 0.2s' }}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={text.trim() ? '#fff' : '#94a3b8'} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <line x1="22" y1="2" x2="11" y2="13" /><polygon points="22 2 15 22 11 13 2 9 22 2" />
              </svg>
            </button>
          </div>
        ) : (
          <div style={{ padding: '16px 20px 24px', textAlign: 'center', color: '#94a3b8', fontSize: 13 }}>
            <a href="/login" style={{ color: '#0d9e6e', fontWeight: 700, textDecoration: 'none' }}>התחברו</a> כדי להגיב
          </div>
        )}
      </div>
    </div>
  );
}

function RatingModal({ tripId, isOpen, onClose, currentRating, onRated }: {
  tripId: number; isOpen: boolean; onClose: () => void; currentRating: number;
  onRated: (avg: number, count: number, user: number) => void;
}) {
  const [selected, setSelected] = useState(currentRating);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => { setSelected(currentRating); }, [currentRating]);

  if (!isOpen) return null;

  const submit = async () => {
    if (!selected) return;
    setSubmitting(true);
    try {
      const r = await api.publicTrips.setRating(tripId, selected);
      onRated(r.average_rating, r.ratings_count, selected);
      onClose();
    } catch { /* intentional */ } finally { setSubmitting(false); }
  };

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', direction: 'rtl', padding: 20 }}>
      <button type="button" aria-label="סגור" onClick={onClose} style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.55)', border: 'none', cursor: 'default', padding: 0 }} />
      <div style={{ background: '#fff', borderRadius: 16, padding: '28px 32px', width: '100%', maxWidth: 340, textAlign: 'center', boxShadow: '0 20px 60px rgba(0,0,0,0.2)', position: 'relative', zIndex: 1 }}>
        <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 8 }}><Star size={36} color="#f59e0b" fill="#fde68a" strokeWidth={1.6} aria-hidden="true" /></div>
        <div style={{ fontWeight: 800, fontSize: 18, color: '#111', marginBottom: 4 }}>דרגו את המסלול</div>
        <div style={{ fontSize: 13, color: '#94a3b8', marginBottom: 24 }}>כמה כוכבים מגיע למסלול הזה?</div>
        <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 24 }}>
          <StarRating value={selected} onChange={setSelected} size={36} />
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <button onClick={onClose} style={{ flex: 1, padding: '12px', borderRadius: 14, border: '1.5px solid #e2e8f0', background: '#fff', color: '#64748b', fontWeight: 700, cursor: 'pointer', fontFamily: 'Heebo, sans-serif', fontSize: 14 }}>ביטול</button>
          <button onClick={submit} disabled={!selected || submitting}
            style={{ flex: 1, padding: '12px', borderRadius: 14, border: 'none', background: selected ? 'linear-gradient(135deg,#f59e0b,#d97706)' : '#e2e8f0', color: selected ? '#fff' : '#94a3b8', fontWeight: 800, cursor: selected ? 'pointer' : 'default', fontFamily: 'Heebo, sans-serif', fontSize: 14, transition: 'all 0.2s' }}>
            {submitting ? 'שומר...' : 'שלח דירוג'}
          </button>
        </div>
      </div>
    </div>
  );
}
// ── Card ─────────────────────────────────────────────────────────────────────

const socialBtn: React.CSSProperties = {
  display: 'inline-flex', alignItems: 'center', gap: 5, minHeight: 34, padding: '0 8px', border: 'none', background: 'none',
  borderRadius: 10, fontSize: 13, fontWeight: 700, color: C.muted, fontFamily: 'Heebo, sans-serif',
};

function TripCard({ trip, now, currentUser, navigate }: Readonly<{ trip: PublicTrip; now: number; currentUser: any; navigate: (path: string) => void }>) {
  const isAuth = !!currentUser && !currentUser.isGuest;
  const isOwner = isOwnerOfTrip(currentUser, trip.user_id);
  const isNew = now - new Date(trip.created_at).getTime() < DAY_MS;

  const [liked, setLiked] = useState(false);
  const [likesCount, setLikesCount] = useState(trip.likes_count ?? 0);
  const [likeBusy, setLikeBusy] = useState(false);
  const [userRating, setUserRating] = useState(0);
  const [avgRating, setAvgRating] = useState(trip.average_rating ?? 0);
  const [ratingsCount, setRatingsCount] = useState(trip.ratings_count ?? 0);
  const [commentsCount, setCommentsCount] = useState(trip.comments_count ?? 0);
  const [showComments, setShowComments] = useState(false);
  const [showRating, setShowRating] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);

  // Only "did I like it" is per user; the counts came with the list.
  useEffect(() => {
    if (!isAuth) return;
    let alive = true;
    api.publicTrips.getLikes(trip.id)
      .then(d => { if (alive) { setLiked(d.liked); setLikesCount(d.likes_count); } })
      .catch(() => { /* non-critical */ });
    return () => { alive = false; };
  }, [isAuth, trip.id]);

  const open = () => navigate(`/trips/${trip.id}`);

  const toggleLike = () => {
    if (!isAuth) { navigate('/login'); return; }
    if (likeBusy) return;
    setLikeBusy(true);
    // Optimistic, rolled back if the request fails.
    const prev = { liked, likesCount };
    setLiked(!liked);
    setLikesCount(c => c + (liked ? -1 : 1));
    api.publicTrips.toggleLike(trip.id)
      .then(d => {
        setLiked(d.liked); setLikesCount(d.likes_count);
        // Liked it: offer to send it on.
        if (d.liked) toast('אהבתם? שתפו את המסלול עם חברים', { action: { label: 'שיתוף', onClick: () => setShareOpen(true) } });
      })
      .catch(() => { setLiked(prev.liked); setLikesCount(prev.likesCount); })
      .finally(() => setLikeBusy(false));
  };

  const openRating = () => {
    if (!isAuth) { navigate('/login'); return; }
    if (!userRating) {
      api.publicTrips.getRating(trip.id)
        .then(d => { setUserRating(d.user_rating ?? 0); setAvgRating(d.average_rating); setRatingsCount(d.ratings_count); })
        .catch(() => { });
    }
    setShowRating(true);
  };

  const names = trip.locations.map(l => l.name).filter(Boolean);
  const description = trip.user_description || trip.description;
  const km = Number(trip.total_distance_km);
  const hours = Number(trip.total_duration_hours);
  const group = GROUP_LABEL[trip.group_type ?? ''];

  return (
    <article style={{ background: '#fff', borderRadius: 14, overflow: 'hidden', boxShadow: '0 4px 16px rgba(0,0,0,0.06)', border: `1px solid ${isOwner ? '#ddd6fe' : '#eef2f1'}`, display: 'flex', flexDirection: 'column' }}>
      <TripCover trip={trip} isNew={isNew} isOwner={isOwner} onOpen={open} />

      <div style={{ padding: '12px 14px 6px', display: 'flex', flexDirection: 'column', gap: 10, flex: 1 }}>
        {/* Author */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button type="button" onClick={() => navigate(`/profile/${trip.user_id}`)} aria-label={`הפרופיל של ${trip.creator_username}`}
            style={{ width: 30, height: 30, borderRadius: '50%', flexShrink: 0, background: 'linear-gradient(135deg,#0d9e6e,#34d399)', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, color: '#fff', fontWeight: 800, cursor: 'pointer', border: 'none', padding: 0 }}>
            {trip.creator_avatar
              ? <img src={trip.creator_avatar} loading="lazy" decoding="async" style={{ width: '100%', height: '100%', objectFit: 'cover' }} alt="" />
              : trip.creator_username.charAt(0).toUpperCase()}
          </button>
          <div style={{ minWidth: 0, fontSize: 12, color: C.faint, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            <button type="button" onClick={() => navigate(`/profile/${trip.user_id}`)}
              style={{ fontWeight: 800, fontSize: 13, color: C.ink, cursor: 'pointer', background: 'none', border: 'none', padding: 0, fontFamily: 'Heebo, sans-serif' }}>
              {trip.creator_username}
            </button>
            {' · '}{timeAgo(trip.created_at, now)}
          </div>
        </div>

        {/* Facts */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, fontSize: 12, color: C.muted, fontWeight: 600 }}>
          <IconText icon={MapPin} size={13} gap={4}>{trip.location_count} עצירות</IconText>
          {hours > 0 && <IconText icon={Clock} size={13} gap={4}>{hours} שעות</IconText>}
          {Number.isFinite(km) && km > 0 && <IconText icon={Car} size={13} gap={4}>{km.toFixed(km < 10 ? 1 : 0)} ק"מ</IconText>}
          {group && <IconText icon={Users} size={13} gap={4}>{group}</IconText>}
          {trip.style && <span style={{ marginInlineStart: 'auto', fontSize: 11, background: '#f8fafc', color: '#475569', borderRadius: 8, padding: '2px 8px', border: `1px solid ${C.line}` }}>{trip.style}</span>}
        </div>

        {names.length > 0 && (
          <div style={{ fontSize: 13, color: C.text, lineHeight: 1.5 }}>
            {names.slice(0, 3).join(' ← ')}{names.length > 3 ? ` ← ועוד ${names.length - 3}` : ''}
          </div>
        )}

        {description && (
          <p style={{ margin: 0, fontSize: 13, color: C.muted, lineHeight: 1.6, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' as any, overflow: 'hidden' }}>
            {description}
          </p>
        )}
      </div>

      {/* Social */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 2, padding: '4px 8px 8px', borderTop: '1px solid #f1f5f9', marginTop: 6 }}>
        <button type="button" onClick={toggleLike} aria-pressed={liked} aria-label={liked ? 'הסר לייק' : 'לייק'}
          style={{ ...socialBtn, cursor: 'pointer', color: liked ? '#ef4444' : C.muted }}>
          <Heart size={18} aria-hidden="true" fill={liked ? '#ef4444' : 'none'} color={liked ? '#ef4444' : C.muted} />
          {likesCount}
        </button>
        <button type="button" onClick={() => setShowComments(true)} aria-label="תגובות" style={{ ...socialBtn, cursor: 'pointer' }}>
          <MessageCircle size={18} aria-hidden="true" />
          {commentsCount}
        </button>
        <button type="button" onClick={openRating} aria-label="דרגו" style={{ ...socialBtn, cursor: 'pointer', color: avgRating > 0 ? '#d97706' : C.muted }}>
          <Star size={18} aria-hidden="true" fill={userRating > 0 ? '#f59e0b' : 'none'} color={avgRating > 0 ? '#f59e0b' : C.faint} />
          {avgRating > 0 ? avgRating.toFixed(1) : 'דרגו'}
          {ratingsCount > 0 && <span style={{ fontSize: 11, color: C.faint, fontWeight: 600 }}>({ratingsCount})</span>}
        </button>
        <button type="button" onClick={() => setShareOpen(true)} aria-label="שיתוף המסלול" title="שיתוף בוואטסאפ או בקישור"
          style={{ ...socialBtn, cursor: 'pointer', color: C.accent }}>
          <Share2 size={18} aria-hidden="true" />
          שיתוף
        </button>
        <button type="button" onClick={open}
          style={{ marginInlineStart: 'auto', minHeight: 34, padding: '0 14px', borderRadius: 10, border: 'none', background: isOwner ? '#ede9fe' : C.soft, color: isOwner ? C.purple : C.accent, fontWeight: 800, fontSize: 13, cursor: 'pointer', fontFamily: 'Heebo, sans-serif' }}>
          {isOwner ? 'ערוך' : 'לצפייה'}
        </button>
      </div>

      <CommunityTripShareSheet trip={trip} open={shareOpen} onClose={() => setShareOpen(false)} />
      <CommentsPanel tripId={trip.id} isOpen={showComments} onClose={() => setShowComments(false)} currentUser={currentUser} onCountChange={setCommentsCount} />
      <RatingModal tripId={trip.id} isOpen={showRating} onClose={() => setShowRating(false)} currentRating={userRating}
        onRated={(avg, count, mine) => { setAvgRating(avg); setRatingsCount(count); setUserRating(mine); }} />
    </article>
  );
}

function CardSkeleton() {
  return (
    <div aria-hidden="true" style={{ background: '#fff', borderRadius: 14, overflow: 'hidden', boxShadow: '0 4px 16px rgba(0,0,0,0.06)' }}>
      <div className="pt-shimmer" style={{ height: 160 }} />
      <div style={{ padding: 14, display: 'grid', gap: 8 }}>
        <div className="pt-shimmer" style={{ height: 12, width: '45%', borderRadius: 6 }} />
        <div className="pt-shimmer" style={{ height: 12, width: '80%', borderRadius: 6 }} />
        <div className="pt-shimmer" style={{ height: 12, width: '65%', borderRadius: 6 }} />
      </div>
    </div>
  );
}

// ── Filters ──────────────────────────────────────────────────────────────────

const chip = (active: boolean, color: string = C.accent): React.CSSProperties => ({
  padding: '6px 12px', borderRadius: 999, border: `1.5px solid ${active ? color : C.line}`,
  background: active ? color : '#fff', color: active ? '#fff' : C.muted, fontSize: 12, fontWeight: 700,
  cursor: 'pointer', fontFamily: 'Heebo, sans-serif', whiteSpace: 'nowrap',
});

function FilterGroup({ label, children }: Readonly<{ label: string; children: React.ReactNode }>) {
  return (
    <div role="group" aria-label={label}>
      <div style={{ fontSize: 11, fontWeight: 800, color: C.faint, marginBottom: 6 }}>{label}</div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>{children}</div>
    </div>
  );
}

// ── Page ─────────────────────────────────────────────────────────────────────

export default function PublicTrips() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { data: regionList = [] } = useRegions();

  const [sort, setSort] = useState<Sort>('new');
  const [searchText, setSearchText] = useState('');
  const [region, setRegion] = useState('');
  const [difficulty, setDifficulty] = useState('');
  const [style, setStyle] = useState('');
  const [groupType, setGroupType] = useState('');
  const [showFilters, setShowFilters] = useState(false);

  const q = useDebounced(searchText.trim(), 300);
  // "New" badges and "2 hours ago" are relative to when the feed was loaded.
  const [now] = useState(() => Date.now());

  const filters: PublicTripFilters = useMemo(() => ({
    region: region || undefined,
    difficulty: difficulty || undefined,
    style: style || undefined,
    group_type: groupType || undefined,
    q: q || undefined,
    sort,
  }), [region, difficulty, style, groupType, q, sort]);

  const { data, isLoading, isError, refetch, isFetching, fetchNextPage, hasNextPage, isFetchingNextPage } = usePublicTripsInfinite(filters);

  // Pages can overlap when routes are published while scrolling: show each once.
  const trips = useMemo(() => {
    const seen = new Set<number>();
    return (data?.pages.flatMap(p => p.items) ?? []).filter(t => !seen.has(t.id) && seen.add(t.id));
  }, [data]);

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

  const regionNames = useMemo(() => regionList.map(r => r.name).sort((a, b) => a.localeCompare(b, 'he')), [regionList]);

  const active: { key: string; label: string; clear: () => void }[] = [
    region && { key: 'region', label: region, clear: () => setRegion('') },
    difficulty && { key: 'difficulty', label: difficulty, clear: () => setDifficulty('') },
    style && { key: 'style', label: style, clear: () => setStyle('') },
    groupType && { key: 'group', label: GROUP_LABEL[groupType] ?? groupType, clear: () => setGroupType('') },
  ].filter(Boolean) as { key: string; label: string; clear: () => void }[];
  const narrowing = active.length > 0 || !!q;
  const clearAll = () => { setRegion(''); setDifficulty(''); setStyle(''); setGroupType(''); setSearchText(''); };

  return (
    <div style={{ background: C.bg, minHeight: '100vh', direction: 'rtl', paddingBottom: 96, fontFamily: 'Heebo, sans-serif' }}>
      {/* Header */}
      <header style={{ background: 'linear-gradient(135deg,#0d9e6e 0%,#059669 55%,#047857 100%)', padding: '24px 16px 20px' }}>
        <div style={{ maxWidth: 1000, margin: '0 auto', display: 'flex', alignItems: 'flex-end', gap: 12, flexWrap: 'wrap' }}>
          <div style={{ flex: 1, minWidth: 200 }}>
            <h1 style={{ margin: 0, fontSize: 26, fontWeight: 800, color: '#fff' }}>מסלולים מהקהילה</h1>
            <p style={{ margin: '4px 0 0', fontSize: 14, color: 'rgba(255,255,255,0.85)' }}>מסלולים שמטיילים בנו, טיילו ופרסמו</p>
          </div>
          <button type="button" onClick={() => navigate('/MyTrips')}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minHeight: 40, padding: '0 16px', borderRadius: 12, border: 'none', background: '#fff', color: C.deep, fontWeight: 800, fontSize: 14, cursor: 'pointer', fontFamily: 'Heebo, sans-serif', boxShadow: '0 4px 14px rgba(0,0,0,0.12)' }}>
            <Plus size={16} aria-hidden="true" /> פרסם מסלול
          </button>
        </div>
      </header>

      {/* Toolbar: search, sort, filters */}
      <div style={{ position: 'sticky', top: 0, zIndex: 20, background: 'rgba(244,247,246,0.94)', backdropFilter: 'blur(8px)', borderBottom: `1px solid ${C.line}` }}>
        <div style={{ maxWidth: 1000, margin: '0 auto', padding: '10px 16px', display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <label style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 8, background: '#fff', border: `1.5px solid ${C.line}`, borderRadius: 12, padding: '0 12px', minHeight: 40 }}>
              <Search size={16} color={C.faint} aria-hidden="true" />
              <input type="search" placeholder="חיפוש מסלול, אזור או מטייל" aria-label="חיפוש מסלולים"
                value={searchText} onChange={e => setSearchText(e.target.value)}
                style={{ flex: 1, minWidth: 0, border: 'none', outline: 'none', fontSize: 14, fontFamily: 'Heebo, sans-serif', color: C.ink, background: 'transparent' }} />
              {searchText && (
                <button type="button" onClick={() => setSearchText('')} aria-label="נקה חיפוש" style={{ border: 'none', background: 'none', padding: 0, cursor: 'pointer', display: 'flex', color: C.faint }}>
                  <X size={16} aria-hidden="true" />
                </button>
              )}
            </label>
            <button type="button" onClick={() => setShowFilters(v => !v)} aria-expanded={showFilters} aria-controls="pt-filters"
              style={{ ...chip(showFilters || active.length > 0), minHeight: 40, borderRadius: 12, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <SlidersHorizontal size={15} aria-hidden="true" /> סינון{active.length > 0 ? ` (${active.length})` : ''}
            </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <div role="radiogroup" aria-label="מיון" style={{ display: 'inline-flex', background: '#e8efec', borderRadius: 10, padding: 3 }}>
              {([['new', 'חדשים'], ['top', 'מובילים']] as const).map(([key, label]) => (
                <button key={key} type="button" role="radio" aria-checked={sort === key} onClick={() => setSort(key)}
                  style={{ border: 'none', borderRadius: 8, padding: '5px 14px', fontSize: 13, fontWeight: 800, cursor: 'pointer', fontFamily: 'Heebo, sans-serif', background: sort === key ? '#fff' : 'transparent', color: sort === key ? C.deep : C.muted, boxShadow: sort === key ? '0 1px 4px rgba(0,0,0,0.08)' : 'none' }}>
                  {label}
                </button>
              ))}
            </div>
            {active.map(f => (
              <button key={f.key} type="button" onClick={f.clear} aria-label={`הסר סינון ${f.label}`}
                style={{ ...chip(true), display: 'inline-flex', alignItems: 'center', gap: 4, padding: '4px 10px' }}>
                {f.label} <X size={12} aria-hidden="true" />
              </button>
            ))}
            {narrowing && (
              <button type="button" onClick={clearAll} style={{ border: 'none', background: 'none', color: C.muted, fontSize: 12, fontWeight: 700, cursor: 'pointer', textDecoration: 'underline', fontFamily: 'Heebo, sans-serif' }}>
                נקה הכל
              </button>
            )}
            {isFetching && !isLoading && !isFetchingNextPage && (
              <span role="status" style={{ marginInlineStart: 'auto', fontSize: 12, color: C.faint }}>מעדכן…</span>
            )}
          </div>

          {showFilters && (
            <div id="pt-filters" style={{ background: '#fff', borderRadius: 14, border: `1px solid ${C.line}`, padding: 14, display: 'grid', gap: 14 }}>
              {regionNames.length > 0 && (
                <FilterGroup label="אזור">
                  {regionNames.map(r => <button key={r} type="button" aria-pressed={region === r} onClick={() => setRegion(region === r ? '' : r)} style={chip(region === r)}>{r}</button>)}
                </FilterGroup>
              )}
              <FilterGroup label="רמת קושי">
                {TRIP_DIFFICULTIES.map(([d, color]) => <button key={d} type="button" aria-pressed={difficulty === d} onClick={() => setDifficulty(difficulty === d ? '' : d)} style={chip(difficulty === d, color)}>{d}</button>)}
              </FilterGroup>
              <FilterGroup label="סגנון">
                {TRIP_STYLES.map(s => <button key={s} type="button" aria-pressed={style === s} onClick={() => setStyle(style === s ? '' : s)} style={chip(style === s, C.purple)}>{s}</button>)}
              </FilterGroup>
              <FilterGroup label="מי מטייל">
                {TRIP_TYPES.map(([id, label]) => <button key={id} type="button" aria-pressed={groupType === id} onClick={() => setGroupType(groupType === id ? '' : id)} style={chip(groupType === id, '#0284c7')}>{label}</button>)}
              </FilterGroup>
            </div>
          )}
        </div>
      </div>

      {/* Feed */}
      <main style={{ maxWidth: 1000, margin: '0 auto', padding: '16px 16px 0' }}>
        {isLoading && (
          <div className="pt-grid">{Array.from({ length: 4 }, (_, i) => <CardSkeleton key={i} />)}</div>
        )}

        {isError && !isLoading && (
          <div role="alert" style={{ textAlign: 'center', padding: '48px 20px', background: '#fff', borderRadius: 14 }}>
            <div style={{ fontWeight: 800, color: C.ink, marginBottom: 6 }}>לא הצלחנו לטעון את המסלולים</div>
            <button type="button" onClick={() => refetch()} style={{ ...chip(true), display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <RefreshCw size={14} aria-hidden="true" /> נסו שוב
            </button>
          </div>
        )}

        {!isLoading && !isError && trips.length === 0 && (
          <div style={{ textAlign: 'center', padding: '56px 20px' }}>
            <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 14 }}><Mountain size={44} color="#cbd5e1" strokeWidth={1.5} aria-hidden="true" /></div>
            {narrowing ? (
              <>
                <div style={{ fontSize: 18, fontWeight: 800, color: C.ink, marginBottom: 6 }}>לא נמצאו מסלולים</div>
                <div style={{ color: C.faint, fontSize: 14, marginBottom: 20 }}>{q ? `אין תוצאות עבור "${q}"` : 'אין מסלולים שמתאימים לסינון'}</div>
                <button type="button" onClick={clearAll} style={chip(true)}>נקה חיפוש וסינון</button>
              </>
            ) : (
              <>
                <div style={{ fontSize: 18, fontWeight: 800, color: C.ink, marginBottom: 6 }}>עוד אין מסלולים בקהילה</div>
                <div style={{ color: C.faint, fontSize: 14, marginBottom: 20 }}>בנו מסלול ופרסמו אותו ראשונים</div>
                <button type="button" onClick={() => navigate('/MyTrips')} style={{ ...chip(true), padding: '10px 22px', fontSize: 14 }}>+ פרסם מסלול</button>
              </>
            )}
          </div>
        )}

        {trips.length > 0 && (
          <div className="pt-grid">
            {trips.map(t => <TripCard key={t.id} trip={t} now={now} currentUser={user} navigate={navigate} />)}
          </div>
        )}

        {hasNextPage && (
          <div ref={sentinelRef} style={{ display: 'flex', justifyContent: 'center', padding: '24px 0' }}>
            {isFetchingNextPage && <span role="status" style={{ fontSize: 13, color: C.faint }}>טוען עוד מסלולים…</span>}
          </div>
        )}
        {trips.length > 0 && !hasNextPage && (
          <div style={{ textAlign: 'center', padding: '28px 0 8px', color: C.faint, fontSize: 13 }}>זה הכל · {trips.length} מסלולים</div>
        )}
      </main>

      <style>{`
        .pt-grid { display: grid; gap: 16px; grid-template-columns: minmax(0, 1fr); }
        @media (min-width: 760px) { .pt-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
        .pt-shimmer { background: linear-gradient(90deg, #eef2f1 25%, #f7faf9 50%, #eef2f1 75%); background-size: 200% 100%; animation: pt-shimmer 1.2s infinite; }
        @keyframes pt-shimmer { to { background-position: -200% 0; } }
        @media (prefers-reduced-motion: reduce) { .pt-shimmer { animation: none } }
      `}</style>
    </div>
  );
}
