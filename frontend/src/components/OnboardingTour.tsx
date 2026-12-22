/**
 * OnboardingTour — a full walkthrough of the app, in chapters: getting started, planning,
 * finding places, the trip day, and the community. Each step has a short lead, a few concrete
 * bullets and a small mock-up of the screen it talks about.
 *
 * Placement: when a step points at something on the page (data-tour="…"), that element is lit up
 * and the card sits on the side of the screen with more room; otherwise the card is centered.
 * The card is a plain div (role="dialog"), not <dialog>: the browser's own dialog styles
 * (position:absolute + margin:auto) pushed it to the right edge in RTL.
 *
 * Shown once per TOUR_KEY; Profile can open it again (openOnboardingTour).
 */
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import { AGENTS } from '../utils/agents';
import {
  AlertTriangle, Award, Backpack, CalendarDays, Camera, Car, Check, ChevronLeft, ChevronRight, CloudSun,
  Compass, Droplets, Flag, Heart, LocateFixed, LockOpen, Map as MapIcon, MapPin, Megaphone, MessageCircle,
  Navigation, Plus, Route, Search, Sparkles, Star, Sunset, ThumbsUp, Users, WifiOff, X,
  type LucideIcon,
} from 'lucide-react';
import { rememberTourDone, tourDoneHere, TOUR_KEY } from '../utils/uiState';

// TOUR_KEY (utils/uiState.ts) is bumped when the tour's content changes, so everyone sees the new one once.
const OPEN_EVENT = 'router:open-tour';

const GREEN = '#0d9e6e';
const GREEN_SOFT = '#f0fdf8';
const INK = '#1a2e2a';
const MUTED = '#64748b';
const FAINT = '#94a3b8';
const LINE = '#e2e8f0';
const GRAD = 'linear-gradient(135deg, #0d9e6e, #0bba7e)';

// ── Mock-up building blocks ───────────────────────────────────────────────────

function Frame({ children, tint = GREEN_SOFT }: Readonly<{ children: React.ReactNode; tint?: string }>) {
  return (
    <div aria-hidden="true" style={{ background: tint, borderRadius: 14, padding: 12, marginBottom: 14 }}>
      {children}
    </div>
  );
}

function Tile({ Icon, bg, size = 28 }: Readonly<{ Icon: LucideIcon; bg: string; size?: number }>) {
  return (
    <span style={{ width: size, height: size, borderRadius: size * 0.3, background: bg, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
      <Icon size={Math.round(size * 0.52)} color="#fff" strokeWidth={2.2} />
    </span>
  );
}

function Pill({ children, active = false, color = GREEN }: Readonly<{ children: React.ReactNode; active?: boolean; color?: string }>) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, padding: '3px 8px', borderRadius: 999, fontSize: 10, fontWeight: 700, whiteSpace: 'nowrap',
      border: `1.5px solid ${active ? color : LINE}`, background: active ? `${color}14` : '#fff', color: active ? color : MUTED }}>
      {children}
    </span>
  );
}

function MiniCard({ children, style }: Readonly<{ children: React.ReactNode; style?: React.CSSProperties }>) {
  return <div style={{ background: '#fff', borderRadius: 10, padding: '8px 10px', boxShadow: '0 1px 4px rgba(0,0,0,0.06)', ...style }}>{children}</div>;
}

const t11: React.CSSProperties = { fontSize: 11, fontWeight: 700, color: INK };
const t10: React.CSSProperties = { fontSize: 10, color: MUTED };

// ── Mock-ups ──────────────────────────────────────────────────────────────────

function WelcomeArt() {
  const items = [
    { Icon: Search, bg: '#4f46e5', title: 'גילוי', text: 'אלפי אתרי טבע, מים ונוף' },
    { Icon: Sparkles, bg: GREEN, title: 'תכנון', text: 'AI, לבד או עם חברים' },
    { Icon: Navigation, bg: '#0ea5e9', title: 'ביום הטיול', text: 'ניווט, לוח זמנים, אופליין' },
    { Icon: Users, bg: '#7c3aed', title: 'קהילה', text: 'מסלולים ודיווחים מהשטח' },
  ];
  return (
    <Frame>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
        {items.map(i => (
          <MiniCard key={i.title} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Tile Icon={i.Icon} bg={i.bg} />
            <div style={{ minWidth: 0 }}>
              <div style={t11}>{i.title}</div>
              <div style={t10}>{i.text}</div>
            </div>
          </MiniCard>
        ))}
      </div>
    </Frame>
  );
}

function PlanWaysArt() {
  const ways = [
    { Icon: Route, bg: GREEN, title: 'תכנון מסלול', text: 'AI בונה יום שלם' },
    { Icon: MapPin, bg: '#4f46e5', title: 'גילוי אתרים', text: 'מחפשים ואוספים לסל' },
    { Icon: MapIcon, bg: '#0ea5e9', title: 'מסלול עצמאי', text: 'בוחרים אתרים בעצמכם' },
    { Icon: Users, bg: '#7c3aed', title: 'תכנון קבוצתי', text: 'מצביעים ומחליטים יחד' },
  ];
  return (
    <Frame>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
        {ways.map(w => (
          <MiniCard key={w.title}>
            <Tile Icon={w.Icon} bg={w.bg} size={24} />
            <div style={{ ...t11, marginTop: 6 }}>{w.title}</div>
            <div style={t10}>{w.text}</div>
          </MiniCard>
        ))}
      </div>
    </Frame>
  );
}

