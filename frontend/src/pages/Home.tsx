import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Camera, Car, ChevronLeft, ChevronRight, Droplets, Landmark, Leaf, Map as MapIcon,
  MapPin, Megaphone, Mountain, Route, Telescope, Users,
  type LucideIcon,
} from 'lucide-react';
import { REGION_ICONS } from '../utils/regionIcons';
import { type POI, type NearbyPOI } from '../api';
import { useFeaturedLocations, useRegions, useNearbyUserLocations } from '../hooks/useLocations';
import NotificationBell from '../components/NotificationBell';
import { useAuth } from '../context/AuthContext';
import Disclaimer from '../components/Disclaimer';
import RatingBadges from '../components/RatingBadges';
import RecapReminder from '../components/RecapReminder';
import { HERO_IMAGE } from '../utils/constants';
import LoadError from '../components/LoadError';

// Visual scale used across this page: cards 14px radius, chips 8px; titles 800, card titles 700.
const R_CARD = 14;
const R_CHIP = 8;
const TEXT = '#1a2e2a';
const MUTED = '#64748b';
const PRIMARY = '#0d9e6e';
const CARD_SHADOW = '0 1px 3px rgba(0,0,0,0.06), 0 4px 14px rgba(0,0,0,0.05)';

const CATEGORIES: { name: string; Icon: LucideIcon; color: string; bg: string; key: string }[] = [
  { name: 'מסלולי מים', Icon: Droplets, color: '#0891b2', bg: '#ecfeff', key: 'נחל' },
  { name: 'תצפיות', Icon: Mountain, color: '#b45309', bg: '#fffbeb', key: 'מצפה' },
  { name: 'היסטוריה', Icon: Landmark, color: '#7c3aed', bg: '#f5f3ff', key: 'אתר היסטורי' },
  { name: 'משפחות', Icon: Users, color: PRIMARY, bg: '#f0fdf8', key: 'טבע' },
  { name: "ג'יפים", Icon: Car, color: '#dc2626', bg: '#fef2f2', key: 'גיאולוגיה' },
  { name: 'צילום', Icon: Camera, color: '#4f46e5', bg: '#eef2ff', key: 'מצפה' },
];

const CATEGORY_COLORS: Record<string, string> = {
  'נחל': '#0891b2', 'מצפה': '#d97706', 'אתר היסטורי': '#7c3aed',
  'טבע': PRIMARY, 'גיאולוגיה': '#dc2626', 'חוף': '#0ea5e9',
  'גן לאומי': '#16a34a', 'מדבר': '#b45309',
};

function formatDistance(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)} מ'`;
  return `${(meters / 1000).toFixed(1)} ק"מ`;
}

function CategoryIcon({ category, color }: Readonly<{ category: string; color: string }>) {
  const props = { size: 30, color, strokeWidth: 1.6, 'aria-hidden': true } as const;
  if (category.includes('נחל')) return <Droplets {...props} />;
  if (category.includes('מצפה')) return <Mountain {...props} />;
  if (category.includes('היסטור')) return <Landmark {...props} />;
  return <Leaf {...props} />;
}

const lift = {
  onMouseEnter: (e: React.MouseEvent<HTMLElement>) => { e.currentTarget.style.transform = 'translateY(-2px)'; },
  onMouseLeave: (e: React.MouseEvent<HTMLElement>) => { e.currentTarget.style.transform = 'translateY(0)'; },
};

// ── Shared place card ────────────────────────────────────────────────────────
interface PlaceCardProps {
  poi: POI | NearbyPOI;
  badge?: React.ReactNode;
  onClick: () => void;
}

