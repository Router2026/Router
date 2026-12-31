import React, { useEffect, useLayoutEffect, useState, lazy, Suspense } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation, useNavigationType } from 'react-router-dom';

// We manage scroll restoration manually so Chrome doesn't override it on back navigation.
if (globalThis.window !== undefined) globalThis.window.history.scrollRestoration = 'manual';

// Scroll to top on every forward navigation (PUSH/REPLACE).
// Back navigation (POP) is left to each page to handle — Explore restores its
// own position via useLayoutEffect with a cached snapshot.
function ScrollToTop() {
  const { pathname } = useLocation();
  const navType = useNavigationType();
  useLayoutEffect(() => {
    if (navType !== 'POP') globalThis.window.scrollTo({ top: 0, behavior: 'instant' });
  }, [pathname, navType]);
  return null;
}
import Layout from './components/Layout';
import Home  from './pages/Home';
import Login from './pages/Login';
import Landing from './pages/Landing';

const Pricing         = lazy(() => import('./pages/Pricing'));
const About           = lazy(() => import('./pages/About'));
const AccessibilityStatement = lazy(() => import('./pages/AccessibilityStatement'));
const DeleteAccount   = lazy(() => import('./pages/DeleteAccount'));
const ConfirmEmailChange = lazy(() => import('./pages/ConfirmEmailChange'));
const Explore         = lazy(() => import('./pages/Explore'));
const MapView         = lazy(() => import('./pages/MapView'));
const TripPlanner     = lazy(() => import('./pages/TripPlanner'));
const PLANNER_LOGIN_REASON = 'כדי לתכנן מסלול עם AI צריך להתחבר. אחרי ההתחברות נחזיר אותך לתכנון.';
const POIDetail       = lazy(() => import('./pages/POIDetail'));
const TripDetail      = lazy(() => import('./pages/TripDetail'));
const TripLive        = lazy(() => import('./pages/TripLive'));
const Invite          = lazy(() => import('./pages/Invite'));
const Plans           = lazy(() => import('./pages/Plans'));
const PlanDetail      = lazy(() => import('./pages/PlanDetail'));
const PlanJoin        = lazy(() => import('./pages/PlanJoin'));
const TripRecap       = lazy(() => import('./pages/TripRecap'));
const Profile         = lazy(() => import('./pages/Profile'));
const PublicUserProfile = lazy(() => import('./pages/PublicUserProfile'));
const Reports         = lazy(() => import('./pages/Reports'));
const CommunityVideos = lazy(() => import('./pages/CommunityVideos'));
const Leaderboard     = lazy(() => import('./pages/Leaderboard'));
const AddReport       = lazy(() => import('./pages/AddReport'));
const AddReview       = lazy(() => import('./pages/AddReview'));
const UploadVideo     = lazy(() => import('./pages/UploadVideo'));
const MyTrips         = lazy(() => import('./pages/MyTrips'));
const Register        = lazy(() => import('./pages/Register'));
const VerifyEmail     = lazy(() => import('./pages/VerifyEmail'));
const ForgotPassword  = lazy(() => import('./pages/ForgotPassword'));
const ResetPassword   = lazy(() => import('./pages/ResetPassword'));
const RouteGenerator  = lazy(() => import('./pages/RouteGenerator'));
const AdminPanel      = lazy(() => import('./pages/AdminPanel'));
const AgentPlanner    = lazy(() => import('./pages/AgentPlanner'));
const AdminPlaces     = lazy(() => import('./pages/AdminPlaces'));
const AdminGoogleSync = lazy(() => import('./pages/AdminGoogleSync'));
const AdminImportPlaces = lazy(() => import('./pages/AdminImportPlaces'));
const ContributePOI   = lazy(() => import('./pages/ContributePOI'));
const PublicTrips     = lazy(() => import('./pages/PublicTrips'));
const PublicTripDetail = lazy(() => import('./pages/PublicTripDetail'));
const Notifications   = lazy(() => import('./pages/Notifications'));
const Favorites       = lazy(() => import('./pages/Favorites'));
const ProfileEdit     = lazy(() => import('./pages/ProfileEdit'));
const MyPlaces        = lazy(() => import('./pages/MyPlaces'));
const EditMyPlace     = lazy(() => import('./pages/EditMyPlace'));
const AuthCallback    = lazy(() => import('./pages/AuthCallback'));
const NotFound        = lazy(() => import('./pages/NotFound'));
const TermsOfService  = lazy(() => import('./pages/TermsOfService'));
const PrivacyPolicy   = lazy(() => import('./pages/PrivacyPolicy'));
const LegalDisclaimer = lazy(() => import('./pages/LegalDisclaimer'));