function AiArt() {
  const agents = (['intent', 'search', 'conditions', 'planner', 'review', 'summary'] as const).map(k => AGENTS[k]);
  const plan = [['09:00', 'עין קשתות', 'מים בבוקר, לפני החום'], ['11:15', 'נחל עמוד', 'מסלול מוצל בצהריים'], ['16:40', 'מצפה הר כנען', 'תצפית לשקיעה']];
  return (
    <Frame>
      <MiniCard style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }}>
        <MessageCircle size={15} color={GREEN} style={{ flexShrink: 0 }} />
        <span style={{ fontSize: 11, color: INK }}>"טיול קל עם ילדים בגליל, עם מים, מחר מ-9"</span>
      </MiniCard>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginBottom: 8 }}>
        {agents.map(a => <Pill key={a.name} active><span>{a.icon}</span>{a.name}</Pill>)}
      </div>
      <MiniCard>
        {plan.map(([time, name, why], i) => (
          <div key={name} style={{ display: 'flex', gap: 8, alignItems: 'baseline', padding: '3px 0', borderTop: i ? `1px solid ${LINE}` : 'none' }}>
            <bdi dir="ltr" style={{ fontSize: 10, fontWeight: 800, color: GREEN, minWidth: 30 }}>{time}</bdi>
            <span style={t11}>{name}</span>
            <span style={{ ...t10, marginRight: 'auto' }}>{why}</span>
          </div>
        ))}
      </MiniCard>
    </Frame>
  );
}

function ExploreArt() {
  return (
    <Frame>
      <MiniCard style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
        <Search size={13} color={FAINT} />
        <span style={{ ...t10, flex: 1 }}>חיפוש: מעיין, נחל, שם של מקום...</span>
      </MiniCard>
      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginBottom: 8 }}>
        <Pill active>גליל עליון</Pill><Pill active>מים</Pill><Pill>צל</Pill><Pill>נגיש</Pill><Pill>קל</Pill>
      </div>
      <MiniCard style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <span style={{ width: 44, height: 44, borderRadius: 8, background: 'linear-gradient(135deg,#7dd3c0,#0d9e6e)', flexShrink: 0 }} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={t11}>עין קשתות</div>
          <div style={{ ...t10, display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2, color: '#d97706', fontWeight: 700 }}><Star size={10} fill="#fbbf24" color="#fbbf24" />4.8</span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2, color: '#0284c7' }}><Droplets size={10} />מים</span>
            <Heart size={10} color="#ef4444" fill="#ef4444" />
          </div>
        </div>
        <Pill active><Plus size={10} />למסלול</Pill>
      </MiniCard>
    </Frame>
  );
}

