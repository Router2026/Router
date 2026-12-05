/**
 * OnboardingTour — short walkthrough (6 steps; guests and members each see one closing step)
 *
 * Centering strategy: a full-screen fixed wrapper div uses
 * flexbox to centre the card — no translate hacks, no dialog
 * element (which has browser-native margin:auto that fights
 * fixed positioning on mobile Safari / Android WebView).
 *
 * Illustrations are compact and scroll-safe: maxHeight on the
 * card + overflowY:auto handles very small phones.
 */
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import {
  Backpack, Compass, Flag, LockOpen, Map as MapIcon, MapPin, Megaphone, Route, Search, Sparkles,
  Users, type LucideIcon,
} from 'lucide-react';
import IconText from './IconText';

// Bumped when the tour's content changes, so everyone sees the new one once.
const TOUR_KEY = 'router_onboarding_done_v4';

const GREEN = '#0d9e6e';
const GREEN_LIGHT = '#e8f9f3';
const GREEN_GRAD = 'linear-gradient(135deg, #0d9e6e, #0bba7e)';

// ── Shared illustration wrapper ───────────────────────────────────────────────
function IllustrationCard({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <div style={{
      background: `linear-gradient(135deg, #f0fdf8, ${GREEN_LIGHT})`,
      borderRadius: 14, padding: '12px 14px', marginBottom: 14, direction: 'rtl',
    }}>
      {children}
    </div>
  );
}

// ── Illustrations ─────────────────────────────────────────────────────────────
function WhatInsideIllustration() {
  const items = [
    { icon: MapPin, label: 'מאות אתרי טבע, מים ונוף בכל הארץ' },
    { icon: Sparkles, label: 'תכנון מסלול עם AI או בעצמכם' },
    { icon: Users, label: 'תכנון טיול משותף עם חברים' },
    { icon: Megaphone, label: 'קהילה ודיווחים מהשטח' },
  ];
  return (
    <IllustrationCard>
      {items.map((item, i) => (
        <div key={item.label} style={{
          display: 'flex', alignItems: 'center', gap: 8,
          padding: '5px 0',
          borderBottom: i < items.length - 1 ? `1px solid ${GREEN_LIGHT}` : 'none',
        }}>
          <IconText icon={item.icon} size={16} color={GREEN} />
          <span style={{ fontSize: 12, fontWeight: 600, color: '#1a2e2a' }}>{item.label}</span>
        </div>
      ))}
    </IllustrationCard>
  );
}

/** The four ways to plan — same icons and colors as the cards on Home. */
function PlanWaysIllustration() {
  const ways = [
    { icon: Route, bg: GREEN, title: 'תכנון מסלול', text: 'AI בונה לכם יום שלם' },
    { icon: MapPin, bg: '#4f46e5', title: 'גילוי אתרים', text: 'מחפשים ואוספים לסל' },
    { icon: MapIcon, bg: '#0ea5e9', title: 'מסלול עצמאי', text: 'בוחרים אתרים במפה' },
    { icon: Users, bg: '#7c3aed', title: 'תכנון קבוצתי', text: 'מצביעים ומחליטים יחד' },
  ];
  return (
    <IllustrationCard>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
        {ways.map(w => (
          <div key={w.title} style={{ background: '#fff', borderRadius: 10, padding: '8px 9px', display: 'flex', alignItems: 'center', gap: 7 }}>
            <div style={{ width: 26, height: 26, borderRadius: 8, background: w.bg, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <IconText icon={w.icon} size={14} color="#fff" />
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 11, fontWeight: 800, color: '#1a2e2a' }}>{w.title}</div>
              <div style={{ fontSize: 9.5, color: '#64748b' }}>{w.text}</div>
            </div>
          </div>
        ))}
      </div>
    </IllustrationCard>
  );
}

function DiscoverIllustration() {
  return (
    <IllustrationCard>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <div style={{ background: '#6366f1', borderRadius: 8, width: 30, height: 30, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
        </div>
        <span style={{ fontSize: 12, fontWeight: 700, color: '#1a2e2a' }}>חיפוש וסינון</span>
      </div>
      <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginBottom: 8 }}>
        {['גולן', 'נחל', 'קל', 'יש מים', 'נגיש'].map(tag => (
          <span key={tag} style={{ padding: '3px 8px', borderRadius: 8, background: GREEN, color: '#fff', fontSize: 10, fontWeight: 700 }}>{tag}</span>
        ))}
      </div>
      <div style={{ fontSize: 11, color: '#475569', lineHeight: 1.5 }}>
        מסננים לפי אזור, קטגוריה, רמת קושי ומאפיינים, או מחפשים ישר על המפה.
      </div>
    </IllustrationCard>
  );
}

