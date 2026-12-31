// A community route's card: in /trips, on profiles and among the saved routes.
// The numbers come with the list; only "did I like it" is asked per card, for signed-in people.

import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Accessibility, Bookmark, CalendarDays, Car, Clock, Heart, MapPin, MessageCircle, RefreshCw, Sparkles, Star, Ticket, TriangleAlert, Users } from 'lucide-react';
import { toast } from 'sonner';
import { api, type PublicTrip } from '../../api';
import { useAuth } from '../../context/AuthContext';
import { useSavedRoutes, useSetRouteSaved } from '../../hooks/useTrips';
import { creatorName } from '../../utils/publicName';
import { profilePath } from '../../utils/profileLinks';
import { formatReportAge } from '../../utils/reportAge';
import IconText from '../IconText';
import CommentsPanel from './CommentsPanel';
import RatingModal from './RatingModal';
import RouterBadge from './RouterBadge';
import TripCover from './TripCover';
import { accessibleText, C, costText, DIFF_COLOR, groupLabel, hoursText, isNewRoute, isOwnerOfTrip, kmText, seasonsText, timeAgo, plainText } from './routeFacts';

const socialBtn: CSSProperties = {
  display: 'inline-flex', alignItems: 'center', gap: 5, minHeight: 36, padding: '0 8px', border: 'none', background: 'none',
  borderRadius: 10, fontSize: 13, fontWeight: 700, color: C.muted, fontFamily: 'Heebo, sans-serif', cursor: 'pointer',
};
const pill: CSSProperties = { fontSize: 11, fontWeight: 800, borderRadius: 999, padding: '3px 9px', background: 'rgba(255,255,255,0.94)' };