function MapArt() {
  const dots = [[18, 30], [30, 52], [44, 24], [60, 62], [72, 38], [52, 78], [84, 70], [24, 76]];
  return (
    <Frame tint="#eef6f2">
      <div style={{ position: 'relative', height: 120, borderRadius: 10, overflow: 'hidden', background: 'linear-gradient(160deg,#e8f1e4 0%,#f4efe3 60%,#dbeaf6 100%)' }}>
        {dots.map(([x, y]) => (
          <span key={`${x}-${y}`} style={{ position: 'absolute', left: `${x}%`, top: `${y}%`, width: 11, height: 11, borderRadius: '50%', background: '#fff', border: `3px solid ${GREEN}`, boxSizing: 'border-box' }} />
        ))}
        <span style={{ position: 'absolute', left: '38%', top: '42%', width: 26, height: 26, borderRadius: '50%', background: GREEN, color: '#fff', fontSize: 10, fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 0 0 5px rgba(13,158,110,.25)' }}>12</span>
        <MiniCard style={{ position: 'absolute', bottom: 6, right: 6, left: 6, display: 'flex', alignItems: 'center', gap: 6, padding: '6px 8px' }}>
          <MapPin size={13} color={GREEN} />
          <span style={{ ...t11, flex: 1 }}>מפל התנור</span>
          <Pill active><Plus size={10} />למסלול</Pill>
        </MiniCard>
      </div>
    </Frame>
  );
}

function BucketArt() {
  return (
    <Frame>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <span style={{ position: 'relative' }}>
          <Tile Icon={Backpack} bg={GREEN} size={32} />
          <span style={{ position: 'absolute', top: -5, left: -5, background: '#ef4444', color: '#fff', borderRadius: 9, minWidth: 16, height: 16, fontSize: 9, fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', border: '2px solid #fff' }}>3</span>
        </span>
        <div>
          <div style={t11}>סל המסלול</div>
          <div style={t10}>עין קשתות · נחל עמוד · מצפה הר כנען</div>
        </div>
      </div>
      <MiniCard style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>
        <LocateFixed size={12} color="#2563eb" /><span style={t10}>יוצאים מ: המיקום שלי או כל כתובת</span>
      </MiniCard>
      <div style={{ display: 'flex', gap: 6 }}>
        <MiniCard style={{ flex: 3, background: GRAD, color: '#fff', textAlign: 'center' }}>
          <div style={{ fontSize: 11, fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: 4 }}><Sparkles size={11} />בנייה חכמה</div>
          <div style={{ fontSize: 9, opacity: 0.9 }}>לפי שעות היום ומזג האוויר</div>
        </MiniCard>
        <MiniCard style={{ flex: 2, textAlign: 'center', border: `1.5px solid ${GREEN}` }}>
          <div style={{ fontSize: 11, fontWeight: 800, color: GREEN }}>לפי מרחק</div>
          <div style={{ fontSize: 9, color: MUTED }}>הדרך הקצרה ביותר</div>
        </MiniCard>
      </div>
    </Frame>
  );
}

function SelfBuildArt() {
  const steps = [
    { n: 1, title: 'אזור', text: 'מסודרים לפי מרחק מנקודת היציאה' },
    { n: 2, title: 'מקומות', text: 'כרטיסים עם תמונות, או על המפה' },
    { n: 3, title: 'מסלול', text: 'לוח זמנים, שמירה, ניווט ופרסום' },
  ];
  return (
    <Frame>
      {steps.map((s, i) => (
        <div key={s.n} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', position: 'relative', paddingBottom: i < steps.length - 1 ? 10 : 0 }}>
          {i < steps.length - 1 && <span style={{ position: 'absolute', right: 10, top: 22, bottom: 0, width: 2, background: '#bbf7d0' }} />}
          <span style={{ width: 22, height: 22, borderRadius: '50%', background: GREEN, color: '#fff', fontSize: 11, fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{s.n}</span>
          <div>
            <div style={t11}>{s.title}</div>
            <div style={t10}>{s.text}</div>
          </div>
        </div>
      ))}
    </Frame>
  );
}

function GroupArt() {
  const places = [['עין קשתות', 5], ['נחל עמוד', 3], ['מפל התנור', 2]] as const;
  return (
    <Frame tint="#f5f3ff">
      <div style={{ display: 'flex', gap: 4, marginBottom: 8, flexWrap: 'wrap' }}>
        <Pill active color="#7c3aed"><MapPin size={10} />מקומות</Pill>
        <Pill><CalendarDays size={10} />מתי</Pill>
        <Pill><Users size={10} />מי מגיע</Pill>
        <Pill><Backpack size={10} />מי מביא מה</Pill>
      </div>
      <MiniCard>
        {places.map(([name, votes], i) => (
          <div key={name} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '3px 0', borderTop: i ? `1px solid ${LINE}` : 'none' }}>
            <span style={{ ...t11, flex: 1 }}>{name}</span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 10, fontWeight: 800, color: '#7c3aed' }}><ThumbsUp size={11} />{votes}</span>
          </div>
        ))}
      </MiniCard>
      <div style={{ ...t10, marginTop: 6, display: 'flex', alignItems: 'center', gap: 4 }}>
        <MessageCircle size={11} color="#16a34a" /> הזמנה בקישור לוואטסאפ: מצטרפים רק עם שם
      </div>
    </Frame>
  );
}

function TripDayArt() {
  return (
    <Frame tint="#eff6ff">
      <MiniCard style={{ marginBottom: 6 }}>
        <div style={{ ...t10, fontWeight: 700 }}>העצירה הבאה</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 2 }}>
          <span style={{ ...t11, fontSize: 13, flex: 1 }}>נחל עמוד</span>
          <span style={{ ...t10, display: 'inline-flex', alignItems: 'center', gap: 3 }}><Car size={11} />18 דק'</span>
          <Pill active color="#2563eb"><Navigation size={10} />נווט</Pill>
        </div>
      </MiniCard>
      <div style={{ display: 'flex', gap: 6 }}>
        <MiniCard style={{ flex: 1, ...t10, display: 'flex', alignItems: 'center', gap: 4 }}><CalendarDays size={11} color={GREEN} />בזמן לפי התוכנית</MiniCard>
        <MiniCard style={{ flex: 1, ...t10, display: 'flex', alignItems: 'center', gap: 4, color: '#c2410c' }}><Sunset size={11} />שקיעה ב-17:42</MiniCard>
      </div>
      <div style={{ ...t10, marginTop: 6, display: 'flex', alignItems: 'center', gap: 4 }}><WifiOff size={11} /> עובד גם בלי קליטה</div>
    </Frame>
  );
}

