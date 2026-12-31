// src/pages/Profile.tsx — my own page: who I am, what I gave the community, AI plans and credits,
// and the way to everything that is mine. The parts load on their own; only the header waits.

import { useState, type CSSProperties } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Bell, ChevronLeft, CirclePlus, Clapperboard, Compass, Download, Globe, Heart, Images, LogOut, MapPin, Pencil, Route, Shield, UserRound, Users, type LucideIcon,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import CreditsCard from '../components/CreditsCard';
import IconText from '../components/IconText';
import { openOnboardingTour } from '../components/OnboardingTour';
import Spinner from '../components/Spinner';
import ProfileStats, { ContributionBadges } from '../components/community/ProfileStats';
import RouterBadge from '../components/community/RouterBadge';
import { C } from '../components/community/routeFacts';
import { useInstallPrompt } from '../hooks/useInstallPrompt';
import { useMyReports } from '../hooks/useReports';
import { useMe, useMyFollows, useUnreadCount } from '../hooks/useUserProfile';
import { instagramHandle, profilePath, webUrl } from '../utils/profileLinks';
import { formatReportAge } from '../utils/reportAge';

const card: CSSProperties = { background: '#fff', borderRadius: 16, padding: 20, marginBottom: 14, boxShadow: '0 2px 10px rgba(0,0,0,0.05)' };
const h2: CSSProperties = { margin: '0 0 12px', fontSize: 18, fontWeight: 800, color: C.ink };
const rowStyle: CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 12, width: '100%', minHeight: 52, padding: '0 4px', border: 'none', background: 'none', color: C.ink,
  fontFamily: 'Heebo, sans-serif', fontWeight: 700, fontSize: 15, cursor: 'pointer', textAlign: 'right', textDecoration: 'none', boxSizing: 'border-box',
};

function RowContent({ icon: Icon, label, count, color = C.accent }: Readonly<{ icon: LucideIcon; label: string; count?: number; color?: string }>) {
  return (
    <>
      <Icon size={20} color={color} aria-hidden="true" style={{ flexShrink: 0 }} />
      <span style={{ flex: 1 }}>{label}</span>
      {!!count && <span style={{ minWidth: 22, padding: '2px 7px', boxSizing: 'border-box', borderRadius: 999, background: '#dc2626', color: '#fff', fontSize: 12, fontWeight: 800, textAlign: 'center' }}>{count}</span>}
      <ChevronLeft size={18} color={C.faint} aria-hidden="true" />
    </>
  );
}

