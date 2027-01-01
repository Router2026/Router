import React, { useLayoutEffect, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useUnreadCount } from '../hooks/useUserProfile';
import PlanJobBar from './planner/PlanJobBar';
import { PAGE_SEO, applySeo } from '../seo';

// Inactive nav icon + label colour: #64748b on white is 4.8:1, past WCAG AA for small text.
const INACTIVE = '#64748b';

const HomeIcon = ({ a }: { a: boolean }) => <svg width="22" height="22" viewBox="0 0 24 24" fill={a ? '#0d9e6e' : 'none'} stroke={a ? '#0d9e6e' : INACTIVE} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><polyline points="9 22 9 12 15 12 15 22" /></svg>;
const MapIcon = ({ a }: { a: boolean }) => <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={a ? '#0d9e6e' : INACTIVE} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6" /><line x1="8" y1="2" x2="8" y2="18" /><line x1="16" y1="6" x2="16" y2="22" /></svg>;
const DiscoveryIcon = ({ a }: { a: boolean }) => <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={a ? '#0d9e6e' : INACTIVE} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10" /><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76" /></svg>;
const AlertIcon = ({ a }: { a: boolean }) => <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={a ? '#0d9e6e' : INACTIVE} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.73 21a2 2 0 0 1-3.46 0" /></svg>;
const PersonIcon = ({ a }: { a: boolean }) => <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={a ? '#0d9e6e' : INACTIVE} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" /></svg>;
const CommunityIcon = ({ a }: { a: boolean }) => <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={a ? '#0d9e6e' : INACTIVE} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 21v-2a4 4 0 0 0-4-4H4a4 4 0 0 0-4 4v2" /><circle cx="7" cy="7" r="4" /><path d="M21 9c0 4.5-4 9-4 9s-4-4.5-4-9a4 4 0 0 1 8 0z" /><circle cx="17" cy="9" r="1.5" /></svg>;

const NAV_ITEMS = [
  { label: 'בית', value: 'Home', tourId: 'nav-home', Icon: ({ active }: { active: boolean }) => <HomeIcon a={active} />, path: '/' },
  { label: 'מפה', value: 'MapView', tourId: 'nav-map', Icon: ({ active }: { active: boolean }) => <MapIcon a={active} />, path: '/MapView' },
  { label: 'גילוי אתרים', value: 'Explore', tourId: 'nav-explore', Icon: ({ active }: { active: boolean }) => <DiscoveryIcon a={active} />, path: '/Explore' },
  { label: 'קהילה', value: 'trips', tourId: 'nav-community', Icon: ({ active }: { active: boolean }) => <CommunityIcon a={active} />, path: '/trips' },
  { label: 'דיווחים', value: 'Reports', tourId: 'nav-reports', Icon: ({ active }: { active: boolean }) => <AlertIcon a={active} />, path: '/Reports' },
  { label: 'פרופיל', value: 'Profile', tourId: 'nav-profile', Icon: ({ active }: { active: boolean }) => <PersonIcon a={active} />, path: '/Profile' },
];

/** Which tab lights up for a path: the tab's own page plus the pages reached from it. */
const TAB_PATHS: Record<string, string[]> = {
  Home: ['/', '/Home'],
  MapView: ['/MapView'],
  Explore: ['/Explore'],
  trips: ['/trips', '/Leaderboard'],
  Reports: ['/Reports'],
  Profile: ['/Profile', '/profile/edit', '/MyTrips', '/favorites', '/my-places', '/plans', '/notifications'],
};

function isTabActive(tab: string, pathname: string): boolean {
  const p = pathname.toLowerCase();
  return (TAB_PATHS[tab] ?? []).some(base => {
    const b = base.toLowerCase();
    return b === '/' ? p === '/' : p === b || p.startsWith(b + '/');
  });
}

const HIDE_NAV = new Set(['TripDetail', 'AddReport', 'AddReview', 'Login', 'Register', 'Landing', 'Pricing']);