function PlaceCard({ poi, badge, onClick }: Readonly<PlaceCardProps>) {
  const color = CATEGORY_COLORS[poi.category] || PRIMARY;
  const img = (poi as POI & { thumbnail?: string }).thumbnail || poi.main_image || poi.images?.[0];

  return (
    <button
      onClick={onClick}
      {...lift}
      style={{
        flexShrink: 0, width: 160, background: '#fff', border: 'none',
        borderRadius: R_CARD, overflow: 'hidden', cursor: 'pointer',
        boxShadow: CARD_SHADOW, fontFamily: 'Heebo, sans-serif',
        textAlign: 'right', padding: 0, transition: 'transform 0.15s', position: 'relative',
        // A <button> centers its content vertically; when the row stretches a card to match a
        // taller neighbour (2-line name), that leaves a white gap above the photo. Pin to top.
        display: 'flex', flexDirection: 'column', justifyContent: 'flex-start', alignItems: 'stretch',
      }}
    >
      <div style={{
        height: 100, flexShrink: 0, position: 'relative', overflow: 'hidden',
        background: img ? '#e2e8f0' : `${color}1f`,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}>
        {img && (
          <img src={img} alt={poi.name}
            loading="lazy" decoding="async"
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }}
            onError={e => { e.currentTarget.style.display = 'none'; e.currentTarget.onerror = null; }}
          />
        )}
        {!img && <CategoryIcon category={poi.category} color={color} />}
        {badge && <div style={{ position: 'absolute', top: 8, right: 8, zIndex: 1 }}>{badge}</div>}
        <RatingBadges place={poi} tone="dark" size={12}
          style={{ position: 'absolute', bottom: 8, left: 8, zIndex: 1, borderRadius: R_CHIP }} />
      </div>
      <div style={{ padding: '10px 12px 12px' }}>
        <div style={{
          fontSize: 13, fontWeight: 700, color: TEXT, lineHeight: 1.35, marginBottom: 6,
          display: '-webkit-box', WebkitLineClamp: 2,
          WebkitBoxOrient: 'vertical', overflow: 'hidden',
        }}>
          {poi.name}
        </div>
        <div style={{
          display: 'inline-block',
          background: `${color}14`, color,
          fontSize: 10, fontWeight: 600, borderRadius: R_CHIP / 2 + 2, padding: '2px 7px',
        }}>
          {poi.category}
        </div>
      </div>
    </button>
  );
}

/** Small label on top of a place photo (featured / distance). */
function PhotoBadge({ Icon, children }: Readonly<{ Icon: LucideIcon; children: React.ReactNode }>) {
  return (
    <div style={{
      background: 'rgba(255,255,255,0.92)', borderRadius: R_CHIP, padding: '3px 7px',
      fontSize: 10, color: TEXT, fontWeight: 700,
      display: 'flex', alignItems: 'center', gap: 4,
      boxShadow: '0 1px 4px rgba(0,0,0,0.12)', backdropFilter: 'blur(4px)',
    }}>
      <Icon size={11} color={PRIMARY} strokeWidth={2.4} aria-hidden="true" />
      {children}
    </div>
  );
}

// ── Horizontal scroll row ────────────────────────────────────────────────────
function HScrollRow({ children }: Readonly<{ children: React.ReactNode }>) {
  const ref = useRef<HTMLDivElement>(null);
  // RTL: later cards sit to the left, so "next" scrolls left (negative).
  const page = (dir: 1 | -1) => ref.current?.scrollBy({ left: -dir * ref.current.clientWidth * 0.8, behavior: 'smooth' });
  return (
    <div style={{ position: 'relative' }}>
      <button type="button" className="hscroll-arrow" aria-label="הקודם" onClick={() => page(-1)} style={{ right: 4 }}>
        <ChevronRight size={18} aria-hidden="true" />
      </button>
      <button type="button" className="hscroll-arrow" aria-label="הבא" onClick={() => page(1)} style={{ left: 4 }}>
        <ChevronLeft size={18} aria-hidden="true" />
      </button>
      <div
        ref={ref}
        className="pretty-scroll"
        style={{
          display: 'flex',
          gap: 12,
          overflowX: 'auto',
          // overflow-x:auto also clips vertically — leave room for the card shadow and hover lift.
          paddingTop: 6,
          paddingBottom: 12,
          WebkitOverflowScrolling: 'touch',
          paddingRight: 16,
          paddingLeft: 16,
          scrollbarWidth: 'thin',
          scrollbarColor: '#cbd5e1 transparent'
        }}
      >
        {children}
      </div>
    </div>
  );
}