/** Mine only: other people see how many, not who. */
function Follows({ list }: Readonly<{ list: 'followers' | 'following' }>) {
  const { data, isLoading } = useMyFollows(list);
  if (isLoading) return <p style={{ margin: '12px 0 0', fontSize: 14, color: C.muted }}>טוען…</p>;
  if (!data?.length) return <p style={{ margin: '12px 0 0', fontSize: 14, color: C.muted }}>{list === 'followers' ? 'אין עוקבים עדיין.' : 'עוד לא עקבת אחרי אף אחד. כפתור המעקב נמצא בדף הציבורי של כל מטייל.'}</p>;
  return (
    <ul style={{ listStyle: 'none', margin: '12px 0 0', padding: 0, display: 'flex', flexWrap: 'wrap', gap: 8 }}>
      {data.map(p => (
        <li key={p.id}>
          <Link to={profilePath(p.username, p.id)} style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minHeight: 44, padding: '0 14px 0 12px', borderRadius: 999, border: `1px solid ${C.line}`, color: C.ink, fontSize: 14, fontWeight: 700, textDecoration: 'none' }}>
            {p.avatar_url ? <img src={p.avatar_url} alt="" loading="lazy" style={{ width: 28, height: 28, borderRadius: '50%', objectFit: 'cover' }} /> : <UserRound size={18} color={C.muted} aria-hidden="true" />}
            {p.name}<RouterBadge badge={p.badge_type} size={10} />
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default function Profile() {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const { available: installAvailable, isIos, triggerInstall } = useInstallPrompt();
  const [showIosSteps, setShowIosSteps] = useState(false);
  const [follows, setFollows] = useState<'followers' | 'following' | null>(null);
  // Same cache entry as ProfileEdit (useMe), so a saved bio shows at once.
  const { data: profile, isLoading, isError, refetch, isFetching } = useMe(!!user);
  const { data: reports } = useMyReports(user?.id);
  const { data: unread = 0 } = useUnreadCount(!!user);

  if (!user && !isLoading) {
    return (
      <div style={{ background: C.bg, minHeight: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', direction: 'rtl', padding: 20, fontFamily: 'Heebo, sans-serif' }}>
        <h1 style={{ margin: '0 0 8px', fontSize: 22, fontWeight: 800, color: C.ink }}>אינך מחובר</h1>
        <p style={{ margin: '0 0 24px', fontSize: 15, lineHeight: 1.6, color: C.muted, textAlign: 'center', maxWidth: 300 }}>כדי לראות את הפרופיל והמסלולים שלך צריך להיכנס לחשבון.</p>
        <Link to="/Login" style={{ display: 'inline-flex', alignItems: 'center', minHeight: 48, padding: '0 32px', borderRadius: 14, background: '#047857', color: '#fff', fontSize: 16, fontWeight: 800, textDecoration: 'none' }}>כניסה לחשבון</Link>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div style={{ background: C.bg, minHeight: '100vh', direction: 'rtl', fontFamily: 'Heebo, sans-serif' }}>
        <div style={{ height: 130, background: '#047857' }} />
        {/* Visible from the first frame: shapes alone read as a blank page on a slow phone. */}
        <output aria-live="polite" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, padding: 32, color: '#475569', fontSize: 15, fontWeight: 600 }}>
          <Spinner size={16} color="#0d9e6e" /> טוען את הפרופיל…
        </output>
      </div>
    );
  }

  // It didn't load (a timeout or server error): say so, instead of showing made-up zeros as if they were the user's.
  if (isError && !profile) {
    return (
      <div role="alert" style={{ background: C.bg, minHeight: '70vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12, direction: 'rtl', padding: 24, textAlign: 'center', fontFamily: 'Heebo, sans-serif' }}>
        <h1 style={{ fontSize: 20, fontWeight: 800, color: C.ink, margin: 0 }}>הפרופיל לא נטען</h1>
        <p style={{ fontSize: 15, color: '#475569', margin: 0, maxWidth: 320, lineHeight: 1.6 }}>החיבור איטי או שהשרת לא ענה. אפשר לנסות שוב.</p>
        <button type="button" onClick={() => { void refetch(); }} disabled={isFetching} aria-busy={isFetching}
          style={{ padding: '12px 28px', border: 'none', borderRadius: 14, background: '#047857', color: '#fff', fontSize: 15, fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit', minHeight: 44, display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          {isFetching && <Spinner size={14} />} ניסיון נוסף
        </button>
      </div>
    );
  }

  const name = profile?.full_name || user?.full_name || profile?.username || 'הפרופיל שלי';
  const username = profile?.username || user?.username;
  const site = webUrl(profile?.website), instagram = instagramHandle(profile?.instagram);
  const mine: [LucideIcon, string, string, number?][] = [
    [Bell, 'התראות', '/notifications', unread], [Route, 'המסלולים שלי', '/MyTrips'], [Heart, 'מועדפים ומסלולים שמורים', '/favorites'], [MapPin, 'המקומות שהוספתי', '/my-places'],
  ];
  const community: [LucideIcon, string, string][] = [
    ...(profile ? [[Globe, 'הדף הציבורי שלי', profilePath(profile.username, profile.id)] as [LucideIcon, string, string]] : []),
    [Images, 'מסלולי הקהילה', '/trips'], [Users, 'התורמים לקהילה', '/Leaderboard'], [Clapperboard, 'סרטונים מהקהילה', '/CommunityVideos'], [CirclePlus, 'הוספת מקום', '/ContributePOI'],
  ];
  const list = (rows: [LucideIcon, string, string, number?][]) => (
    <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
      {rows.map(([icon, label, to, count], i) => (
        <li key={to} style={{ borderTop: i ? `1px solid ${C.line}` : 'none' }}><Link to={to} style={rowStyle}><RowContent icon={icon} label={label} count={count} /></Link></li>
      ))}
    </ul>
  );

  return (
    <div style={{ background: C.bg, minHeight: '100vh', direction: 'rtl', paddingBottom: 96, fontFamily: 'Heebo, sans-serif' }}>
      <div style={{ height: 150, background: profile?.cover_image ? `url(${profile.cover_image}) center/cover no-repeat` : '#047857' }} />

      <div className="wide-on-desktop" style={{ maxWidth: 640, margin: '-44px auto 0', padding: '0 16px' }}>
        <header style={card}>
          <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
            <div style={{ width: 76, height: 76, borderRadius: '50%', flexShrink: 0, overflow: 'hidden', background: 'linear-gradient(135deg, #0d9e6e, #34d399)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 28, color: '#fff', fontWeight: 800 }}>
              {profile?.avatar_url ? <img src={profile.avatar_url} style={{ width: '100%', height: '100%', objectFit: 'cover' }} alt="" /> : name.charAt(0).toUpperCase()}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <h1 style={{ margin: 0, fontSize: 22, lineHeight: 1.3, fontWeight: 800, color: C.ink, overflowWrap: 'anywhere' }}>{name}<RouterBadge badge={profile?.badge_type} size={12} /></h1>
              {username && <div style={{ fontSize: 14, color: C.muted }}><bdi dir="ltr">@{username}</bdi></div>}
            </div>
          </div>
          {profile?.bio && <p style={{ margin: '14px 0 0', fontSize: 15, lineHeight: 1.7, color: C.text, whiteSpace: 'pre-line', overflowWrap: 'anywhere', maxWidth: '70ch' }}>{profile.bio}</p>}
          {(instagram || site || !!profile?.favorite_regions?.length) && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 18px', marginTop: 12, fontSize: 14, color: '#475569' }}>
              {!!profile?.favorite_regions?.length && <IconText icon={MapPin} size={15}>{profile.favorite_regions.join(', ')}</IconText>}
              {instagram && <a href={`https://instagram.com/${instagram}`} target="_blank" rel="noopener noreferrer" style={{ color: '#047857', fontWeight: 700 }}><bdi dir="ltr">@{instagram}</bdi> באינסטגרם</a>}
              {site && <a href={site} target="_blank" rel="noopener noreferrer" style={{ color: '#047857', fontWeight: 700 }}>אתר אישי</a>}
            </div>
          )}
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 14 }}>
            {(['followers', 'following'] as const).map(k => {
              const n = (k === 'followers' ? profile?.followers_count : profile?.following_count) ?? 0;
              return (
                <button key={k} type="button" aria-expanded={follows === k} onClick={() => setFollows(f => (f === k ? null : k))}
                  style={{ minHeight: 44, padding: '0 14px', borderRadius: 12, border: `1.5px solid ${follows === k ? C.accent : C.line}`, background: '#fff', color: C.text, fontSize: 14, cursor: 'pointer', fontFamily: 'inherit' }}>
                  <b style={{ color: C.ink }}>{n}</b> {k === 'followers' ? 'עוקבים' : 'במעקב'}
                </button>
              );
            })}
            <Link to="/profile/edit" style={{ display: 'inline-flex', alignItems: 'center', gap: 7, minHeight: 44, padding: '0 16px', boxSizing: 'border-box', borderRadius: 12, border: '1.5px solid #047857', color: '#047857', fontSize: 14, fontWeight: 700, textDecoration: 'none', marginInlineStart: 'auto' }}><Pencil size={15} aria-hidden="true" />עריכת פרופיל</Link>
          </div>
          {follows && <Follows list={follows} />}
        </header>

        <div className="cards-2col">
          <section aria-labelledby="gave-title" style={card}>
            <h2 id="gave-title" style={h2}>התרומה שלי לקהילה</h2>
            <ProfileStats user={profile ?? {}} />
            <ContributionBadges badges={profile?.badges} style={{ marginTop: 16 }} />
          </section>

          <CreditsCard style={card} />

          <nav aria-label="שלי" style={{ ...card, padding: '8px 16px' }}>{list(mine)}</nav>
          <nav aria-label="קהילה" style={{ ...card, padding: '8px 16px' }}>{list(community)}</nav>

          {!!reports?.length && (
            <section aria-labelledby="my-reports" style={card}>
              <h2 id="my-reports" style={h2}>הדיווחים האחרונים שלי</h2>
              <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                {reports.slice(0, 3).map((r, i) => (
                  <li key={r.id} style={{ padding: '10px 0', borderTop: i ? `1px solid ${C.line}` : 'none' }}>
                    <div style={{ fontSize: 14, fontWeight: 700, color: C.ink }}>{r.poi_name || 'דיווח כללי'}</div>
                    <div style={{ fontSize: 13, color: C.muted }}>{r.report_type} · {formatReportAge(r.created_date)}{r.verified ? ' · אומת' : ''}</div>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div style={{ ...card, padding: '8px 16px' }}>
            {user?.is_admin && <Link to="/Admin" style={{ ...rowStyle, borderBottom: `1px solid ${C.line}` }}><RowContent icon={Shield} label="לוח ניהול" color={C.purple} /></Link>}
            <button type="button" onClick={openOnboardingTour} style={rowStyle}><RowContent icon={Compass} label="הדרכה על האפליקציה" /></button>
            {installAvailable && (
              <>
                <button type="button" aria-expanded={isIos ? showIosSteps : undefined} onClick={() => (isIos ? setShowIosSteps(v => !v) : triggerInstall())} style={{ ...rowStyle, borderTop: `1px solid ${C.line}` }}><RowContent icon={Download} label="התקנת האפליקציה" /></button>
                {isIos && showIosSteps && (
                  <ol style={{ margin: '0 0 12px', paddingInlineStart: 36, fontSize: 14, lineHeight: 1.9, color: C.text }}>
                    <li>לוחצים על כפתור השיתוף בסרגל התחתון של Safari</li><li>גוללים למטה ובוחרים ״הוספה למסך הבית״</li><li>לוחצים ״הוספה״</li>
                  </ol>
                )}
              </>
            )}
            <button type="button" onClick={() => { logout(); navigate('/Login'); }} style={{ ...rowStyle, borderTop: `1px solid ${C.line}`, color: '#b91c1c' }}><LogOut size={20} aria-hidden="true" /><span>יציאה מהחשבון</span></button>
          </div>
        </div>
      </div>
    </div>
  );
}