function RecapArt() {
  return (
    <Frame tint="#fffbeb">
      <MiniCard style={{ marginBottom: 6 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ ...t11, flex: 1 }}>עין קשתות</span>
          {[1, 2, 3, 4, 5].map(i => <Star key={i} size={12} fill={i <= 4 ? '#fbbf24' : 'none'} color="#fbbf24" />)}
        </div>
        <div style={{ display: 'flex', gap: 4, marginTop: 6 }}>
          <Pill><Camera size={10} />תמונה</Pill>
          <Pill active color="#0284c7"><Droplets size={10} />היו מים</Pill>
        </div>
      </MiniCard>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {[['ביקורת', 20], ['דיווח', 15], ['תמונה', 10], ['סיום טיול', 30]].map(([l, xp]) => (
          <Pill key={l} active color="#d97706"><Award size={10} />{l} +{xp}</Pill>
        ))}
      </div>
    </Frame>
  );
}

function CommunityArt() {
  return (
    <Frame tint="#f5f3ff">
      <MiniCard style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <svg width="54" height="40" viewBox="0 0 54 40" style={{ background: '#f1f5f9', borderRadius: 8, flexShrink: 0 }}>
          <polyline points="6,32 18,20 28,26 40,10 48,16" fill="none" stroke={GREEN} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          {[[6, 32], [18, 20], [28, 26], [40, 10], [48, 16]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="3" fill="#fff" stroke={GREEN} strokeWidth="2" />)}
        </svg>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={t11}>יום מים בגליל העליון</div>
          <div style={t10}>5 עצירות · קל · משפחה</div>
        </div>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2, fontSize: 10, fontWeight: 800, color: '#d97706' }}><Star size={10} fill="#fbbf24" color="#fbbf24" />4.9</span>
      </MiniCard>
      <div style={{ display: 'flex', gap: 4, marginTop: 8, flexWrap: 'wrap' }}>
        <Pill active color="#7c3aed">חדשים</Pill><Pill>הכי מדורגים</Pill><Pill>אזור</Pill><Pill>קושי</Pill><Pill>סגנון</Pill>
      </div>
    </Frame>
  );
}

function ReportsArt() {
  const types = [
    { Icon: Route, label: 'מצב שביל', color: '#16a34a' },
    { Icon: Droplets, label: 'מצב מים', color: '#0284c7' },
    { Icon: AlertTriangle, label: 'סכנה', color: '#dc2626' },
    { Icon: CloudSun, label: 'מזג אוויר', color: '#d97706' },
  ];
  return (
    <Frame tint="#fff7ed">
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
        {types.map(t => (
          <MiniCard key={t.label} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <t.Icon size={13} color={t.color} /><span style={t11}>{t.label}</span>
          </MiniCard>
        ))}
      </div>
      <MiniCard style={{ marginTop: 6, ...t10 }}>
        <b style={{ color: INK }}>עין קשתות:</b> "המים זורמים, הבריכה מלאה" · לפני שעתיים
      </MiniCard>
    </Frame>
  );
}