// ── Skeleton placeholder ─────────────────────────────────────────────────────
function SkeletonCard() {
  return (
    <div style={{ flexShrink: 0, width: 160, borderRadius: R_CARD, overflow: 'hidden', background: '#f1f5f9' }}>
      <div style={{ height: 100, background: '#e2e8f0' }} />
      <div style={{ padding: '10px 12px 12px' }}>
        <div style={{ height: 12, background: '#e2e8f0', borderRadius: 6, marginBottom: 6 }} />
        <div style={{ height: 10, background: '#e2e8f0', borderRadius: 6, width: '60%' }} />
      </div>
    </div>
  );
}

// ── Section header ───────────────────────────────────────────────────────────
interface SectionHeaderProps {
  title: string; actionLabel?: string; onAction?: () => void;
}
function SectionHeader({ title, actionLabel, onAction }: Readonly<SectionHeaderProps>) {
  return (
    <div style={{
      display: 'flex', justifyContent: 'space-between', alignItems: 'center',
      marginBottom: 12, padding: '0 16px',
    }}>
      {actionLabel && onAction
        ? <button onClick={onAction} style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 13, color: PRIMARY, fontWeight: 600, fontFamily: 'Heebo, sans-serif' }}>{actionLabel}</button>
        : <span />
      }
      <span style={{ fontSize: 17, fontWeight: 800, color: TEXT }}>{title}</span>
    </div>
  );
}

