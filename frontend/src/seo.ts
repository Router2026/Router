/**
 * Per-page <title>, meta description, canonical and social cards.
 * Layout applies the page defaults (keyed by the name App.tsx gives Layout); detail pages
 * override them with useSeo once their data loads. The static tags in index.html are what
 * crawlers that don't run JS (WhatsApp, Facebook, Twitter) see.
 */
import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

export const SITE_URL = ((import.meta.env.VITE_SITE_URL as string | undefined) ?? 'https://routeril.com').replace(/\/$/, '');
export const SITE_NAME = 'Router';
export const DEFAULT_DESCRIPTION = 'גלו אתרי טבע בישראל, תכננו מסלולים ושתפו חוויות מהשטח.';
export const DEFAULT_IMAGE = `${SITE_URL}/pwa-icon.jpg`;

export interface SeoInfo {
  title: string;
  description?: string;
  /** Private pages, auth flows and the 404 page stay out of search results. */
  noindex?: boolean;
  /** Absolute image URL for social cards. */
  image?: string | null;
}

const PRIVATE: Omit<SeoInfo, 'title'> = { noindex: true };

/** Every page name used in App.tsx (`<Wrap name=...>`). seo.test.ts checks none is missing. */
export const PAGE_SEO: Record<string, SeoInfo> = {
  Landing:         { title: 'אתרי טבע וטיולים בישראל', description: 'מפה, דיווחים מהשטח ומסלולי טיול בישראל. חינם, בעברית.' },
  Pricing:         { title: 'מחירים', description: 'מה עולה ב-Router: כרגע הכול חינם.' },
  About:           { title: 'אודות וצור קשר', description: 'מה זה Router, מאיפה המידע ואיך יוצרים איתנו קשר.' },
  AccessibilityStatement: { title: 'הצהרת נגישות', description: 'הצהרת הנגישות של Router: מה נעשה, מגבלות ידועות ואיך לפנות אלינו.' },
  DeleteAccount:   { title: 'מחיקת חשבון', description: 'איך מוחקים חשבון ב-Router ומה קורה למידע.' },
  Home:            { title: 'טיולים בטבע ישראל', description: DEFAULT_DESCRIPTION },
  Explore:         { title: 'גילוי אתרים', description: 'חיפוש אתרי טבע, מעיינות, תצפיות ומסלולים בכל הארץ, לפי אזור וקטגוריה.' },
  MapView:         { title: 'מפת אתרים', description: 'מפה של אתרי טבע וטיולים בישראל לפי אזורים.' },
  POIDetail:       { title: 'אתר טבע', description: DEFAULT_DESCRIPTION },
  Reports:         { title: 'דיווחים מהשטח', description: 'דיווחים עדכניים מטיילים: מצב מסלולים, מים במעיינות, עומס וסגירות.' },
  Leaderboard:     { title: 'טבלת המובילים', description: 'המטיילים שתרמו הכי הרבה לקהילת Router.' },
  CommunityVideos: { title: 'סרטוני הקהילה', description: 'סרטונים קצרים מטיולים בישראל שצילמו חברי הקהילה.' },
  Trips:           { title: 'מסלולי הקהילה', description: 'מסלולי טיול שמטיילים פרסמו, עם עצירות, תמונות ודירוגים.' },
  TripDetail:      { title: 'מסלול', ...PRIVATE },
  TripPlanner:     { title: 'תכנון טיול', description: 'תכנון מסלול טיול יומי בישראל לפי אזור, סגנון והרכב הקבוצה.' },
  UserProfile:     { title: 'פרופיל מטייל', description: 'המסלולים, הדיווחים והביקורות של מטייל בקהילת Router.' },
  Invite:          { title: 'הזמנה לטיול', ...PRIVATE },
  PlanJoin:        { title: 'הצטרפות לתכנון', ...PRIVATE },
  PlanDetail:      { title: 'תכנון קבוצתי', ...PRIVATE },
  Plans:           { title: 'התכנונים שלי', ...PRIVATE },
  Login:           { title: 'התחברות', ...PRIVATE },
  Register:        { title: 'הרשמה', ...PRIVATE },
  VerifyEmail:     { title: 'אימות אימייל', ...PRIVATE },
  ForgotPassword:  { title: 'שכחתי סיסמה', ...PRIVATE },
  ResetPassword:   { title: 'איפוס סיסמה', ...PRIVATE },
  ConfirmEmailChange: { title: 'אישור כתובת אימייל', ...PRIVATE },
  TermsOfService:  { title: 'תנאי שימוש', description: 'תנאי השימוש באפליקציית Router.' },
  PrivacyPolicy:   { title: 'מדיניות פרטיות', description: 'מדיניות הפרטיות של אפליקציית Router.' },
  LegalDisclaimer: { title: 'הסתייגות משפטית', description: 'הסתייגות משפטית לגבי המידע באפליקציית Router.' },
  MyPlaces:        { title: 'המקומות שהוספתי', ...PRIVATE },
  EditMyPlace:     { title: 'עריכת מקום', ...PRIVATE },
  TripLive:        { title: 'טיול פעיל', ...PRIVATE },
  TripRecap:       { title: 'סיכום טיול', ...PRIVATE },
  Profile:         { title: 'הפרופיל שלי', ...PRIVATE },
  AddReport:       { title: 'דיווח חדש', ...PRIVATE },
  AddReview:       { title: 'ביקורת חדשה', ...PRIVATE },
  UploadVideo:     { title: 'העלאת סרטון', ...PRIVATE },
  MyTrips:         { title: 'הטיולים שלי', ...PRIVATE },
  RouteGenerator:  { title: 'בונה המסלולים', ...PRIVATE },
  Admin:           { title: 'ניהול', ...PRIVATE },
  AdminPlaces:     { title: 'ניהול מקומות', ...PRIVATE },
  AdminGoogleSync: { title: 'סנכרון גוגל', ...PRIVATE },
  AdminImportPlaces: { title: 'ייבוא מקומות', ...PRIVATE },
  AgentPlanner:    { title: 'מתכנן הסוכנים', ...PRIVATE },
  Notifications:   { title: 'התראות', ...PRIVATE },
  Favorites:       { title: 'מועדפים', ...PRIVATE },
  ProfileEdit:     { title: 'עריכת פרופיל', ...PRIVATE },
  NotFound:        { title: 'הדף לא נמצא', ...PRIVATE },
};