function ProfileArt() {
  return (
    <Frame>
      <MiniCard style={{ marginBottom: 6 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <span style={t11}>רמה 4 · שועל שטח</span>
          <span style={{ fontSize: 10, fontWeight: 800, color: GREEN }}>850 XP</span>
        </div>
        <div style={{ height: 6, background: '#e8f9f3', borderRadius: 3, marginTop: 5, overflow: 'hidden' }}>
          <div style={{ width: '62%', height: '100%', background: GRAD }} />
        </div>
      </MiniCard>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
        {[[MapPin, 'המקומות שלי'], [Heart, 'מועדפים'], [Route, 'המסלולים שלי'], [Plus, 'הוספת מקום']].map(([Icon, label]) => {
          const I = Icon as LucideIcon;
          return <MiniCard key={label as string} style={{ display: 'flex', alignItems: 'center', gap: 6 }}><I size={12} color={GREEN} /><span style={t11}>{label as string}</span></MiniCard>;
        })}
      </div>
    </Frame>
  );
}

// ── Steps ─────────────────────────────────────────────────────────────────────

const CHAPTERS = ['התחלה', 'תכנון', 'גילוי', 'ביום הטיול', 'קהילה'] as const;
type Chapter = typeof CHAPTERS[number];

interface Step {
  id: string;
  chapter: Chapter;
  /** CSS selector of the element to light up; none = centered card. */
  target?: string;
  icon: LucideIcon;
  color: string;
  title: string;
  lead: string;
  bullets?: string[];
  art?: React.ReactNode;
  guestOnly?: boolean;
  registeredOnly?: boolean;
}

const ALL_STEPS: Step[] = [
  {
    id: 'welcome', chapter: 'התחלה', icon: Compass, color: GREEN,
    title: 'ברוכים הבאים ל-Router',
    lead: 'כל מה שצריך כדי לצאת לטבע בישראל: למצוא מקומות, לתכנן מהם יום, ולטייל בלי להסתבך.',
    bullets: [
      'הסיור לוקח כשתי דקות ועובר על כל האפליקציה.',
      'אפשר לדלג בכל רגע, ולפתוח אותו שוב מעמוד הפרופיל.',
    ],
    art: <WelcomeArt />,
  },
  {
    id: 'plan-ways', chapter: 'תכנון', target: '[data-tour="home-plan"]', icon: Route, color: GREEN,
    title: 'ארבע דרכים לתכנן טיול',
    lead: 'בראש דף הבית. בוחרים לפי כמה אתם רוצים להחליט בעצמכם:',
    bullets: [
      'תכנון מסלול: ה-AI בונה לכם יום שלם.',
      'גילוי אתרים: מחפשים מקומות ואוספים אותם לסל.',
      'מסלול עצמאי: בוחרים אזור ומקומות, ואנחנו מסדרים.',
      'תכנון קבוצתי: כל החבר\'ה מציעים, מצביעים ומחליטים.',
    ],
    art: <PlanWaysArt />,
  },
  {
    id: 'ai', chapter: 'תכנון', icon: Sparkles, color: GREEN,
    title: 'תכנון מסלול עם AI',
    lead: 'עונים על ארבע שאלות קצרות (אזור, מי מטייל, סגנון ופרטים), או פשוט כותבים במילים שלכם מה בא לכם.',
    bullets: [
      '🤖 צוות של שישה סוכנים מבין את הבקשה, מחפש מקומות, בודק תחזית, חום ושעת שקיעה, קובע סדר ושעות ובודק את התוכנית.',
      'מקבלים לוח זמנים מלא, הסבר למה המסלול בנוי ככה וטיפ לכל עצירה.',
      'אפשר לשמור, לנווט בכל המסלול בלחיצה אחת או לפרסם לקהילה.',
    ],
    art: <AiArt />,
  },
  {
    id: 'self-build', chapter: 'תכנון', icon: MapIcon, color: '#0ea5e9',
    title: 'מסלול עצמאי',
    lead: 'רוצים לבחור בעצמכם? שלושה שלבים:',
    bullets: [
      'בוחרים מאיפה יוצאים (המיקום שלכם או כל יישוב וכתובת), ואז אזור.',
      'עוברים על המקומות ברשימה או על המפה. לחיצה על מקום מראה תמונות ופרטים.',
      'בונים בבנייה חכמה (לפי שעות ומזג אוויר) או לפי מרחק, ושומרים.',
    ],
    art: <SelfBuildArt />,
  },
  {
    id: 'group', chapter: 'תכנון', icon: Users, color: '#7c3aed',
    title: 'תכנון קבוצתי',
    lead: 'מתכננים טיול עם משפחה או חברים, בלי מאה הודעות בקבוצה.',
    bullets: [
      'פותחים תוכנית ושולחים קישור בוואטסאפ. מצטרפים גם בלי חשבון, רק עם שם.',
      'כל אחד מציע מקומות ומצביע. רואים מה הכי אהוב.',
      'קובעים תאריך, רואים מי מגיע ומחלקים מי מביא מה.',
      'כשמחליטים, הסוכנים בונים מסלול מהמקומות שנבחרו, לפי מזג האוויר של היום.',
    ],
    art: <GroupArt />,
  },
  {
    id: 'explore', chapter: 'גילוי', target: '[data-tour="nav-explore"]', icon: Search, color: '#4f46e5',
    title: 'גילוי אתרים',
    lead: 'כל האתרים במקום אחד, עם חיפוש וסינון.',
    bullets: [
      'מסננים לפי אזור, קטגוריה, רמת קושי, מים, צל ונגישות.',
      'בעמוד של כל מקום יש תמונות, ביקורות, דיווחים עדכניים ומידע מעשי.',
      'לב שומר במועדפים, ו"הוספה למסלול" שם את המקום בסל.',
    ],
    art: <ExploreArt />,
  },
  {
    id: 'map', chapter: 'גילוי', target: '[data-tour="nav-map"]', icon: MapPin, color: '#4f46e5',
    title: 'המפה',
    lead: 'רואים מה יש סביבכם או בכל אזור בארץ.',
    bullets: [
      'לחיצה על אשכול מקרבת, לחיצה על נקודה פותחת את המקום.',
      'אפשר להוסיף מקומות לסל ישר מהמפה.',
    ],
    art: <MapArt />,
  },
  {
    id: 'bucket', chapter: 'גילוי', target: '[data-tour="trip-bucket-fab"]', icon: Backpack, color: GREEN,
    title: 'סל המסלול',
    lead: 'כמו עגלת קניות, רק לטיולים. כל מקום שהוספתם מחכה בכפתור הירוק (בגילוי, במפה ובעמוד המקום).',
    bullets: [
      'פותחים את הסל, משנים סדר או מוחקים.',
      'בוחרים נקודת יציאה: המיקום שלכם או כל כתובת.',
      'בנייה חכמה מסדרת לפי שעות היום ומזג האוויר; "לפי מרחק" נותן את הדרך הקצרה.',
    ],
    art: <BucketArt />,
  },
  {
    id: 'trip-day', chapter: 'ביום הטיול', icon: Navigation, color: '#2563eb',
    title: 'ביום הטיול',
    lead: 'המסלולים ששמרתם נמצאים ב"המסלולים שלי". משם:',
    bullets: [
      'ניווט בכל המסלול בגוגל מפות בלחיצה אחת.',
      'מצב טיול חי: העצירה הבאה, אם אתם בזמן לפי התוכנית, ואזהרה לפני השקיעה.',
      'המסלול נשמר במכשיר ועובד גם בלי קליטה.',
    ],
    art: <TripDayArt />,
  },
  {
    id: 'recap', chapter: 'ביום הטיול', icon: Award, color: '#d97706',
    title: 'אחרי הטיול',
    lead: 'נכנסים ל"איך היה?" ומדרגים כל עצירה. זה עוזר למטיילים הבאים, ומזכה אתכם בנקודות.',
    bullets: [
      'כוכבים ומשפט קצר הופכים לביקורת, ותמונה נוספת לגלריה של המקום.',
      'במקומות עם מים עונים "היו מים?", וזה שומר את המידע עדכני לכולם.',
      'כל פעולה מזכה ב-XP ומעלה אתכם ברמה.',
    ],
    art: <RecapArt />,
  },
  {
    id: 'community', chapter: 'קהילה', target: '[data-tour="nav-community"]', icon: Users, color: '#7c3aed',
    title: 'מסלולי הקהילה',
    lead: 'מסלולים שמטיילים אחרים טיילו ופרסמו.',
    bullets: [
      'מסננים לפי אזור, קושי, סגנון ולמי מתאים, וממיינים לפי חדשים או הכי מדורגים.',
      'בכל מסלול רואים את העצירות, דירוגים ולייקים, ומדרגים בעצמכם.',
      'בניתם מסלול טוב? "פרסם לכולם" משתף אותו עם הקהילה.',
    ],
    art: <CommunityArt />,
  },
  {
    id: 'reports', chapter: 'קהילה', target: '[data-tour="nav-reports"]', icon: Megaphone, color: '#ea580c',
    title: 'דיווחים מהשטח',
    lead: 'מה קורה עכשיו במקום, ממי שהיה שם.',
    bullets: [
      'מצב השביל והמים, סכנות, מזג אוויר, עומס, חניה והמלצות.',
      'הדיווחים מופיעים גם בעמוד המקום, כדי שתדעו לפני שיוצאים.',
      'ראיתם משהו? דווחו בכמה שניות.',
    ],
    art: <ReportsArt />,
  },
  {
    id: 'profile', chapter: 'קהילה', target: '[data-tour="nav-profile"]', icon: Award, color: GREEN,
    title: 'הפרופיל שלכם',
    lead: 'הכל שלכם במקום אחד.',
    bullets: [
      'הרמה וה-XP שלכם, והדיווחים האחרונים.',
      'מועדפים, המסלולים שלי והמקומות שהוספתם.',
      'מכירים מקום שחסר? הוסיפו אותו, ואחרי אישור הוא יופיע לכולם (+50 XP).',
      'גם הסיור הזה נמצא כאן, אם תרצו לעבור עליו שוב.',
    ],
    art: <ProfileArt />,
  },
  {
    id: 'guest-upsell', chapter: 'קהילה', icon: LockOpen, color: GREEN,
    title: 'רוצים את כל זה?',
    lead: 'כאורחים אפשר לגלוש, לחפש ולצפות במסלולים. הרשמה חינמית פותחת את השאר:',
    bullets: [
      'שמירת מסלולים, סל מסלול ובנייה חכמה.',
      'תכנון קבוצתי עם חברים.',
      'ביקורות, דיווחים, תמונות, הוספת מקומות ו-XP.',
    ],
    guestOnly: true,
  },
  {
    id: 'ready', chapter: 'קהילה', icon: Flag, color: GREEN,
    title: 'מוכנים לצאת לדרך',
    lead: 'הדרך הכי מהירה להתחיל: "תכנון מסלול" בדף הבית. כתבו מה בא לכם, והסוכנים יבנו לכם יום שלם.',
    bullets: ['אפשר לחזור לסיור בכל זמן מעמוד הפרופיל.'],
    registeredOnly: true,
  },
];

// ── Placement ─────────────────────────────────────────────────────────────────

const GAP = 14;
/** Below this the card is too cramped next to the target; center it instead. */
const MIN_SIDE = 300;

type Placement = { mode: 'center' } | { mode: 'above' | 'below'; offset: number; maxHeight: number };

function placementFor(rect: DOMRect | null): Placement {
  if (!rect) return { mode: 'center' };
  const vh = globalThis.innerHeight;
  const above = rect.top - GAP * 2;
  const below = vh - rect.bottom - GAP * 2;
  if (Math.max(above, below) < MIN_SIDE) return { mode: 'center' };
  return below >= above
    ? { mode: 'below', offset: rect.bottom + GAP, maxHeight: below }
    : { mode: 'above', offset: vh - rect.top + GAP, maxHeight: above };
}

// ── Component ─────────────────────────────────────────────────────────────────

export default function OnboardingTour({ onComplete }: Readonly<{ onComplete?: () => void }>) {
  const { isGuest } = useAuth();
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  const steps = useMemo(() => ALL_STEPS.filter(s => !(s.guestOnly && !isGuest) && !(s.registeredOnly && isGuest)), [isGuest]);
  const step = steps[index];
  const isFirst = index === 0;
  const isLast = index === steps.length - 1;

  const target = step?.target ?? null;

  // Light up the step's element: bring it on screen, then measure it (and again on resize /
  // scroll, and once more after layout settles).
  useEffect(() => {
    const measure = () => {
      const el = target ? document.querySelector(target) : null;
      const r = el?.getBoundingClientRect();
      // Missing or hidden (e.g. the bucket button on a page without it) → centered, no spotlight.
      setRect(r && r.width > 0 && r.height > 0 ? r : null);
    };
    const el = target ? document.querySelector(target) : null;
    if (el) {
      const r = el.getBoundingClientRect();
      if (r.top < 0 || r.bottom > globalThis.innerHeight) el.scrollIntoView({ block: 'center', behavior: 'instant' as ScrollBehavior });
    }
    const frame = requestAnimationFrame(measure);
    const late = setTimeout(measure, 150);
    globalThis.addEventListener('resize', measure);
    globalThis.addEventListener('scroll', measure, true);
    return () => {
      cancelAnimationFrame(frame); clearTimeout(late);
      globalThis.removeEventListener('resize', measure);
      globalThis.removeEventListener('scroll', measure, true);
    };
  }, [target]);

  useEffect(() => { cardRef.current?.focus(); }, [index]);

  const finish = useCallback(() => {
    if (onComplete) onComplete();
    else rememberTourDone();
  }, [onComplete]);
  const next = useCallback(() => { if (isLast) finish(); else setIndex(i => i + 1); }, [isLast, finish]);
  const prev = useCallback(() => setIndex(i => Math.max(0, i - 1)), []);

  useEffect(() => {
    // RTL: the left arrow moves forward.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') finish();
      else if (e.key === 'ArrowLeft' || e.key === 'Enter') { e.preventDefault(); next(); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); prev(); }
    };
    globalThis.addEventListener('keydown', onKey);
    return () => globalThis.removeEventListener('keydown', onKey);
  }, [next, prev, finish]);

  if (!step) return null;

  const place = placementFor(rect);
  const chapterIdx = CHAPTERS.indexOf(step.chapter);
  const chapters = CHAPTERS.filter(c => steps.some(s => s.chapter === c));

  const wrapper: React.CSSProperties = {
    position: 'fixed', inset: 0, zIndex: 10002, display: 'flex', alignItems: 'center', pointerEvents: 'none',
    padding: '16px', boxSizing: 'border-box', direction: 'rtl',
    justifyContent: place.mode === 'center' ? 'center' : place.mode === 'below' ? 'flex-start' : 'flex-end',
    flexDirection: 'column',
    ...(place.mode === 'below' ? { paddingTop: place.offset } : {}),
    ...(place.mode === 'above' ? { paddingBottom: place.offset } : {}),
  };

  return (
    <>
      {/* Dim layer (click = close). With a target, the spotlight's shadow does the dimming. */}
      <div aria-hidden="true" onClick={finish}
        style={{ position: 'fixed', inset: 0, zIndex: 10000, background: rect ? 'transparent' : 'rgba(15,23,42,0.6)', backdropFilter: rect ? undefined : 'blur(2px)' }} />

      {rect && (
        <div aria-hidden="true" style={{
          position: 'fixed', top: rect.top - 6, left: rect.left - 6, width: rect.width + 12, height: rect.height + 12,
          borderRadius: 16, zIndex: 10001, pointerEvents: 'none', transition: 'all 0.25s ease',
          boxShadow: '0 0 0 9999px rgba(15,23,42,0.6)', border: '2.5px solid rgba(13,158,110,0.9)',
        }} />
      )}

      <div style={wrapper}>
        <div ref={cardRef} role="dialog" aria-modal="true" tabIndex={-1}
          aria-label={`הדרכה, שלב ${index + 1} מתוך ${steps.length}: ${step.title}`}
          style={{
            pointerEvents: 'auto', width: '100%', maxWidth: 440, background: '#fff', borderRadius: 20,
            boxShadow: '0 24px 64px rgba(0,0,0,0.3)', outline: 'none', fontFamily: 'Heebo, sans-serif',
            display: 'flex', flexDirection: 'column', overflow: 'hidden',
            maxHeight: place.mode === 'center' ? 'calc(100dvh - 32px)' : place.maxHeight,
            animation: 'tourIn 0.22s ease',
          }}>
          <style>{`
            @keyframes tourIn { from { opacity: 0; transform: translateY(8px) scale(0.98) } to { opacity: 1; transform: none } }
            .tour-btn:focus-visible { outline: 3px solid #0d9e6e55; outline-offset: 2px; }
          `}</style>

          {/* Chapters */}
          <div style={{ display: 'flex', gap: 4, padding: '14px 18px 0' }}>
            {chapters.map(c => {
              const i = CHAPTERS.indexOf(c);
              return (
                <div key={c} style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ height: 4, borderRadius: 2, background: i <= chapterIdx ? GREEN : LINE, opacity: i < chapterIdx ? 0.45 : 1 }} />
                  <div style={{ fontSize: 10, fontWeight: i === chapterIdx ? 800 : 600, color: i === chapterIdx ? GREEN : FAINT, marginTop: 4, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c}</div>
                </div>
              );
            })}
          </div>

          {/* Header */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 18px 0' }}>
            <span style={{ width: 44, height: 44, borderRadius: 14, background: step.color, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, boxShadow: `0 6px 16px ${step.color}40` }}>
              <step.icon size={22} color="#fff" aria-hidden="true" />
            </span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: INK, lineHeight: 1.25 }}>{step.title}</h2>
              <div style={{ fontSize: 11, color: FAINT, marginTop: 2 }}>{index + 1} מתוך {steps.length}</div>
            </div>
            <button type="button" onClick={finish} aria-label="סגירת ההדרכה" className="tour-btn"
              style={{ width: 34, height: 34, borderRadius: '50%', border: 'none', background: '#f1f5f9', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <X size={16} color={MUTED} aria-hidden="true" />
            </button>
          </div>

          {/* Body (scrolls on small screens) */}
          <div style={{ overflowY: 'auto', padding: '12px 18px 4px', flex: 1, minHeight: 0 }}>
            {step.art}
            <p style={{ margin: 0, fontSize: 14, color: '#334155', lineHeight: 1.65 }}>{step.lead}</p>
            {step.bullets && (
              <ul style={{ listStyle: 'none', margin: '10px 0 0', padding: 0, display: 'grid', gap: 7 }}>
                {step.bullets.map(b => (
                  <li key={b} style={{ display: 'flex', gap: 8, fontSize: 13, color: '#475569', lineHeight: 1.55 }}>
                    <span style={{ width: 18, height: 18, borderRadius: '50%', background: `${step.color}1a`, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, marginTop: 1 }}>
                      <Check size={11} color={step.color} strokeWidth={3} aria-hidden="true" />
                    </span>
                    <span>{b}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Actions */}
          <div style={{ padding: '14px 18px 16px', display: 'flex', alignItems: 'center', gap: 8 }}>
            {isFirst ? (
              <button type="button" onClick={finish} className="tour-btn"
                style={{ padding: '11px 14px', border: 'none', background: 'none', color: MUTED, fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'Heebo, sans-serif', minHeight: 44 }}>
                דלגו
              </button>
            ) : (
              <button type="button" onClick={prev} aria-label="השלב הקודם" className="tour-btn"
                style={{ padding: '11px 14px', border: `1.5px solid ${LINE}`, borderRadius: 12, background: '#fff', color: MUTED, fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'Heebo, sans-serif', minHeight: 44, display: 'flex', alignItems: 'center', gap: 4 }}>
                <ChevronRight size={16} aria-hidden="true" /> הקודם
              </button>
            )}
            <button type="button" onClick={next} className="tour-btn"
              style={{ flex: 1, padding: '11px', border: 'none', borderRadius: 12, background: GRAD, color: '#fff', fontSize: 15, fontWeight: 800, cursor: 'pointer', fontFamily: 'Heebo, sans-serif', minHeight: 44, boxShadow: '0 6px 16px rgba(13,158,110,0.3)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4 }}>
              {isFirst ? 'בואו נתחיל' : isLast ? 'סיום' : 'הבא'}
              {!isLast && <ChevronLeft size={17} aria-hidden="true" />}
            </button>
          </div>

          {isGuest && step.id === 'guest-upsell' && (
            <a href="/Register" className="tour-btn"
              style={{ margin: '-6px 18px 16px', padding: '11px', borderRadius: 12, border: `2px solid ${GREEN}`, color: GREEN, fontSize: 14, fontWeight: 800, textAlign: 'center', textDecoration: 'none', minHeight: 44, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              הרשמה חינמית
            </a>
          )}
        </div>
      </div>
    </>
  );
}

/** Opens the tour again (e.g. from Profile). */
// eslint-disable-next-line react-refresh/only-export-components
export function openOnboardingTour() {
  globalThis.dispatchEvent(new Event(OPEN_EVENT));
}

/**
 * `ready`: the account's answer is known (or there is no account). Until then the tour stays
 * hidden, so a signed-in user who finished it on another device never sees it flash.
 */
// eslint-disable-next-line react-refresh/only-export-components
export function useShouldShowTour(ready = true, auto = true) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (auto && ready && !tourDoneHere()) setShow(true);
  }, [ready, auto]);
  useEffect(() => {
    const open = () => setShow(true);
    globalThis.addEventListener(OPEN_EVENT, open);
    return () => globalThis.removeEventListener(OPEN_EVENT, open);
  }, []);
  return {
    show,
    markDone: () => { rememberTourDone(); setShow(false); },
    resetTour: () => { localStorage.removeItem(TOUR_KEY); setShow(true); },
  };
}