/** Square tinted tile holding a line icon. */
function IconTile({ Icon, color, bg, size = 42 }: Readonly<{ Icon: LucideIcon; color: string; bg: string; size?: number }>) {
  return (
    <div style={{ width: size, height: size, borderRadius: 12, background: bg, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
      <Icon size={Math.round(size * 0.5)} color={color} strokeWidth={2} aria-hidden="true" />
    </div>
  );
}

/** Empty / permission state shown in place of a row of cards. */
function EmptyNote({ Icon, title, text, children }: Readonly<{ Icon: LucideIcon; title: string; text: string; children?: React.ReactNode }>) {
  return (
    <div style={{
      margin: '0 16px', background: '#fff', borderRadius: R_CARD,
      padding: '18px 20px', display: 'flex', alignItems: 'center', gap: 14,
      boxShadow: CARD_SHADOW,
    }}>
      <IconTile Icon={Icon} color={PRIMARY} bg="#f0fdf8" size={44} />
      <div style={{ textAlign: 'right', flex: 1 }}>
        <div style={{ fontSize: 14, fontWeight: 700, color: TEXT, marginBottom: 3 }}>{title}</div>
        <div style={{ fontSize: 12, color: MUTED, lineHeight: 1.6 }}>{text}</div>
        {children}
      </div>
    </div>
  );
}

/** Half-width shortcut tile (my trips / reports). */
function ShortcutTile({ Icon, title, text, onClick }: Readonly<{ Icon: LucideIcon; title: string; text: string; onClick: () => void }>) {
  return (
    <button onClick={onClick} {...lift}
      style={{ background: '#fff', border: 'none', borderRadius: R_CARD, padding: '16px', cursor: 'pointer', fontFamily: 'Heebo, sans-serif', textAlign: 'right', boxShadow: CARD_SHADOW, transition: 'transform 0.15s', display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 10 }}>
      <IconTile Icon={Icon} color={PRIMARY} bg="#f0fdf8" size={38} />
      <div style={{ width: '100%' }}>
        <div style={{ fontSize: 14, fontWeight: 700, color: TEXT }}>{title}</div>
        <div style={{ fontSize: 11, color: MUTED, marginTop: 2 }}>{text}</div>
      </div>
    </button>
  );
}

// ── helpers ───────────────────────────────────────────────────────────────────
function buildExploreUrl(search: string) {
  const qs = search ? `?q=${encodeURIComponent(search)}` : '';
  return `/Explore${qs}`;
}

// ── Main component ───────────────────────────────────────────────────────────
/** Corner badge on a home card that needs an account. */
function LockBadge() {
  return (
    <span aria-hidden="true" style={{
      position: 'absolute', top: 10, left: 10, display: 'inline-flex', alignItems: 'center', gap: 4,
      background: '#f1f5f9', color: '#475569', borderRadius: 999, padding: '3px 8px', fontSize: 11, fontWeight: 700,
    }}>
      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>
      התחברות
    </span>
  );
}

export default function Home() {
  const navigate = useNavigate();
  const { isLoggedIn } = useAuth();
  /** Members-only card: guests go to sign-in with the reason, and come back to the page after. */
  const openMembersOnly = (path: string, reason: string) => {
    if (isLoggedIn) navigate(path);
    else navigate('/Login', { state: { from: { pathname: path }, reason } });
  };

  const [search, setSearch] = useState('');

  // ── React Query hooks — data is cached across navigations ────────────────
  // Navigating away and back will show cached data instantly;
  // a background refetch only happens after staleTime (5 min for nearby,
  // 15 min for featured, 60 min for regions — see useLocations.ts).
  const { data: regions = [], isError: regionsFailed, isFetching: regionsFetching, refetch: refetchRegions } = useRegions();
  const { data: featured = [], isLoading: featuredLoading, isError: featuredFailed, isFetching: featuredFetching, refetch: refetchFeatured } = useFeaturedLocations(10);
  const { data: nearby = [], isLoading: nearbyLoading, isError: nearbyFailed, isFetching: nearbyFetching, refetch: refetchNearby,
    geoError: locationError } = useNearbyUserLocations(10, 30000);

  const handleSearchNavigate = () => navigate(buildExploreUrl(search));

  const displayRegions = regions.slice(0, 6);

  const mainCard: React.CSSProperties = {
    flex: 1, background: '#fff', border: 'none', borderRadius: R_CARD, padding: '18px', cursor: 'pointer',
    fontFamily: 'Heebo, sans-serif', display: 'flex', flexDirection: 'column', alignItems: 'flex-start',
    justifyContent: 'space-between', minHeight: 124, boxShadow: '0 4px 20px rgba(0,0,0,0.08)', transition: 'transform 0.15s',
  };

  return (
    <div style={{ background: '#f0f4f3', minHeight: '100vh', direction: 'rtl', width: '100%' }}>

      {/* ── Hero ── */}
      <div style={{ position: 'relative', height: 280, overflow: 'hidden', width: '100%', background: 'linear-gradient(135deg, #065f46, #0d9e6e)' }}>
        <img
          src={HERO_IMAGE.src}
          alt=""
          aria-hidden="true"
          fetchPriority="high"
          decoding="async"
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', objectPosition: 'center 45%' }}
        />
        <a href={HERO_IMAGE.creditUrl} target="_blank" rel="noopener noreferrer"
          style={{ position: 'absolute', bottom: 34, left: 8, zIndex: 3, fontSize: 10, color: 'rgba(255,255,255,0.8)', direction: 'ltr', textDecoration: 'none' }}>
          {HERO_IMAGE.credit}
        </a>
        {/* Dark-to-green scrim: lets the photo show through instead of a flat green wash. */}
        <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(180deg, rgba(6,40,30,0.35) 0%, rgba(6,78,59,0.78) 100%)' }} />
        <div className="wide-on-desktop" style={{ maxWidth: 600, margin: '0 auto', position: 'relative', zIndex: 2, padding: '50px 24px 0', textAlign: 'right' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
            <img src="/icons/icon-192.png" alt="" width={44} height={44}
              style={{ width: 44, height: 44, borderRadius: '50%', flexShrink: 0, border: '2px solid rgba(255,255,255,0.85)', boxShadow: '0 4px 14px rgba(0,0,0,0.2)' }} />
            <h1 style={{ margin: 0, fontSize: 28, fontWeight: 800, color: '#fff', lineHeight: 1.2, letterSpacing: '-0.01em' }}>Router</h1>
            <NotificationBell color="#fff" style={{ marginInlineStart: 'auto' }} />
          </div>
          <div style={{ fontSize: 16, color: 'rgba(255,255,255,0.9)', marginBottom: 28 }}>גלו מסלולים ייחודיים בטבע ישראל</div>
          <div style={{ background: '#fff', borderRadius: R_CARD, padding: '10px 10px 10px 16px', display: 'flex', alignItems: 'center', gap: 10, boxShadow: '0 8px 32px rgba(0,0,0,0.15)' }}>
            <input value={search} onChange={e => setSearch(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') handleSearchNavigate(); }}
              placeholder="חפשו מסלול, אתר, אזור..." aria-label="חיפוש מסלול, אתר או אזור" type="search" enterKeyHint="search"
              style={{ flex: 1, border: 'none', outline: 'none', fontSize: 15, fontFamily: 'Heebo, sans-serif', color: TEXT, background: 'transparent', textAlign: 'right', paddingRight: 6 }} />
            <button onClick={handleSearchNavigate}
              style={{ background: PRIMARY, border: 'none', borderRadius: 10, padding: '8px 16px', cursor: 'pointer', color: '#fff', fontWeight: 700, fontSize: 14, fontFamily: 'Heebo, sans-serif' }}>חפשו</button>
          </div>
        </div>
      </div>

      <div className="wide-on-desktop" style={{ maxWidth: 600, margin: '0 auto', paddingBottom: 120 }}>

        {/* ── Main Action Cards ── */}
        <div data-tour="home-plan" className="home-actions" style={{ padding: '0 16px', marginTop: -30, position: 'relative', zIndex: 10, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 28 }}>
          {/* Members only, like the other planners: guests go to sign-in and come back here. */}
          <button onClick={() => openMembersOnly('/TripPlanner', 'כדי לתכנן מסלול עם AI צריך להתחבר. אחרי ההתחברות נחזיר אותך לתכנון.')}
            aria-label={isLoggedIn ? 'תכנון מסלול AI' : 'תכנון מסלול AI (דורש התחברות)'} {...lift} style={{ ...mainCard, position: 'relative' }}>
            {!isLoggedIn && <LockBadge />}
            <IconTile Icon={Route} color="#fff" bg={PRIMARY} />
            <div style={{ textAlign: 'right', width: '100%', marginTop: 'auto' }}>
              <div style={{ fontSize: 16, fontWeight: 800, color: '#1e293b', marginBottom: 2 }}>תכנון מסלול</div>
              <div style={{ fontSize: 13, color: MUTED }}>AI בונה לך מסלול</div>
            </div>
          </button>

          <button onClick={() => navigate('/Explore')} {...lift} style={mainCard}>
            <IconTile Icon={MapPin} color="#fff" bg="#4f46e5" />
            <div style={{ textAlign: 'right', width: '100%', marginTop: 'auto' }}>
              <div style={{ fontSize: 16, fontWeight: 800, color: '#1e293b', marginBottom: 2 }}>גילוי אתרים</div>
              <div style={{ fontSize: 13, color: MUTED }}>גלו מקומות חדשים</div>
            </div>
          </button>

          <button onClick={() => openMembersOnly('/RouteGenerator', 'כדי לבנות מסלול עצמאי צריך להתחבר. אחרי ההתחברות נחזיר אותך לבונה המסלולים.')}
            aria-label={isLoggedIn ? undefined : 'מסלול עצמאי (דורש התחברות)'} {...lift} style={{ ...mainCard, position: 'relative' }}>
            {!isLoggedIn && <LockBadge />}
            <IconTile Icon={MapIcon} color="#fff" bg="#0ea5e9" />
            <div style={{ textAlign: 'right', width: '100%', marginTop: 'auto' }}>
              <div style={{ fontSize: 16, fontWeight: 800, color: '#1e293b', marginBottom: 2 }}>מסלול עצמאי</div>
              <div style={{ fontSize: 13, color: MUTED }}>בוחרים אתרים בעצמכם</div>
            </div>
          </button>

          <button onClick={() => openMembersOnly('/plans', 'כדי לתכנן טיול עם חברים צריך להתחבר. אחרי ההתחברות נחזיר אותך לתכנון הקבוצתי.')}
            aria-label={isLoggedIn ? undefined : 'תכנון קבוצתי (דורש התחברות)'} {...lift} style={{ ...mainCard, position: 'relative' }}>
            {!isLoggedIn && <LockBadge />}
            <IconTile Icon={Users} color="#fff" bg="#7c3aed" />
            <div style={{ textAlign: 'right', width: '100%', marginTop: 'auto' }}>
              <div style={{ fontSize: 16, fontWeight: 800, color: '#1e293b', marginBottom: 2 }}>תכנון קבוצתי</div>
              <div style={{ fontSize: 13, color: MUTED }}>מתכננים יחד עם חברים</div>
            </div>
          </button>
        </div>

        {/* ── Featured Places ── */}
        <div style={{ marginBottom: 28 }}>
          <SectionHeader title="מקומות מומלצים" actionLabel="הכל" onAction={() => navigate('/Explore')} />
          {featuredLoading && (
            <HScrollRow>{[1, 2, 3, 4].map(i => <SkeletonCard key={i} />)}</HScrollRow>
          )}
          {!featuredLoading && featured.length > 0 && (
            <HScrollRow>
              {featured.map(poi => (
                <PlaceCard
                  key={poi.id}
                  poi={poi}
                  onClick={() => navigate(`/POIDetail?id=${poi.id}`)}
                />
              ))}
            </HScrollRow>
          )}
          {featuredFailed && featured.length === 0 && (
            <LoadError message="המקומות המומלצים לא נטענו" busy={featuredFetching} onRetry={() => { void refetchFeatured(); }} />
          )}
          {!featuredLoading && !featuredFailed && featured.length === 0 && (
            <p style={{ padding: '0 16px', color: '#64748b', fontSize: 13, textAlign: 'center' }}>
              אין מקומות מומלצים כרגע
            </p>
          )}
        </div>

        {/* ── Nearby Places ── */}
        <div style={{ marginBottom: 28 }}>
          <SectionHeader
            title="קרוב אליך"
            actionLabel={nearby.length > 0 ? 'במפה' : undefined}
            onAction={() => navigate('/MapView')}
          />
          {nearbyLoading && (
            <HScrollRow>{[1, 2, 3, 4].map(i => <SkeletonCard key={i} />)}</HScrollRow>
          )}
          {!nearbyLoading && nearby.length > 0 && (
            <HScrollRow>
              {nearby.map(poi => (
                <PlaceCard
                  key={poi.id}
                  poi={poi}
                  badge={<PhotoBadge Icon={MapPin}>{formatDistance((poi as NearbyPOI).distance_meters)}</PhotoBadge>}
                  onClick={() => navigate(`/POIDetail?id=${poi.id}`)}
                />
              ))}
            </HScrollRow>
          )}
          {!nearbyLoading && nearby.length === 0 && locationError && (
            <EmptyNote Icon={MapPin} title="גלו אתרים קרובים אליך" text="אפשרו גישה למיקום כדי לראות מה קרוב אליך" />
          )}
          {nearbyFailed && nearby.length === 0 && (
            <LoadError message="המקומות הקרובים לא נטענו" busy={nearbyFetching} onRetry={() => { void refetchNearby(); }} />
          )}
          {!nearbyLoading && !nearbyFailed && nearby.length === 0 && !locationError && (
            <EmptyNote Icon={Telescope} title="לא נמצאו מקומות קרובים" text="נסו להרחיב את טווח החיפוש או לגלות אתרים נוספים">
              <button
                onClick={() => navigate('/Explore')}
                style={{
                  marginTop: 10, padding: '7px 14px',
                  background: PRIMARY,
                  border: 'none', borderRadius: R_CHIP, cursor: 'pointer',
                  color: '#fff', fontSize: 12, fontWeight: 700,
                  fontFamily: 'Heebo, sans-serif',
                  display: 'inline-flex', alignItems: 'center', gap: 4,
                }}
              >
                גילוי אתרים <ChevronLeft size={14} aria-hidden="true" />
              </button>
            </EmptyNote>
          )}
        </div>

        {/* ── After a trip: "how was it?" ── */}
        {isLoggedIn && <div style={{ padding: '0 16px' }}><RecapReminder /></div>}

        {/* ── Recommended Regions ── */}
        <div style={{ marginBottom: 28 }}>
          <SectionHeader title="אזורים מומלצים" actionLabel="במפה" onAction={() => navigate('/MapView')} />
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 12, padding: '0 16px' }}>
            {displayRegions.map(region => {
              const RegionIcon = REGION_ICONS[region.name] || MapPin;
              return (
                <button key={region.id} onClick={() => navigate(`/MapView?region=${encodeURIComponent(region.name)}&lat=${region.center_lat}&lng=${region.center_lng}&zoom=${region.zoom}`)}
                  {...lift}
                  style={{ background: '#fff', border: 'none', borderRadius: R_CARD, overflow: 'hidden', cursor: 'pointer', boxShadow: CARD_SHADOW, textAlign: 'right', fontFamily: 'Heebo, sans-serif', padding: 0, transition: 'transform 0.15s' }}>
                  <div style={{ height: 80, background: `linear-gradient(135deg, ${region.color}, ${region.color}b3)`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <RegionIcon size={34} color="rgba(255,255,255,0.92)" strokeWidth={1.6} aria-hidden="true" />
                  </div>
                  <div style={{ padding: '10px 14px 12px' }}>
                    <div style={{ fontSize: 14, fontWeight: 700, color: TEXT }}>{region.name}</div>
                    <div style={{ fontSize: 11, color: '#64748b', marginTop: 2, display: 'flex', alignItems: 'center', gap: 4 }}>
                      <MapIcon size={11} aria-hidden="true" /> צפייה במפה
                    </div>
                  </div>
                </button>
              );
            })}
            {regionsFailed && displayRegions.length === 0 && (
              <div style={{ gridColumn: '1 / -1' }}>
                <LoadError message="האזורים לא נטענו" busy={regionsFetching} onRetry={() => { void refetchRegions(); }} />
              </div>
            )}
            {!regionsFailed && displayRegions.length === 0 && [1, 2, 3, 4].map(i => (
              <div key={i} style={{ background: '#f1f5f9', borderRadius: R_CARD, height: 138 }} />
            ))}
          </div>
        </div>

        {/* ── Categories ── */}
        <div style={{ marginBottom: 28 }}>
          <SectionHeader title="קטגוריות" actionLabel="הכל" onAction={() => navigate('/Explore')} />
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10, padding: '0 16px' }}>
            {CATEGORIES.map(cat => (
              <button key={cat.name}
                onClick={() => navigate(`/Explore?category=${encodeURIComponent(cat.key)}`)}
                {...lift}
                style={{ background: '#fff', border: 'none', borderRadius: R_CARD, padding: '14px 10px', cursor: 'pointer', boxShadow: CARD_SHADOW, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, fontFamily: 'Heebo, sans-serif', transition: 'transform 0.15s' }}>
                <IconTile Icon={cat.Icon} color={cat.color} bg={cat.bg} size={44} />
                <span style={{ fontSize: 12, fontWeight: 600, color: TEXT }}>{cat.name}</span>
              </button>
            ))}
          </div>
        </div>

        {/* ── Quick actions ── */}
        <div style={{ padding: '0 16px 32px', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <ShortcutTile Icon={Route} title="המסלולים שלי" text="הצג מסלולים שמורים" onClick={() => navigate('/MyTrips')} />
            {isLoggedIn
              ? <ShortcutTile Icon={Megaphone} title="הוסף דיווח" text="מה קורה בשטח" onClick={() => navigate('/AddReport')} />
              : <ShortcutTile Icon={Megaphone} title="דיווחים" text="מה קורה בשטח" onClick={() => navigate('/Reports')} />}
          </div>
        </div>
        <Disclaimer />

      </div>
    </div>
  );
}