export default function TripCard({ trip, now, showAuthor = true, reason, children }: Readonly<{
  trip: PublicTrip;
  /** "2 hours ago" is relative to when the list was loaded. */
  now: number;
  showAuthor?: boolean;
  /** Why the AI search picked it. */
  reason?: string | null;
  children?: ReactNode;
}>) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const viewer = user as { isGuest?: boolean; avatar_url?: string | null; username?: string | null } | null;
  const isAuth = !!viewer && !viewer.isGuest;
  const isOwner = isOwnerOfTrip(user, trip.user_id);

  const [liked, setLiked] = useState(false);
  const [likesCount, setLikesCount] = useState(trip.likes_count ?? 0);
  const [likeBusy, setLikeBusy] = useState(false);
  const [userRating, setUserRating] = useState(0);
  const [avgRating, setAvgRating] = useState(trip.average_rating ?? 0);
  const [ratingsCount, setRatingsCount] = useState(trip.ratings_count ?? 0);
  const [commentsCount, setCommentsCount] = useState(trip.comments_count ?? 0);
  const [showComments, setShowComments] = useState(false);
  const [showRating, setShowRating] = useState(false);
  const { data: savedRoutes } = useSavedRoutes(isAuth);
  const setSaved = useSetRouteSaved();
  const saved = !!savedRoutes?.some(r => r.id === trip.id);

  useEffect(() => {
    if (!isAuth) return;
    let alive = true;
    api.publicTrips.getLikes(trip.id)
      .then(d => { if (alive) { setLiked(d.liked); setLikesCount(d.likes_count); } })
      .catch(() => { /* non-critical */ });
    return () => { alive = false; };
  }, [isAuth, trip.id]);

  const open = () => navigate(`/trips/${trip.id}`);
  const signedIn = () => { if (!isAuth) navigate('/Login'); return isAuth; };

  const toggleLike = () => {
    if (!signedIn() || likeBusy) return;
    setLikeBusy(true);
    // Optimistic, rolled back if the request fails.
    const prev = { liked, likesCount };
    setLiked(!liked);
    setLikesCount(c => c + (liked ? -1 : 1));
    api.publicTrips.toggleLike(trip.id)
      .then(d => { setLiked(d.liked); setLikesCount(d.likes_count); })
      .catch(() => { setLiked(prev.liked); setLikesCount(prev.likesCount); })
      .finally(() => setLikeBusy(false));
  };

  const toggleSave = () => {
    if (!signedIn() || setSaved.isPending) return;
    setSaved.mutate({ trip, saved: !saved }, {
      onSuccess: () => toast.success(saved ? 'המסלול הוסר מהשמורים' : 'המסלול נשמר במועדפים'),
      onError: err => toast.error(err instanceof Error ? err.message : 'השמירה לא הצליחה'),
    });
  };

  const openRating = () => {
    if (!signedIn()) return;
    if (!userRating) {
      api.publicTrips.getRating(trip.id)
        .then(d => { setUserRating(d.user_rating ?? 0); setAvgRating(d.average_rating); setRatingsCount(d.ratings_count); })
        .catch(() => { });
    }
    setShowRating(true);
  };

  const names = trip.locations.map(l => l.name).filter(Boolean);
  const description = trip.user_description || trip.description;
  const group = groupLabel(trip.group_type);
  const hours = hoursText(trip.total_duration_hours), km = kmText(trip.total_distance_km);
  const seasons = seasonsText(trip.best_seasons), cost = costText(trip.entry_cost), access = accessibleText(trip.accessible);
  const report = trip.latest_report;
  const profile = () => navigate(profilePath(trip.creator_username, trip.user_id));

  return (
    <article style={{ background: '#fff', borderRadius: 14, overflow: 'hidden', boxShadow: '0 4px 16px rgba(0,0,0,0.06)', border: `1px solid ${isOwner ? '#ddd6fe' : '#eef2f1'}`, display: 'flex', flexDirection: 'column', minWidth: 0, fontFamily: 'Heebo, sans-serif' }}>
      <button type="button" onClick={open} aria-label={`פתיחת המסלול ${trip.title}`}
        style={{ position: 'relative', height: 160, flexShrink: 0, overflow: 'hidden', padding: 0, border: 'none', cursor: 'pointer', background: 'linear-gradient(160deg, #0d9e6e 0%, #34d399 100%)', display: 'block', width: '100%', fontFamily: 'inherit' }}>
        <TripCover image={trip.image_url} stops={trip.locations} />
        <span style={{ position: 'absolute', inset: 0, background: 'linear-gradient(transparent 35%, rgba(0,0,0,0.6))', pointerEvents: 'none' }} />
        <span style={{ position: 'absolute', top: 10, right: 10, display: 'flex', gap: 6 }}>
          {isNewRoute(trip.created_at, now) && <span style={{ ...pill, color: C.deep }}><IconText icon={Sparkles} size={11} gap={4}>חדש</IconText></span>}
          {isOwner && <span style={{ ...pill, background: 'rgba(124,58,237,0.92)', color: '#fff' }}>המסלול שלך</span>}
        </span>
        {trip.difficulty && <span style={{ ...pill, position: 'absolute', top: 10, left: 10, color: DIFF_COLOR[trip.difficulty] || C.muted }}>{trip.difficulty}</span>}
        <span style={{ position: 'absolute', bottom: 10, right: 12, left: 12, textAlign: 'right', direction: 'rtl', display: 'block' }}>
          <span style={{ display: 'block', fontSize: 17, fontWeight: 800, color: '#fff', lineHeight: 1.25, textShadow: '0 1px 4px rgba(0,0,0,0.45)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{trip.title}</span>
          {trip.region && <span style={{ display: 'block', fontSize: 12, color: 'rgba(255,255,255,0.92)', marginTop: 2 }}>{trip.region}</span>}
        </span>
      </button>

      <div style={{ padding: '12px 14px 6px', display: 'flex', flexDirection: 'column', gap: 10, flex: 1 }}>
        {reason && (
          <div style={{ display: 'flex', gap: 6, fontSize: 13, lineHeight: 1.5, color: C.deep, background: C.soft, borderRadius: 10, padding: '8px 10px' }}>
            <Sparkles size={14} aria-hidden="true" style={{ flexShrink: 0, marginTop: 3 }} />{reason}
          </div>
        )}
        {showAuthor && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button type="button" onClick={profile} aria-label={`הפרופיל של ${creatorName(trip)}`}
              style={{ width: 30, height: 30, borderRadius: '50%', flexShrink: 0, background: 'linear-gradient(135deg,#0d9e6e,#34d399)', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, color: '#fff', fontWeight: 800, cursor: 'pointer', border: 'none', padding: 0 }}>
              {trip.creator_avatar
                ? <img src={trip.creator_avatar} loading="lazy" decoding="async" style={{ width: '100%', height: '100%', objectFit: 'cover' }} alt="" />
                : creatorName(trip).charAt(0).toUpperCase()}
            </button>
            <div style={{ minWidth: 0, fontSize: 12, color: C.muted, display: 'flex', alignItems: 'center', whiteSpace: 'nowrap' }}>
              <button type="button" onClick={profile}
                style={{ fontWeight: 800, fontSize: 13, color: C.ink, cursor: 'pointer', background: 'none', border: 'none', padding: 0, fontFamily: 'inherit', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {creatorName(trip)}
              </button>
              <RouterBadge badge={trip.creator_badge} />
              <span>&nbsp;· {timeAgo(trip.created_at, now)}</span>
            </div>
          </div>
        )}

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 12px', fontSize: 12, color: C.muted, fontWeight: 600, alignItems: 'center' }}>
          <IconText icon={MapPin} size={13} gap={4}>{trip.location_count === 1 ? 'עצירה אחת' : `${trip.location_count} עצירות`}</IconText>
          {hours && <IconText icon={Clock} size={13} gap={4}>{hours}</IconText>}
          {km && <IconText icon={Car} size={13} gap={4}>{km}</IconText>}
          {group && <IconText icon={Users} size={13} gap={4}>{group}</IconText>}
          {trip.is_circular && <IconText icon={RefreshCw} size={13} gap={4}>מעגלי</IconText>}
          {seasons && <IconText icon={CalendarDays} size={13} gap={4}>{seasons}</IconText>}
          {cost && <IconText icon={Ticket} size={13} gap={4}>{cost}</IconText>}
          {access && <IconText icon={Accessibility} size={13} gap={4}>{access}</IconText>}
          {trip.distance_from_me_km != null && <span style={{ color: C.accent, fontWeight: 700 }}>{kmText(trip.distance_from_me_km) ?? '0 ק״מ'} ממך</span>}
          {trip.style && <span style={{ fontSize: 11, background: '#f8fafc', color: '#475569', borderRadius: 8, padding: '2px 8px', border: `1px solid ${C.line}` }}>{trip.style}</span>}
        </div>

        {names.length > 0 && (
          <div style={{ fontSize: 13, color: C.text, lineHeight: 1.5 }}>
            {names.slice(0, 3).join(' ← ')}{names.length > 3 ? ` ← ועוד ${names.length - 3}` : ''}
          </div>
        )}
        {description && (
          <p style={{ margin: 0, fontSize: 13, color: C.muted, lineHeight: 1.6, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{plainText(description)}</p>
        )}
        {report && (
          <div style={{ display: 'flex', gap: 6, fontSize: 12, lineHeight: 1.5, color: '#92400e', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 10, padding: '6px 10px' }}>
            <TriangleAlert size={13} aria-hidden="true" style={{ flexShrink: 0, marginTop: 3 }} />
            <span style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
              <b>{report.report_type} · {report.location_name}</b> ({formatReportAge(report.created_at, now)}): {report.content}
            </span>
          </div>
        )}
        {children}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 0, padding: '4px 8px 8px', borderTop: '1px solid #f1f5f9', marginTop: 6 }}>
        <button type="button" onClick={toggleLike} aria-pressed={liked} aria-label={`${liked ? 'הסרת לייק' : 'לייק'} (${likesCount})`} style={{ ...socialBtn, color: liked ? '#ef4444' : C.muted }}>
          <Heart size={18} aria-hidden="true" fill={liked ? '#ef4444' : 'none'} />{likesCount}
        </button>
        <button type="button" onClick={() => setShowComments(true)} aria-label={`תגובות (${commentsCount})`} style={socialBtn}>
          <MessageCircle size={18} aria-hidden="true" />{commentsCount}
        </button>
        {/* No raters, no number: an owner sees nothing, everyone else is invited to rate. */}
        {(ratingsCount > 0 || !isOwner) && (
          <button type="button" onClick={openRating} disabled={isOwner}
            aria-label={ratingsCount > 0 ? `דירוג ${avgRating.toFixed(1)} מתוך 5, ${ratingsCount} דירוגים` : 'דירוג המסלול'}
            style={{ ...socialBtn, cursor: isOwner ? 'default' : 'pointer', color: ratingsCount > 0 ? '#b45309' : C.muted }}>
            <Star size={18} aria-hidden="true" fill={ratingsCount > 0 ? '#f59e0b' : 'none'} color={ratingsCount > 0 ? '#f59e0b' : 'currentColor'} />
            {ratingsCount > 0 ? <>{avgRating.toFixed(1)}<span style={{ fontSize: 11, color: C.muted, fontWeight: 600 }}>({ratingsCount})</span></> : 'דרגו'}
          </button>
        )}
        <button type="button" onClick={toggleSave} aria-pressed={saved} aria-label={saved ? 'הסרה מהשמורים' : 'שמירת המסלול'} style={{ ...socialBtn, color: saved ? C.accent : C.muted }}>
          <Bookmark size={18} aria-hidden="true" fill={saved ? C.accent : 'none'} />
        </button>
        <button type="button" onClick={open}
          style={{ marginInlineStart: 'auto', minHeight: 36, padding: '0 14px', borderRadius: 10, border: 'none', background: isOwner ? '#ede9fe' : C.soft, color: isOwner ? C.purple : '#047857', fontWeight: 800, fontSize: 13, cursor: 'pointer', fontFamily: 'inherit' }}>
          {isOwner ? 'עריכה' : 'לצפייה'}
        </button>
      </div>

      <CommentsPanel tripId={trip.id} isOpen={showComments} onClose={() => setShowComments(false)} currentUser={viewer} onCountChange={setCommentsCount} />
      <RatingModal tripId={trip.id} isOpen={showRating} onClose={() => setShowRating(false)} currentRating={userRating}
        onRated={(avg, count, mine) => { setAvgRating(avg); setRatingsCount(count); setUserRating(mine); }} />
    </article>
  );
}

export function CardSkeleton() {
  return (
    <div aria-hidden="true" style={{ background: '#fff', borderRadius: 14, overflow: 'hidden', boxShadow: '0 4px 16px rgba(0,0,0,0.06)' }}>
      <div className="pt-shimmer" style={{ height: 160 }} />
      <div style={{ padding: 14, display: 'grid', gap: 8 }}>
        {['45%', '80%', '65%'].map(w => <div key={w} className="pt-shimmer" style={{ height: 12, width: w, borderRadius: 6 }} />)}
      </div>
    </div>
  );
}