/** Query params that identify the content (e.g. /POIDetail?id=12); all others are dropped from canonical. */
const CANONICAL_PARAMS = ['id'];

export function canonicalUrl(pathname: string, search: string): string {
  const params = new URLSearchParams(search);
  const kept = new URLSearchParams();
  for (const p of CANONICAL_PARAMS) { const v = params.get(p); if (v) kept.set(p, v); }
  const qs = kept.toString();
  return `${SITE_URL}${pathname}${qs ? `?${qs}` : ''}`;
}

function setMeta(attr: 'name' | 'property', key: string, content: string) {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!el) { el = document.createElement('meta'); el.setAttribute(attr, key); document.head.appendChild(el); }
  el.content = content;
}

function setCanonical(href: string) {
  let el = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!el) { el = document.createElement('link'); el.rel = 'canonical'; document.head.appendChild(el); }
  el.href = href;
}

function absolute(url: string): string {
  return /^https?:\/\//.test(url) ? url : `${SITE_URL}${url.startsWith('/') ? '' : '/'}${url}`;
}

export function applySeo(info: SeoInfo, location: { pathname: string; search: string } = globalThis.location) {
  const title = info.title === PAGE_SEO.Home.title ? `${SITE_NAME} | ${info.title}` : `${info.title} | ${SITE_NAME}`;
  const description = (info.description ?? DEFAULT_DESCRIPTION).replace(/\s+/g, ' ').trim().slice(0, 160);
  const url = canonicalUrl(location.pathname, location.search);
  const image = info.image ? absolute(info.image) : DEFAULT_IMAGE;

  document.title = title;
  setMeta('name', 'description', description);
  setMeta('name', 'robots', info.noindex ? 'noindex, nofollow' : 'index, follow');
  setCanonical(url);
  setMeta('property', 'og:title', title);
  setMeta('property', 'og:description', description);
  setMeta('property', 'og:url', url);
  setMeta('property', 'og:image', image);
  setMeta('name', 'twitter:card', 'summary_large_image');
  setMeta('name', 'twitter:title', title);
  setMeta('name', 'twitter:description', description);
  setMeta('name', 'twitter:image', image);
}

/** Detail pages: replace the page defaults once the content is loaded (null = keep defaults). */
export function useSeo(info: SeoInfo | null) {
  const key = info ? JSON.stringify(info) : null;
  // Re-run on URL changes too: Layout re-applies the page defaults whenever the URL changes.
  const { pathname, search } = useLocation();
  useEffect(() => {
    if (key) applySeo(JSON.parse(key) as SeoInfo, { pathname, search });
  }, [key, pathname, search]);
}
