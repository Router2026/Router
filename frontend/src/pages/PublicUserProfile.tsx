// src/pages/PublicUserProfile.tsx — a user's public page: /u/<username>. The old /profile/<id>
// links still open, and the address turns into the readable one.

import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Share2 } from 'lucide-react';
import { useParams, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import RouterBadge from '../components/community/RouterBadge';
import ProfileStats, { ContributionBadges } from '../components/community/ProfileStats';
import TripCard from '../components/community/TripCard';
import { C } from '../components/community/routeFacts';
import { MapPin, UserCheck, UserPlus } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useFollow, usePublicUserProfile, userKeys } from '../hooks/useUserProfile';
import { formatReportAge } from '../utils/reportAge';
import { instagramHandle, profilePath, webUrl } from '../utils/profileLinks';
import { shareLink } from '../utils/share';
import { useSeo } from '../seo';
import LoadError from '../components/LoadError';
import { isMissing } from '../utils/loadError';

export default function PublicUserProfile() {
  const { id, username } = useParams<{ id: string; username: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();

  const userId = Number.parseInt(id || '', 10);
  const { data, isLoading, isError, error, isFetching, refetch } = usePublicUserProfile(
    username ?? (Number.isNaN(userId) ? null : userId),
  );
  const isOwnProfile = !!user && !!data && Number(user.id) === Number(data.profile.id);
  const reports = data?.reports ?? [];
  const [now] = useState(() => Date.now());
  const follow = useFollow(username ?? userId);
  const signedIn = !!user && !(user as { isGuest?: boolean }).isGuest;
  const toggleFollow = () => {
    if (!data) return;
    if (!signedIn) { navigate('/Login'); return; }
    const next = !data.is_following;
    follow.mutate({ id: Number(data.profile.id), follow: next }, {
      onSuccess: () => toast.success(next ? `המסלולים והדיווחים החדשים של ${data.profile.name} יופיעו בהתראות` : 'המעקב הופסק'),
      onError: err => toast.error(err instanceof Error ? err.message : 'הפעולה לא הצליחה'),
    });
  };

  // Opened by id: same page, readable address, nothing loaded twice.
  const qc = useQueryClient();
  const nameInUrl = data?.profile?.username ?? null;
  useEffect(() => {
    if (username || !data || !nameInUrl) return;
    qc.setQueryData(userKeys.public(nameInUrl), data);
    navigate(profilePath(nameInUrl, data.profile.id), { replace: true });
  }, [username, nameInUrl, data, qc, navigate]);

  useSeo(data?.profile ? {
    title: data.profile.name,
    description: data.profile.bio || `המסלולים והדיווחים של ${data.profile.name} בקהילת Router.`,
    image: /^https?:/.test(data.profile.avatar_url ?? '') ? data.profile.avatar_url : undefined,
  } : null);

  if (isLoading) return (
    <div style={{ minHeight: '100vh', background: '#f1f5f9', display: 'flex', alignItems: 'center', justifyContent: 'center', direction: 'rtl' }}>
      <div style={{ textAlign: 'center', color: '#64748b' }}>
        <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="#0d9e6e" strokeWidth="3" style={{ animation: 'spin 1s linear infinite', display: 'block', margin: '0 auto 12px' }}><path d="M21 12a9 9 0 1 1-6.219-8.56" /></svg>
        טוען פרופיל...
      </div>
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  );

  if (isError && !data && !isMissing(error)) return (
    <LoadError page message="הפרופיל לא נטען" busy={isFetching} onRetry={() => { void refetch(); }} />
  );

  if (isError || !data?.profile) return (
    <div style={{ minHeight: '100vh', background: '#f1f5f9', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', direction: 'rtl', gap: 16 }}>
            <div style={{ fontWeight: 800, fontSize: 20, color: '#0f172a' }}>לא נמצא פרופיל</div>
      <button onClick={() => navigate(-1)} style={{ padding: '10px 24px', borderRadius: 12, border: 'none', background: '#0d9e6e', color: '#fff', fontWeight: 700, cursor: 'pointer', fontFamily: 'Heebo, sans-serif' }}>חזרה</button>
    </div>
  );

  const profile = data.profile;
  const trips = data.trips;
  const communityPois = data.community_pois ?? [];
  const site = webUrl(profile.website);
  const instagram = instagramHandle(profile.instagram);
  const share = () => void shareLink({ title: `${profile.name} ב־Router`, url: `${globalThis.location.origin}${profilePath(profile.username, profile.id)}` });

  const button: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 7, minHeight: 44, padding: '0 18px', borderRadius: 12, border: '1.5px solid #047857', background: '#fff', color: '#047857', fontWeight: 800, fontSize: 14, cursor: 'pointer', fontFamily: 'inherit', textDecoration: 'none' };

  return (
    <div style={{ background: C.bg, minHeight: '100vh', direction: 'rtl', fontFamily: 'Heebo, sans-serif', paddingBottom: 96 }}>
      <div style={{ position: 'relative', height: 170, background: profile.cover_image ? `url(${profile.cover_image}) center/cover no-repeat` : '#047857' }}>
        <button type="button" onClick={() => navigate(-1)}
          style={{ position: 'absolute', top: 14, right: 16, minHeight: 40, padding: '0 14px', borderRadius: 12, border: 'none', background: 'rgba(255,255,255,0.94)', cursor: 'pointer', fontSize: 14, fontWeight: 700, color: C.text, fontFamily: 'inherit' }}>חזרה</button>
      </div>

      <div className="wide-on-desktop" style={{ maxWidth: 640, margin: '0 auto', padding: '0 16px' }}>
        <header style={{ background: '#fff', borderRadius: 16, padding: 20, marginTop: -50, position: 'relative', boxShadow: '0 2px 12px rgba(0,0,0,0.06)', marginBottom: 24 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
            <div style={{ width: 80, height: 80, borderRadius: '50%', overflow: 'hidden', flexShrink: 0, background: '#0d9e6e', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              {profile.avatar_url ? <img src={profile.avatar_url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <span style={{ fontSize: 30, color: '#fff', fontWeight: 800 }}>{profile.name.charAt(0).toUpperCase()}</span>}
            </div>
            <div style={{ flex: '1 1 180px', minWidth: 0 }}>
              <h1 style={{ margin: 0, fontWeight: 800, fontSize: 24, lineHeight: 1.3, color: C.ink, overflowWrap: 'anywhere' }}>{profile.name}<RouterBadge badge={profile.badge_type} size={13} /></h1>
              {profile.username && <div style={{ fontSize: 14, color: C.muted }}><bdi dir="ltr">@{profile.username}</bdi></div>}
              <div style={{ fontSize: 14, color: C.text, marginTop: 4 }}>
                <b>{profile.followers_count ?? 0}</b> עוקבים&ensp;<b>{profile.following_count ?? 0}</b> במעקב
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {isOwnProfile ? <button type="button" onClick={() => navigate('/profile/edit')} style={button}>עריכת פרופיל</button> : (
                <button type="button" onClick={toggleFollow} disabled={follow.isPending} aria-pressed={data.is_following}
                  style={{ ...button, ...(data.is_following ? { background: C.soft } : { background: '#047857', color: '#fff' }) }}>
                  {data.is_following ? <UserCheck size={17} aria-hidden="true" /> : <UserPlus size={17} aria-hidden="true" />}{data.is_following ? 'במעקב' : 'מעקב'}
                </button>
              )}
              <button type="button" onClick={share} style={{ ...button, borderColor: C.line, color: C.text }}><Share2 size={16} aria-hidden="true" /> שיתוף</button>
            </div>
          </div>
          {profile.bio && <p style={{ margin: '16px 0 0', fontSize: 15, color: C.text, lineHeight: 1.7, whiteSpace: 'pre-line', overflowWrap: 'anywhere', maxWidth: '70ch' }}>{profile.bio}</p>}
          {(instagram || site || !!profile.favorite_regions?.length) && (
            <div style={{ display: 'flex', gap: '6px 18px', marginTop: 12, flexWrap: 'wrap', fontSize: 14, color: '#475569', alignItems: 'center' }}>
              {!!profile.favorite_regions?.length && <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><MapPin size={15} aria-hidden="true" />אוהבים לטייל ב{profile.favorite_regions.join(', ')}</span>}
              {instagram && <a href={`https://instagram.com/${instagram}`} target="_blank" rel="noopener noreferrer" style={{ color: '#047857', fontWeight: 700 }}><bdi dir="ltr">@{instagram}</bdi> באינסטגרם</a>}
              {site && <a href={site} target="_blank" rel="noopener noreferrer" style={{ color: '#047857', fontWeight: 700 }}>אתר אישי</a>}
            </div>
          )}
          <div style={{ marginTop: 18, paddingTop: 16, borderTop: `1px solid ${C.line}` }}><ProfileStats user={profile} /></div>
          <ContributionBadges badges={profile.badges} style={{ marginTop: 16 }} />
        </header>

        <section aria-labelledby="routes-title" style={{ marginBottom: 28 }}>
          <h2 id="routes-title" style={{ fontSize: 20, fontWeight: 800, color: C.ink, margin: '0 0 14px' }}>מסלולים שפורסמו{trips.length > 0 && ` (${trips.length})`}</h2>
          {trips.length === 0
            ? <p style={{ margin: 0, background: '#fff', borderRadius: 16, padding: 24, color: C.muted, fontSize: 15 }}>עוד אין מסלולים שפורסמו.</p>
            : <div className="pt-grid">{trips.map(trip => <TripCard key={trip.id} trip={trip} now={now} showAuthor={false} />)}</div>}
        </section>

        {/* ── Reports ── */}
        {reports.length > 0 && (
          <section style={{ marginBottom: 16 }}>
            <h2 style={{ fontSize: 17, fontWeight: 800, color: '#0f172a', margin: '0 0 14px', display: 'flex', alignItems: 'center', gap: 8 }}>
              <span>דיווחים מהשטח</span>
              <span style={{ fontSize: 13, color: '#64748b', fontWeight: 500 }}>
                ({(profile.reports_count ?? 0) > reports.length ? `${reports.length} האחרונים מתוך ${profile.reports_count}` : reports.length})
              </span>
            </h2>
            <div className="cards-2col" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {reports.map(r => (
                <div key={r.id} style={{ background: '#fff', borderRadius: 16, padding: '12px 14px', boxShadow: '0 2px 12px rgba(0,0,0,0.07)', border: '1px solid #f1f5f9' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'baseline', marginBottom: 4 }}>
                    {r.location_id ? (
                      <button type="button" onClick={() => navigate(`/POIDetail?id=${r.location_id}`)}
                        style={{ background: 'none', border: 'none', padding: 0, fontWeight: 800, fontSize: 14, color: '#0f172a', cursor: 'pointer', fontFamily: 'Heebo, sans-serif', textAlign: 'right' }}>{r.poi_name || 'מקום באתר'}</button>
                    ) : <span style={{ fontWeight: 800, fontSize: 14, color: '#0f172a' }}>{r.poi_name || 'דיווח כללי'}</span>}
                    <time dateTime={r.created_at} style={{ fontSize: 11, color: '#64748b', flexShrink: 0 }}>{formatReportAge(r.created_at)}</time>
                  </div>
                  <div style={{ fontSize: 13, color: '#475569', lineHeight: 1.6, overflowWrap: 'anywhere' }}>{r.content}</div>
                  <span style={{ display: 'inline-block', marginTop: 6, fontSize: 11, color: '#64748b', background: '#f8fafc', borderRadius: 8, padding: '2px 8px', border: '1px solid #e2e8f0' }}>{r.report_type}</span>
                  {r.verified && <span style={{ marginInlineStart: 8, fontSize: 12, fontWeight: 700, color: '#047857' }}>אומת על ידי מטייל נוסף</span>}
                </div>
              ))}
            </div>
          </section>
        )}

        {/* ── Community Places ── */}
        {communityPois.length > 0 && (
          <div style={{ marginBottom: 16 }}>
            <div style={{ fontSize: 17, fontWeight: 800, color: '#0f172a', marginBottom: 14, display: 'flex', alignItems: 'center', gap: 8 }}>
              <span>מקומות שנוספו לאתר</span>
              <span style={{ fontSize: 13, color: '#64748b', fontWeight: 500 }}>({communityPois.length})</span>
            </div>
            <div className="cards-2col" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {communityPois.map(poi => {
                const mainPhoto = poi.photos?.[0] ?? null;
                return (
                  <div key={poi.id} style={{ background: '#fff', borderRadius: 16, overflow: 'hidden', boxShadow: '0 2px 12px rgba(0,0,0,0.07)', border: '1px solid #f1f5f9', display: 'flex', alignItems: 'stretch' }}>
                    <div style={{ width: 72, flexShrink: 0, background: mainPhoto ? 'none' : 'linear-gradient(135deg,#0d9e6e,#34d399)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 24 }}>
                      {mainPhoto
                        ? <img loading="lazy" decoding="async" src={mainPhoto} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                        : <MapPin size={24} color="#fff" aria-hidden="true" />}
                    </div>
                    <div style={{ flex: 1, padding: '12px 14px' }}>
                      <div style={{ fontWeight: 800, fontSize: 14, color: '#0f172a', marginBottom: 4 }}>{poi.name}</div>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <span style={{ fontSize: 11, color: '#64748b', background: '#f8fafc', borderRadius: 8, padding: '2px 8px', border: '1px solid #e2e8f0' }}>{poi.category}</span>
                        {poi.region && <span style={{ fontSize: 11, color: '#64748b', background: '#f8fafc', borderRadius: 8, padding: '2px 8px', border: '1px solid #e2e8f0' }}>{poi.region}</span>}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

      </div>

      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  );
}