export default function Layout({ children, currentPageName }: Readonly<{ children: React.ReactNode; currentPageName: string }>) {
  const location = useLocation();
  const { user, isGuest } = useAuth();
  const showNav = !HIDE_NAV.has(currentPageName);
  const { data: unread = 0 } = useUnreadCount(!!user && !isGuest && showNav);
  const skipRef = useRef<HTMLAnchorElement>(null);

  // Page defaults; a layout effect so detail pages' useSeo (a passive effect) runs after it and wins.
  useLayoutEffect(() => {
    applySeo(PAGE_SEO[currentPageName] ?? { title: currentPageName }, { pathname: location.pathname, search: location.search });
  }, [currentPageName, location.pathname, location.search]);

  return (
    <div className={showNav ? 'app-shell has-nav' : 'app-shell'} style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh', width: '100%', ...(showNav ? {} : { '--fab-bottom': 'calc(24px + var(--safe-bottom))' }) } as React.CSSProperties}>
      {/* Skip to main content — keyboard accessibility */}
      <a
        ref={skipRef}
        href="#main-content"
        style={{ position: 'absolute', top: -40, left: 0, zIndex: 99999, padding: '8px 16px', background: '#0d9e6e', color: '#fff', fontWeight: 700, borderRadius: '0 0 8px 0', transition: 'top 0.2s', fontFamily: 'Heebo, sans-serif', fontSize: 14 }}
        onFocus={e => (e.currentTarget.style.top = '0')}
        onBlur={e => (e.currentTarget.style.top = '-40px')}
      >
        דלג לתוכן הראשי
      </a>

      <main id="main-content" className="app-main" tabIndex={-1} style={{ flex: 1, paddingBottom: showNav ? 72 : 0, paddingTop: 'var(--safe-top)', width: '100%', overflowX: 'hidden', outline: 'none' }}>
        <PlanJobBar enabled={!!user && !isGuest} />
        {children}
      </main>

      {showNav && (
        <nav
          aria-label="ניווט ראשי"
          className="app-nav"
          style={{ position: 'fixed', bottom: 0, left: 0, right: 0, zIndex: 2000, background: '#fff', borderTop: '1px solid #e8f5f1', boxShadow: '0 -4px 20px rgba(13,158,110,0.08)', paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
        >
          <div className="app-nav-inner" style={{ display: 'flex', justifyContent: 'space-around', alignItems: 'center', maxWidth: 640, margin: '0 auto', padding: '6px 0 4px' }}>
            {NAV_ITEMS.map(({ label, value, tourId, Icon, path }) => {
              const active = isTabActive(value, location.pathname);
              // These nav items are locked for guest users: the link goes to sign-in, then back here
              const hasNews = value === 'Profile' && unread > 0;
              const guestLocked = isGuest && (value === 'TripPlanner' || value === 'Profile');
              return (
                <Link
                  key={value}
                  data-tour={tourId}
                  to={guestLocked ? '/Login' : path}
                  state={guestLocked ? { from: { pathname: path } } : undefined}
                  aria-label={guestLocked ? `${label} — דרוש חשבון` : hasNews ? `${label}, ${unread} התראות חדשות` : label}
                  aria-current={active ? 'page' : undefined}
                  style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, background: 'none', border: 'none', cursor: 'pointer', padding: '5px 2px', borderRadius: 12, minWidth: 44, opacity: guestLocked ? 0.7 : 1, position: 'relative', textDecoration: 'none', WebkitTapHighlightColor: 'transparent' }}
                >
                  <div style={{ width: 38, height: 32, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 10, background: active ? '#e8f9f3' : 'transparent', transition: 'all 0.2s' }}>
                    <Icon active={active} />
                  </div>
                  <span style={{ fontSize: 11, whiteSpace: 'nowrap', fontWeight: active ? 700 : 500, color: active ? '#0d9e6e' : INACTIVE, fontFamily: 'Heebo, sans-serif' }}>{label}</span>
                  {hasNews && <span aria-hidden="true" style={{ position: 'absolute', top: 5, right: 'calc(50% - 16px)', width: 10, height: 10, borderRadius: '50%', background: '#dc2626', border: '2px solid #fff' }} />}
                  {guestLocked && (
                    <div aria-hidden="true" style={{ position: 'absolute', top: 2, right: 6, width: 12, height: 12, background: '#fbbf24', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <svg width="7" height="7" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>
                    </div>
                  )}
                </Link>
              );
            })}
          </div>
        </nav>
      )}
    </div>
  );
}