/**
 * Suspense fallback while a page's chunk loads. Chunks usually come from the service worker
 * cache in a few ms, so it stays blank for the first 250 ms instead of flashing "טוען...".
 */
function PageLoader() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setShow(true), 250);
    return () => clearTimeout(t);
  }, []);
  return (
    <output aria-label="טוען" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, height: '60vh', color: '#64748b', fontFamily: 'Heebo, sans-serif', fontSize: 15 }}>
      {show && <><Spinner size={20} color="#0d9e6e" /> טוען...</>}
    </output>
  );
}

import { Toaster } from 'sonner';
import { AuthProvider, useAuth } from './context/AuthContext';
import { TripBucketProvider } from './context/TripBucketContext';
import { AssistantProvider } from './context/AssistantContext';
import { FavoritesProvider } from './context/FavoritesContext';
import GuestBanner from './components/GuestBanner';
import OnboardingTour, { useShouldShowTour } from './components/OnboardingTour';
import InstallPrompt from './components/InstallPrompt';
import { ConfirmHost } from './components/ConfirmDialog';
import { setAuthToken } from './api';
import { syncAccountUiState } from './utils/uiState';
import './index.css';
import Spinner from './components/Spinner';
import { AppErrorBoundary, BootScreen } from './components/AppStatus';

function TokenSync() {
  const { token } = useAuth();
  useEffect(() => { setAuthToken(token); }, [token]);
  return null;
}

const Wrap = ({ name, children }: Readonly<{ name: string; children: React.ReactNode }>) => (
  <Layout currentPageName={name}>{children}</Layout>
);

/**
 * Protects a route.
 * allowGuest=true  → guests can see it (read-only browse)
 * allowGuest=false → must be a real registered user
 */
function RequireAuth({ children, allowGuest = false, reason }: Readonly<{
  children: React.ReactNode; allowGuest?: boolean;
  /** Shown on the sign-in screen instead of the generic "this page needs sign-in". */
  reason?: string;
}>) {
  const { user, isLoading, isGuest, restoreFailed, retryRestore } = useAuth();
  const location = useLocation();

  // A visible spinner while the saved session is checked (it used to be gray "טוען..." text,
  // easy to miss as a blank page), and a retry when the check failed on a slow network.
  if (isLoading) return <BootScreen />;
  if (restoreFailed) return <BootScreen failed onRetry={retryRestore} />;

  // Not authenticated at all → send to login
  if (!user && !isGuest) return <Navigate to="/Login" state={{ from: location, reason }} replace />;

  // Guest trying to access a registered-only page → send to login
  if (isGuest && !allowGuest) return <Navigate to="/Login" state={{ from: location, reason }} replace />;

  return <>{children}</>;
}

/**
 * "/" for a first-time visitor (not signed in, not a guest) is the landing page;
 * guests and members get the home feed.
 */
function HomeOrLanding({ home, landing }: Readonly<{ home: React.ReactNode; landing: React.ReactNode }>) {
  const { user, isGuest, isLoading, restoreFailed, retryRestore } = useAuth();
  // It rendered nothing here while the session was checked: a blank page for seconds on "/".
  if (isLoading) return <BootScreen />;
  if (restoreFailed) return <BootScreen failed onRetry={retryRestore} />;
  return <>{!user && !isGuest ? landing : home}</>;
}