function RouteStepsIllustration() {
  const steps = [
    { icon: MapPin, label: 'מוסיפים מקומות לסל מכל כרטיס אתר', done: true },
    { icon: Backpack, label: 'פותחים את הסל הירוק', done: true },
    { icon: Sparkles, label: 'בנייה חכמה או לפי מרחק', done: false },
    { icon: MapIcon, label: 'מסלול עם לוח זמנים וניווט', done: false },
  ];
  return (
    <IllustrationCard>
      {steps.map((s, i) => (
        <div key={s.label} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '5px 0', position: 'relative' }}>
          {i < steps.length - 1 && (
            <div style={{ position: 'absolute', right: 11, top: 26, width: 2, height: 16, background: s.done ? GREEN : '#e2e8f0', borderRadius: 2 }} />
          )}
          <div style={{ width: 24, height: 24, borderRadius: '50%', background: s.done ? GREEN : '#f1f5f9', border: `2px solid ${s.done ? GREEN : '#e2e8f0'}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, flexShrink: 0 }}>
            {s.done ? '✓' : <IconText icon={s.icon} size={12} color="#94a3b8" />}
          </div>
          <span style={{ fontSize: 11, fontWeight: s.done ? 700 : 600, color: s.done ? GREEN : '#475569' }}>{s.label}</span>
        </div>
      ))}
    </IllustrationCard>
  );
}

// ── Step definitions ──────────────────────────────────────────────────────────
interface Step {
  id: string;
  target: string;
  title: string;
  body: string;
  icon: LucideIcon;
  illustration?: React.ReactNode;
  guestOnly?: boolean;
  registeredOnly?: boolean;
}

const ALL_STEPS: Step[] = [
  {
    id: 'welcome', target: 'center', icon: Compass,
    title: 'ברוכים הבאים ל-Router!',
    body: 'Router עוזרת לגלות אתרים בטבע ישראל ולתכנן מהם יום טיול. הסיור לוקח פחות מדקה.',
    illustration: <WhatInsideIllustration />,
  },
  {
    id: 'plan-ways', target: '[data-tour="home-plan"]', icon: Route,
    title: 'ארבע דרכים לתכנן',
    body: 'בדף הבית: תכנון עם AI שבונה יום שלם לפי מה שתכתבו, גילוי אתרים, בניית מסלול עצמאי על המפה, ותכנון קבוצתי שבו כולם מציעים מקומות ומצביעים.',
    illustration: <PlanWaysIllustration />,
  },
  {
    id: 'discover', target: '[data-tour="nav-explore"]', icon: Search,
    title: 'גילוי אתרים ומפה',
    body: 'ב"גילוי אתרים" מחפשים ומסננים, וב"מפה" רואים את כל האתרים סביבכם. בכל כרטיס אתר יש תמונות, דירוגים ומידע מעשי. מכירים מקום שחסר? אפשר להוסיף אותו מדף הגילוי.',
    illustration: <DiscoverIllustration />,
  },
  {
    id: 'bucket', target: '[data-tour="trip-bucket-fab"]', icon: Backpack,
    title: 'סל המסלול',
    body: 'מצאתם מקום שמעניין אתכם? לחצו "הוספה למסלול". המקומות נאספים בסל הירוק (בדף הגילוי, במפה ובכרטיס האתר), ומשם בונים מהם מסלול בלחיצה.',
    illustration: <RouteStepsIllustration />,
  },
  {
    id: 'community', target: '[data-tour="nav-community"]', icon: Users,
    title: 'קהילה ודיווחים',
    body: 'ב"קהילה" יש מסלולים שמטיילים אחרים פרסמו. ב"דיווחים" רואים ומדווחים מה קורה בשטח: שבילים סגורים, מפלס מים ומפגעים.',
  },
  {
    id: 'guest-upsell', target: 'center', icon: LockOpen,
    title: 'רוצים גישה מלאה?',
    body: 'כאורחים אפשר לגלוש, לחפש ולצפות במסלולים. הרשמה חינמית פותחת שמירת מסלולים, תכנון קבוצתי, הוספת אתרים, דיווחים וביקורות.',
    guestOnly: true,
  },
  {
    id: 'ready', target: 'center', icon: Flag,
    title: 'מוכנים לצאת לדרך!',
    body: 'אפשר להתחיל מתכנון מסלול עם AI, או לאסוף מקומות לסל ולבנות מהם מסלול בעצמכם.',
    registeredOnly: true,
  },
];

// ── Main component ────────────────────────────────────────────────────────────
export default function OnboardingTour({ onComplete }: Readonly<{ onComplete?: () => void }>) {
  const { isGuest } = useAuth();
  const [step, setStep] = useState(0);
  const [visible, setVisible] = useState(true);
  const [spotlightRect, setSpotlightRect] = useState<DOMRect | null>(null);
  const cardRef = useRef<HTMLDialogElement>(null);

  const steps = ALL_STEPS.filter(s => {
    if (s.guestOnly && !isGuest) return false;
    if (s.registeredOnly && isGuest) return false;
    return true;
  });

  const current = steps[step];
  const isLast = step === steps.length - 1;

  const calcSpotlight = useCallback(() => {
    if (!current || current.target === 'center') { setSpotlightRect(null); return; }
    const el = document.querySelector(current.target);
    if (!el) { setSpotlightRect(null); return; }
    setSpotlightRect(el.getBoundingClientRect());
  }, [current]);

  useEffect(() => {
    calcSpotlight();
    const t = setTimeout(calcSpotlight, 120);
    globalThis.addEventListener('resize', calcSpotlight);
    return () => { clearTimeout(t); globalThis.removeEventListener('resize', calcSpotlight); };
  }, [calcSpotlight]);

  useEffect(() => {
    if (visible) cardRef.current?.focus();
  }, [step, visible]);

  const next = () => (isLast ? finish() : setStep(s => s + 1));
  const prev = () => setStep(s => Math.max(0, s - 1));
  const finish = () => {
    localStorage.setItem(TOUR_KEY, 'true');
    setVisible(false);
    onComplete?.();
  };

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (!visible) return;
      if (e.key === 'ArrowRight' || e.key === 'Enter') { e.preventDefault(); next(); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); prev(); }
      if (e.key === 'Escape') finish();
    };
    globalThis.addEventListener('keydown', handler);
    return () => globalThis.removeEventListener('keydown', handler);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, visible, steps.length]);

  if (!visible || !current) return null;

  return (
    <>
      {/*
        ── Centering architecture ────────────────────────────────────────────
        We use a full-viewport flex wrapper instead of translate(-50%,-50%)
        on a <dialog>. The <dialog> element carries browser-native
        `margin: auto` and positioning context that fights `position:fixed`
        on mobile Safari and older Android WebView — producing off-center
        or partially-offscreen cards. A plain div wrapper with
        `display:flex; align-items:center; justify-content:center`
        is the most robust cross-browser centering primitive and needs
        no JavaScript measurement at all.
      */}

      {/* Full-screen dim overlay — click to dismiss */}
      <div
        aria-hidden="true"
        onClick={finish}
        style={{
          position: 'fixed', inset: 0, zIndex: 10000,
          background: 'rgba(0,0,0,0.65)',
          backdropFilter: 'blur(1px)',
        }}
      />

      {/* Spotlight ring around the target nav element */}
      {spotlightRect && (
        <div
          aria-hidden="true"
          style={{
            position: 'fixed',
            top: spotlightRect.top - 6,
            left: spotlightRect.left - 6,
            width: spotlightRect.width + 12,
            height: spotlightRect.height + 12,
            borderRadius: 16,
            zIndex: 10001,
            boxShadow: '0 0 0 9999px rgba(0,0,0,0.65)',
            border: '2.5px solid rgba(13,158,110,0.8)',
            pointerEvents: 'none',
            transition: 'all 0.25s ease',
          }}
        />
      )}

      {/*
        Flex wrapper — this is what actually centres the card.
        pointer-events:none so the overlay click-to-dismiss still
        works; the card re-enables pointer events for itself.
      */}
      <div
        style={{
          position: 'fixed', inset: 0, zIndex: 10002,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '16px',           // breathing room on all sides
          pointerEvents: 'none',     // let overlay clicks fall through
          boxSizing: 'border-box',
        }}
      >
        {/* Card */}
        <dialog
          ref={cardRef}
          open
          aria-label={`סיור הדרכה — שלב ${step + 1} מתוך ${steps.length}: ${current.title}`}
          tabIndex={-1}
          style={{
            pointerEvents: 'auto',   // re-enable for the card itself
            margin: 0, padding: '20px 18px 16px', border: 'none',
            width: '100%',
            maxWidth: 380,
            // Never taller than the visible viewport with 32px breathing room
            maxHeight: 'calc(100dvh - 32px)',
            overflowY: 'auto',
            background: '#fff',
            borderRadius: 16,
            boxShadow: '0 24px 64px rgba(0,0,0,0.28)',
            direction: 'rtl',
            outline: 'none',
            fontFamily: 'Heebo, sans-serif',
            // Smooth entrance
            animation: 'tourCardIn 0.22s ease',
          }}
        >
          <style>{`
            @keyframes tourCardIn {
              from { opacity: 0; transform: scale(0.96) translateY(8px); }
              to   { opacity: 1; transform: scale(1)    translateY(0);    }
            }
          `}</style>

          {/* ── Header ── */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
            <div style={{
              width: 42, height: 42, borderRadius: 13,
              background: GREEN_GRAD,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: 21, flexShrink: 0,
            }}>
              <IconText icon={current.icon} size={21} color="#fff" />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 15, fontWeight: 800, color: '#1a2e2a', lineHeight: 1.2 }}>{current.title}</div>
              <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 2 }}>שלב {step + 1} מתוך {steps.length}</div>
            </div>
            <button
              onClick={finish}
              aria-label="סגור סיור"
              style={{
                background: '#f1f5f9', border: 'none', borderRadius: '50%',
                width: 28, height: 28, cursor: 'pointer',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                color: '#64748b', fontSize: 13, flexShrink: 0,
                // Minimum 44×44 tap target via padding
                padding: 8, margin: -8,
              }}
            >
              ✕
            </button>
          </div>

          {/* ── Illustration ── */}
          {current.illustration}

          {/* ── Body ── */}
          <p style={{ fontSize: 13, color: '#475569', lineHeight: 1.7, margin: '0 0 16px', textAlign: 'right' }}>
            {current.body}
          </p>

          {/* ── Progress bar ── */}
          <div style={{ height: 4, background: GREEN_LIGHT, borderRadius: 4, marginBottom: 14, overflow: 'hidden' }}>
            <div style={{
              height: '100%',
              width: `${((step + 1) / steps.length) * 100}%`,
              background: GREEN_GRAD, borderRadius: 4,
              transition: 'width 0.35s ease',
            }} />
          </div>

          {/* ── Navigation ── */}
          <div style={{ display: 'flex', gap: 8 }}>
            {step > 0 && (
              <button
                onClick={prev}
                aria-label="שלב קודם"
                style={{
                  padding: '11px 15px',
                  border: '1.5px solid #e2e8f0', borderRadius: 12,
                  background: '#fff', color: '#64748b',
                  fontSize: 13, fontWeight: 700, cursor: 'pointer',
                  fontFamily: 'Heebo, sans-serif',
                  // 44px min tap height
                  minHeight: 44,
                }}
              >
                ← קודם
              </button>
            )}
            <button
              onClick={next}
              autoFocus
              aria-label={isLast ? 'סיים סיור ותתחיל' : 'שלב הבא'}
              style={{
                flex: 1, padding: '11px',
                border: 'none', borderRadius: 12,
                background: GREEN_GRAD, color: '#fff',
                fontSize: 14, fontWeight: 800, cursor: 'pointer',
                fontFamily: 'Heebo, sans-serif',
                boxShadow: '0 4px 12px rgba(13,158,110,0.3)',
                minHeight: 44,
              }}
            >
              {isLast ? 'בוא נתחיל!' : 'הבא →'}
            </button>
          </div>

          {/* ── Guest upsell CTA ── */}
          {isGuest && current.id === 'guest-upsell' && (
            <a
              href="/Register"
              style={{
                marginTop: 10, padding: '11px',
                borderRadius: 12, background: '#fff',
                border: `2px solid ${GREEN}`, color: GREEN,
                fontSize: 13, fontWeight: 800,
                fontFamily: 'Heebo, sans-serif',
                textAlign: 'center', textDecoration: 'none',
                minHeight: 44, display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}
            >
              הרשמה חינמית עכשיו
            </a>
          )}
        </dialog>
      </div>
    </>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useShouldShowTour() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!localStorage.getItem(TOUR_KEY)) setShow(true);
  }, []);
  return {
    show,
    markDone: () => { localStorage.setItem(TOUR_KEY, 'true'); setShow(false); },
    resetTour: () => { localStorage.removeItem(TOUR_KEY); setShow(true); },
  };
}