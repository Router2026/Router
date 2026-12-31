// src/pages/PublicUserProfile.tsx — a user's public page: /u/<username>. The old /profile/<id>
// links still open, and the address turns into the readable one.

import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Share2 } from 'lucide-react';
import { useParams, useNavigate } from 'react-router-dom';
import { type PublicTrip } from '../api';
import { useAuth } from '../context/AuthContext';
import { usePublicUserProfile, userKeys } from '../hooks/useUserProfile';
import { formatReportAge } from '../utils/reportAge';
import { instagramHandle, profilePath, webUrl } from '../utils/profileLinks';
import { shareLink } from '../utils/share';
import { useSeo } from '../seo';
import Glyph from '../components/Glyph';
import LoadError from '../components/LoadError';
import { isMissing } from '../utils/loadError';

function computeLevel(xp: number) { return Math.floor(Math.sqrt(Math.max(0, xp) / 50)); }
function levelLabel(xp: number) {
  const l = computeLevel(xp);
  if (l === 0) return 'מטייל מתחיל';
  if (l < 3)  return 'חוקר';
  if (l < 6)  return 'שועל שטח';
  if (l < 10) return 'מגלה';
  if (l < 15) return 'נווט';
  return 'אלוף המסלולים';
}
function LevelBar({ xp }: Readonly<{ xp: number }>) {
  const level    = computeLevel(xp);
  const nextXp   = (level + 1) * (level + 1) * 50;
  const curXp    = level * level * 50;
  const progress = nextXp > curXp ? Math.min(((xp - curXp) / (nextXp - curXp)) * 100, 100) : 100;
  return (
    <div style={{ marginTop: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#64748b', marginBottom: 4 }}>
        <span>רמה {level}</span><span>{xp} / {nextXp} XP</span>
      </div>
      <div style={{ height: 6, borderRadius: 999, background: '#e2e8f0', overflow: 'hidden' }}>
        <div style={{ height: '100%', width: `${progress}%`, background: 'linear-gradient(90deg,#0d9e6e,#34d399)', borderRadius: 999, transition: 'width 0.6s ease' }} />
      </div>
    </div>
  );
}

const DIFF_COLOR: Record<string, string> = {
  'קל - משפחות': '#16a34a', 'קל': '#16a34a',
  'בינוני': '#d97706', 'קשה': '#dc2626', 'מאתגר': '#7c3aed',
};

function TripMiniCard({ trip, onClick }: Readonly<{ trip: PublicTrip; onClick: () => void }>) {
  return (
    <button type="button" onClick={onClick} style={{ background: '#fff', borderRadius: 16, overflow: 'hidden', boxShadow: '0 2px 12px rgba(0,0,0,0.07)', cursor: 'pointer', border: '1px solid #f1f5f9', transition: 'transform 0.15s, box-shadow 0.15s', padding: 0, textAlign: 'right', width: '100%' }}
      onMouseEnter={e => { (e.currentTarget as HTMLElement).style.transform = 'translateY(-2px)'; (e.currentTarget as HTMLElement).style.boxShadow = '0 6px 20px rgba(0,0,0,0.12)'; }}
      onMouseLeave={e => { (e.currentTarget as HTMLElement).style.transform = ''; (e.currentTarget as HTMLElement).style.boxShadow = '0 2px 12px rgba(0,0,0,0.07)'; }}>

      {trip.image_url
        ? <img src={trip.image_url} alt="" loading="lazy" decoding="async" style={{ width: '100%', height: 130, objectFit: 'cover', display: 'block' }} />
        : <div style={{ height: 130, background: 'linear-gradient(135deg,#0d9e6e,#34d399)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 36 }}><Glyph e="🗺️" /></div>
      }

      <div style={{ padding: '12px 14px' }}>
        <div style={{ fontWeight: 800, fontSize: 14, color: '#0f172a', marginBottom: 6, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {trip.title || trip.description || 'מסלול'}
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {trip.region && (
            <span style={{ fontSize: 11, color: '#64748b', background: '#f8fafc', borderRadius: 8, padding: '2px 8px', border: '1px solid #e2e8f0' }}><Glyph e="📍" /> {trip.region}</span>
          )}
          {trip.difficulty && (
            <span style={{ fontSize: 11, fontWeight: 700, color: DIFF_COLOR[trip.difficulty] || '#64748b', background: `${DIFF_COLOR[trip.difficulty] || '#64748b'}15`, borderRadius: 8, padding: '2px 8px' }}>{trip.difficulty}</span>
          )}
          {trip.locations?.length > 0 && (
            <span style={{ fontSize: 11, color: '#64748b', background: '#f8fafc', borderRadius: 8, padding: '2px 8px', border: '1px solid #e2e8f0' }}>{trip.locations.length} עצירות</span>
          )}
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 8, alignItems: 'center' }}>
          {trip.average_rating ? (
            <span style={{ fontSize: 12, color: '#f59e0b', fontWeight: 700 }}>
              ★ {(trip.average_rating).toFixed(1)}
              {trip.ratings_count ? <span style={{ color: '#64748b', fontWeight: 500 }}> ({trip.ratings_count} {trip.ratings_count === 1 ? 'דירוג' : 'דירוגים'})</span> : null}
            </span>
          ) : <span />}
          <span style={{ fontSize: 11, color: '#64748b' }}>
            {trip.likes_count ? `${trip.likes_count}` : ''}
          </span>
        </div>
      </div>
    </button>
  );
}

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
      <div style={{ fontSize: 52 }}><Glyph e="😕" /></div>
      <div style={{ fontWeight: 800, fontSize: 20, color: '#0f172a' }}>לא נמצא פרופיל</div>
      <button onClick={() => navigate(-1)} style={{ padding: '10px 24px', borderRadius: 12, border: 'none', background: '#0d9e6e', color: '#fff', fontWeight: 700, cursor: 'pointer', fontFamily: 'Heebo, sans-serif' }}>חזרה</button>
    </div>
  );

  const profile = data.profile;
  const trips = data.trips;
  const communityPois = data.community_pois ?? [];
  const xp = profile.xp_points || 0;
  const site = webUrl(profile.website);
  const instagram = instagramHandle(profile.instagram);
  const share = () => void shareLink({ title: `${profile.name} ב־Router`, url: `${globalThis.location.origin}${profilePath(profile.username, profile.id)}` });

  return (
    <div style={{ background: '#f1f5f9', minHeight: '100vh', direction: 'rtl', fontFamily: 'Heebo, sans-serif', paddingBottom: 80 }}>

      {/* ── Cover + back button ── */}
      <div style={{ position: 'relative', height: 180, background: profile.cover_image ? 'none' : 'linear-gradient(135deg,#0d9e6e 0%,#047857 100%)', overflow: 'hidden' }}>
        {profile.cover_image && <img src={profile.cover_image} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />}
        <div style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.25)' }} />
        <button onClick={() => navigate(-1)}
          style={{ position: 'absolute', top: 16, right: 16, background: 'rgba(255,255,255,0.9)', border: 'none', borderRadius: 12, padding: '8px 14px', cursor: 'pointer', fontSize: 13, fontWeight: 700, color: '#374151', display: 'flex', alignItems: 'center', gap: 6, fontFamily: 'Heebo, sans-serif', backdropFilter: 'blur(4px)' }}>
          ← חזרה
        </button>
        {isOwnProfile && (
          <button onClick={() => navigate('/Profile')}
            style={{ position: 'absolute', top: 16, left: 16, background: 'rgba(255,255,255,0.9)', border: 'none', borderRadius: 12, padding: '8px 14px', cursor: 'pointer', fontSize: 13, fontWeight: 700, color: '#374151', fontFamily: 'Heebo, sans-serif', backdropFilter: 'blur(4px)' }}>
            ערוך פרופיל
          </button>
        )}
      </div>

      {/* ── Profile card ── */}
      <div className="wide-on-desktop" style={{ maxWidth: 640, margin: '0 auto', padding: '0 16px' }}>
        <div style={{ background: '#fff', borderRadius: 16, padding: '20px', marginTop: -50, position: 'relative', boxShadow: '0 4px 24px rgba(0,0,0,0.1)', marginBottom: 16 }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 16 }}>
            <div style={{ width: 72, height: 72, borderRadius: '50%', border: '3px solid #fff', boxShadow: '0 2px 12px rgba(0,0,0,0.15)', overflow: 'hidden', flexShrink: 0, background: '#0d9e6e', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              {profile.avatar_url
                ? <img src={profile.avatar_url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                : <span style={{ fontSize: 28, color: '#fff', fontWeight: 800 }}>{profile.name[0].toUpperCase()}</span>
              }
            </div>

            <div style={{ flex: 1, minWidth: 0 }}>
              <h1 style={{ margin: 0, fontWeight: 800, fontSize: 20, color: '#0f172a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {profile.name}
              </h1>
              {profile.username && <div style={{ fontSize: 13, color: '#64748b', marginBottom: 4 }}><bdi dir="ltr">@{profile.username}</bdi></div>}
              <span style={{ fontSize: 12, fontWeight: 700, color: '#0d9e6e', background: '#f0fdf4', borderRadius: 16, padding: '3px 10px', border: '1px solid #bbf7d0' }}>
                {levelLabel(xp)}
              </span>
            </div>
            <button type="button" onClick={share}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minHeight: 40, padding: '0 14px', borderRadius: 12, border: '1.5px solid #0d9e6e', background: '#fff', color: '#0d9e6e', fontWeight: 800, fontSize: 13, cursor: 'pointer', fontFamily: 'Heebo, sans-serif', flexShrink: 0 }}>
              <Share2 size={15} aria-hidden="true" /> שיתוף
            </button>
          </div>

          <LevelBar xp={xp} />

          {profile.bio && (
            <div style={{ marginTop: 14, fontSize: 14, color: '#475569', lineHeight: 1.65, borderTop: '1px solid #f1f5f9', paddingTop: 12 }}>
              {profile.bio}
            </div>
          )}

          <div style={{ display: 'flex', gap: 0, marginTop: 16, borderTop: '1px solid #f1f5f9', paddingTop: 14 }}>
            {[
              { label: 'מסלולים', value: trips.length },
              { label: 'דיווחים', value: profile.reports_count || 0 },
              { label: 'ביקורות', value: profile.reviews_count || 0 },
              { label: 'XP', value: xp },
            ].map((s, i) => (
              <div key={s.label} style={{ flex: 1, textAlign: 'center', borderRight: i < 3 ? '1px solid #f1f5f9' : 'none' }}>
                <div style={{ fontSize: 18, fontWeight: 800, color: '#0d9e6e' }}>{s.value.toLocaleString()}</div>
                <div style={{ fontSize: 11, color: '#64748b', fontWeight: 600 }}>{s.label}</div>
              </div>
            ))}
          </div>

          {(instagram || site) && (
            <div style={{ display: 'flex', gap: 10, marginTop: 12, flexWrap: 'wrap' }}>
              {instagram && (
                <a href={`https://instagram.com/${instagram}`} target="_blank" rel="noopener noreferrer"
                  style={{ fontSize: 12, color: '#e1306c', fontWeight: 700, textDecoration: 'none', background: '#fdf2f8', borderRadius: 16, padding: '4px 12px', border: '1px solid #f9a8d4' }}>
                  @{instagram}
                </a>
              )}
              {site && (
                <a href={site} target="_blank" rel="noopener noreferrer"
                  style={{ fontSize: 12, color: '#0284c7', fontWeight: 700, textDecoration: 'none', background: '#f0f9ff', borderRadius: 16, padding: '4px 12px', border: '1px solid #bae6fd' }}>
                  אתר אישי
                </a>
              )}
            </div>
          )}
        </div>

        {/* ── Public trips ── */}
        <div style={{ marginBottom: 16 }}>
          <div style={{ fontSize: 17, fontWeight: 800, color: '#0f172a', marginBottom: 14, display: 'flex', alignItems: 'center', gap: 8 }}>
            <span>המסלולים הציבוריים</span>
            <span style={{ fontSize: 13, color: '#64748b', fontWeight: 500 }}>({trips.length})</span>
          </div>

          {trips.length === 0 && (
            <div style={{ background: '#fff', borderRadius: 16, padding: '40px 20px', textAlign: 'center', color: '#64748b', boxShadow: '0 2px 12px rgba(0,0,0,0.05)' }}>
              <div style={{ fontSize: 40, marginBottom: 10 }}><Glyph e="🏔️" /></div>
              <div style={{ fontWeight: 700, fontSize: 15 }}>אין מסלולים ציבוריים עדיין</div>
            </div>
          )}

          <div className="cards-auto" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 12 }}>
            {trips.map(trip => (
              <TripMiniCard key={trip.id} trip={trip} onClick={() => navigate(`/trips/${trip.id}`)} />
            ))}
          </div>
        </div>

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
                </div>
              ))}
            </div>
          </section>
        )}

        {/* ── Community Places ── */}
        {communityPois.length > 0 && (
          <div style={{ marginBottom: 16 }}>
            <div style={{ fontSize: 17, fontWeight: 800, color: '#0f172a', marginBottom: 14, display: 'flex', alignItems: 'center', gap: 8 }}>
              <span>מיקומים שהוסיף לקהילה</span>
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
                        : <Glyph e="📍" />}
                    </div>
                    <div style={{ flex: 1, padding: '12px 14px' }}>
                      <div style={{ fontWeight: 800, fontSize: 14, color: '#0f172a', marginBottom: 4 }}>{poi.name}</div>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <span style={{ fontSize: 11, color: '#64748b', background: '#f8fafc', borderRadius: 8, padding: '2px 8px', border: '1px solid #e2e8f0' }}>{poi.category}</span>
                        {poi.region && <span style={{ fontSize: 11, color: '#64748b', background: '#f8fafc', borderRadius: 8, padding: '2px 8px', border: '1px solid #e2e8f0' }}><Glyph e="📍" /> {poi.region}</span>}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {profile.favorite_regions?.length && profile.favorite_regions.length > 0 ? (
          <div style={{ background: '#fff', borderRadius: 16, padding: '16px 18px', boxShadow: '0 2px 12px rgba(0,0,0,0.05)' }}>
            <div style={{ fontWeight: 800, fontSize: 15, color: '#0f172a', marginBottom: 10 }}>אזורים אהובים</div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {profile.favorite_regions.map((r: string) => (
                <span key={r} style={{ fontSize: 12, fontWeight: 700, color: '#0d9e6e', background: '#f0fdf4', borderRadius: 16, padding: '4px 12px', border: '1px solid #bbf7d0' }}>{r}</span>
              ))}
            </div>
          </div>
        ) : null}
      </div>

      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  );
}