/** Inner app rendered inside Router so GuestBanner can use useNavigate */
function AppRoutes() {
  const { user, isGuest, isLoading } = useAuth();
  const location = useLocation();
  const accountId = user && !isGuest ? String(user.id) : null;
  // Which one-time screens this account already saw (tour, install prompt); guests: device only.
  const [uiStateFor, setUiStateFor] = useState<string | null>(null);
  useEffect(() => {
    if (!accountId) return;
    let live = true;
    syncAccountUiState().catch(() => { /* fall back to this device's answers */ }).finally(() => { if (live) setUiStateFor(accountId); });
    return () => { live = false; };
  }, [accountId]);
  const uiReady = !accountId || uiStateFor === accountId;
  // Guests came to look around: no 14-step tour on arrival (they can still open it later).
  const { show: showTour, markDone } = useShouldShowTour(uiReady && !isLoading, !!user && !isGuest);

  return (
    <>
      <ScrollToTop />
      <TokenSync />
      <GuestBanner />
      <InstallPrompt ready={uiReady} blocked={showTour} />
      {(!!user || isGuest) && showTour && <OnboardingTour onComplete={markDone} />}

      <AppErrorBoundary resetKey={location.pathname}>
      <Suspense fallback={<PageLoader />}>
      <Routes>
        {/* ── Auth & callback ───────────────────────────────── */}
        <Route path="/Login" element={<Wrap name="Login"><Login /></Wrap>} />
        <Route path="/Register" element={<Wrap name="Register"><Register /></Wrap>} />
        <Route path="/VerifyEmail" element={<Wrap name="VerifyEmail"><VerifyEmail /></Wrap>} />
        <Route path="/ForgotPassword" element={<Wrap name="ForgotPassword"><ForgotPassword /></Wrap>} />
        <Route path="/ResetPassword" element={<Wrap name="ResetPassword"><ResetPassword /></Wrap>} />
        <Route path="/auth/callback" element={<AuthCallback />} />
        <Route path="/ContributePOI" element={<ContributePOI />} />
        <Route path="/terms" element={<Wrap name="TermsOfService"><TermsOfService /></Wrap>} />
        <Route path="/privacy" element={<Wrap name="PrivacyPolicy"><PrivacyPolicy /></Wrap>} />
        <Route path="/disclaimer" element={<Wrap name="LegalDisclaimer"><LegalDisclaimer /></Wrap>} />
        <Route path="/welcome" element={<Wrap name="Landing"><Landing /></Wrap>} />
        <Route path="/pricing" element={<Wrap name="Pricing"><Pricing /></Wrap>} />
        <Route path="/about" element={<Wrap name="About"><About /></Wrap>} />
        <Route path="/accessibility" element={<Wrap name="AccessibilityStatement"><AccessibilityStatement /></Wrap>} />
        <Route path="/delete-account" element={<Wrap name="DeleteAccount"><DeleteAccount /></Wrap>} />
        <Route path="/confirm-email" element={<Wrap name="ConfirmEmailChange"><ConfirmEmailChange /></Wrap>} />

        {/* ── Fully public (no auth needed) ────────────────── */}
        <Route path="/trips" element={<Wrap name="Trips"><PublicTrips /></Wrap>} />
        <Route path="/trips/:id" element={<Wrap name="TripDetail"><PublicTripDetail /></Wrap>} />
        {/* Invite links from WhatsApp: preview is public, joining asks to sign in */}
        <Route path="/invite/:token" element={<Wrap name="Invite"><Invite /></Wrap>} />
        {/* Group plans: the link and the plan page also work for guests who joined with just a name */}
        <Route path="/join/:token" element={<Wrap name="PlanJoin"><PlanJoin /></Wrap>} />
        <Route path="/plans/:id" element={<Wrap name="PlanDetail"><PlanDetail /></Wrap>} />
        <Route path="/plans" element={<RequireAuth><Wrap name="Plans"><Plans /></Wrap></RequireAuth>} />
        <Route path="/u/:username" element={<Wrap name="UserProfile"><PublicUserProfile /></Wrap>} />
        <Route path="/profile/:id" element={<Wrap name="UserProfile"><PublicUserProfile /></Wrap>} />
        {/* Shared trip links (WhatsApp): the server shows a shared trip to anyone, a private one only to its people */}
        <Route path="/TripDetail" element={<Wrap name="TripDetail"><TripDetail /></Wrap>} />
        <Route path="/my-places" element={<RequireAuth><Wrap name="MyPlaces"><MyPlaces /></Wrap></RequireAuth>} />
        <Route path="/my-places/:id/edit" element={<RequireAuth><Wrap name="EditMyPlace"><EditMyPlace /></Wrap></RequireAuth>} />

        {/* ── Guest-accessible (read-only browsing) ─────────── */}
        <Route path="/" element={<HomeOrLanding home={<Wrap name="Home"><Home /></Wrap>} landing={<Wrap name="Landing"><Landing /></Wrap>} />} />
        <Route path="/Home" element={<RequireAuth allowGuest><Wrap name="Home"><Home /></Wrap></RequireAuth>} />
        <Route path="/Explore" element={<RequireAuth allowGuest><Wrap name="Explore"><Explore /></Wrap></RequireAuth>} />
        <Route path="/MapView" element={<RequireAuth allowGuest><Wrap name="MapView"><MapView /></Wrap></RequireAuth>} />
        <Route path="/POIDetail" element={<RequireAuth allowGuest><Wrap name="POIDetail"><POIDetail /></Wrap></RequireAuth>} />
        <Route path="/Reports" element={<RequireAuth allowGuest><Wrap name="Reports"><Reports /></Wrap></RequireAuth>} />
        <Route path="/Leaderboard" element={<RequireAuth allowGuest><Wrap name="Leaderboard"><Leaderboard /></Wrap></RequireAuth>} />
        <Route path="/CommunityVideos" element={<RequireAuth allowGuest><Wrap name="CommunityVideos"><CommunityVideos /></Wrap></RequireAuth>} />

        {/* ── Registered users only ────────────────────────── */}
        {/* Public: anyone can explore the planner; the page asks for sign-in before generating. */}
        <Route path="/TripPlanner" element={<RequireAuth reason={PLANNER_LOGIN_REASON}><Wrap name="TripPlanner"><TripPlanner /></Wrap></RequireAuth>} />
        <Route path="/TripLive" element={<RequireAuth><Wrap name="TripLive"><TripLive /></Wrap></RequireAuth>} />
        <Route path="/TripRecap" element={<RequireAuth><Wrap name="TripRecap"><TripRecap /></Wrap></RequireAuth>} />
        <Route path="/Profile" element={<RequireAuth><Wrap name="Profile"><Profile /></Wrap></RequireAuth>} />
        <Route path="/AddReport" element={<RequireAuth><Wrap name="AddReport"><AddReport /></Wrap></RequireAuth>} />
        <Route path="/AddReview" element={<RequireAuth><Wrap name="AddReview"><AddReview /></Wrap></RequireAuth>} />
        <Route path="/UploadVideo" element={<RequireAuth><Wrap name="UploadVideo"><UploadVideo /></Wrap></RequireAuth>} />
        <Route path="/MyTrips" element={<RequireAuth><Wrap name="MyTrips"><MyTrips /></Wrap></RequireAuth>} />
        <Route path="/RouteGenerator" element={<RequireAuth><Wrap name="RouteGenerator"><RouteGenerator /></Wrap></RequireAuth>} />
        <Route path="/Admin" element={<RequireAuth><Wrap name="Admin"><AdminPanel /></Wrap></RequireAuth>} />
        <Route path="/Admin/places" element={<RequireAuth><Wrap name="AdminPlaces"><AdminPlaces /></Wrap></RequireAuth>} />
        <Route path="/Admin/google" element={<RequireAuth><Wrap name="AdminGoogleSync"><AdminGoogleSync /></Wrap></RequireAuth>} />
        <Route path="/Admin/places/import" element={<RequireAuth><Wrap name="AdminImportPlaces"><AdminImportPlaces /></Wrap></RequireAuth>} />
        {/* Admin preview of the six trip agents (the page redirects non-admins). */}
        <Route path="/AgentPlanner" element={<RequireAuth><Wrap name="AgentPlanner"><AgentPlanner /></Wrap></RequireAuth>} />
        <Route path="/notifications" element={<RequireAuth><Wrap name="Notifications"><Notifications /></Wrap></RequireAuth>} />
        <Route path="/favorites" element={<RequireAuth><Wrap name="Favorites"><Favorites /></Wrap></RequireAuth>} />
        <Route path="/profile/edit" element={<RequireAuth><Wrap name="ProfileEdit"><ProfileEdit /></Wrap></RequireAuth>} />

        {/* Unknown paths: a 404 page with the nav (Vercel also answers 404, see vercel.json) */}
        <Route path="*" element={<Wrap name="NotFound"><NotFound /></Wrap>} />
      </Routes>
      </Suspense>
      </AppErrorBoundary>
    </>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <TripBucketProvider>
        <AssistantProvider>
        <FavoritesProvider>
          <Router>
            <AppRoutes />
          </Router>
          <ConfirmHost />
          <Toaster
            position="bottom-center"
            toastOptions={{
              style: {
                fontFamily: 'Heebo, sans-serif',
                direction: 'rtl',
                textAlign: 'right',
              },
            }}
          />
        </FavoritesProvider>
        </AssistantProvider>
      </TripBucketProvider>
    </AuthProvider>
  );
}