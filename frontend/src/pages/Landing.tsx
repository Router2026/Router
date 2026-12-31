import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Map as MapIcon, Megaphone, Route, Search, Users } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { api, type AppStats } from '../api';
import { useFeaturedLocations } from '../hooks/useLocations';
import LoadError from '../components/LoadError';
import RatingBadges from '../components/RatingBadges';
import SiteFooter from '../components/SiteFooter';
import { HERO_IMAGE } from '../utils/constants';

const PRIMARY = '#0d9e6e';
const TEXT = '#1a2e2a';

const STEPS = [
  { Icon: Search, title: 'מחפשים', text: 'לפי שם, אזור או סוג מקום: מעיינות, תצפיות, אתרים היסטוריים.' },
  { Icon: MapIcon, title: 'רואים על המפה', text: 'כל אתר עם מיקום, תמונות, דירוגים ודיווחים של מטיילים מהשטח.' },
  { Icon: Route, title: 'בונים מסלול', text: 'בוחרים עצירות בעצמכם, או נותנים לעוזר ה-AI להציע יום טיול.' },
];

const FEATURES = [
  { Icon: Megaphone, title: 'דיווחים מהשטח', text: 'מים במעיין, עומס, סגירות: מה שמטיילים כתבו לאחרונה.' },
  { Icon: Users, title: 'תכנון קבוצתי', text: 'שולחים קישור לחברים, מצביעים על עצירות ומתאמים בצ׳אט.' },
  { Icon: Route, title: 'מסלולי הקהילה', text: 'מסלולים שמטיילים פרסמו, עם העצירות והתמונות שלהם.' },
];

/**
 * Front door for a visitor who is neither signed in nor a guest.
 * The main action is "continue as a guest"; sign-in and sign-up are secondary.
 */
export default function Landing() {
  const navigate = useNavigate();
  const { loginAsGuest } = useAuth();
  const { data: featured, isLoading: featuredLoading, isError: featuredFailed, isFetching: featuredFetching, refetch } = useFeaturedLocations(10);
  const [stats, setStats] = useState<AppStats | null>(null);

  useEffect(() => {
    api.users.stats().then(setStats).catch(() => { /* the stats line just stays hidden */ });
  }, []);

  const continueAsGuest = () => {
    loginAsGuest();
    navigate('/', { replace: true });
  };

  const examples = (featured ?? []).filter(p => p.main_image || p.images?.[0]).slice(0, 4);

  return (
    <div className="landing" style={{ direction: 'rtl', background: '#f0f4f3', minHeight: '100vh', fontFamily: 'Heebo, sans-serif', color: TEXT }}>
      <style>{LANDING_CSS}</style>

      {/* ── Top bar ── */}
      <header className="landing-top">
        <Link to="/" aria-label="Router, דף הבית" style={{ display: 'flex', alignItems: 'center', gap: 8, textDecoration: 'none', color: '#fff' }}>
          <img src="/icons/icon-192.png" alt="" width={34} height={34} style={{ borderRadius: '50%', border: '2px solid rgba(255,255,255,0.85)' }} />
          <span style={{ fontWeight: 800, fontSize: 20 }}>Router</span>
        </Link>
        <nav aria-label="חשבון" style={{ display: 'flex', gap: 8 }}>
          <Link to="/Login" className="landing-link-btn">התחברות</Link>
          <Link to="/Register" className="landing-link-btn landing-link-btn--solid">הרשמה</Link>
        </nav>
      </header>

      {/* ── Hero: headline + main action above the fold on every width ── */}
      <section className="landing-hero" aria-labelledby="landing-title">
        <img src={HERO_IMAGE.src} alt="" className="landing-hero-img" fetchPriority="high" decoding="async" />
        <div className="landing-hero-shade" />
        <div className="landing-hero-inner">
          <h1 id="landing-title" className="landing-h1">כל אתרי הטבע והטיולים בישראל, במקום אחד</h1>
          <p className="landing-sub">
            מפה, דיווחים עדכניים ממטיילים ומסלולים מוכנים. בעברית, בלי תשלום.
          </p>
          <div className="landing-ctas">
            <button type="button" onClick={continueAsGuest} className="landing-cta-main">המשך כאורח</button>
            <Link to="/Register" className="landing-cta-second">יצירת חשבון</Link>
          </div>
          <p className="landing-note">אורחים יכולים לחפש, לראות מפה ודיווחים. שמירת מסלולים ותכנון עם AI דורשים חשבון.</p>
          {stats && stats.total_locations > 0 && (
            <p className="landing-stats">
              {stats.total_locations.toLocaleString('he-IL')} אתרים · {stats.total_regions} אזורים
            </p>
          )}
        </div>
        <a href={HERO_IMAGE.creditUrl} target="_blank" rel="noopener noreferrer" className="landing-credit">{HERO_IMAGE.credit}</a>
      </section>

      <main className="landing-main">
        {/* ── Real examples from the catalogue ── */}
        <section aria-labelledby="examples-title" className="landing-section">
          <h2 id="examples-title" className="landing-h2">דוגמאות מהאתר</h2>
          {featuredLoading && (
            <div className="landing-grid" aria-hidden="true">
              {[0, 1, 2, 3].map(i => <div key={i} className="landing-card landing-card--skeleton" />)}
            </div>
          )}
          {featuredFailed && examples.length === 0 && (
            <LoadError message="הדוגמאות לא נטענו" busy={featuredFetching} onRetry={() => { void refetch(); }} />
          )}
          {!featuredLoading && examples.length > 0 && (
            <ul className="landing-grid" style={{ listStyle: 'none', padding: 0, margin: 0 }}>
              {examples.map(p => (
                <li key={p.id} className="landing-card">
                  <img src={p.thumbnail || p.main_image || p.images[0]} alt={p.name} loading="lazy" decoding="async" className="landing-card-img"
                    onError={e => { e.currentTarget.style.visibility = 'hidden'; }} />
                  <div style={{ padding: '10px 12px 12px' }}>
                    <div style={{ fontWeight: 700, fontSize: 15 }}>{p.name}</div>
                    <div style={{ fontSize: 13, color: '#475569', marginTop: 2 }}>{[p.category, p.region].filter(Boolean).join(' · ')}</div>
                    <RatingBadges place={p} size={12} style={{ marginTop: 6 }} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* ── How it works ── */}
        <section aria-labelledby="how-title" className="landing-section">
          <h2 id="how-title" className="landing-h2">איך זה עובד</h2>
          <ol className="landing-steps">
            {STEPS.map((s, i) => (
              <li key={s.title} className="landing-step">
                <span className="landing-step-num" aria-hidden="true">{i + 1}</span>
                <s.Icon size={22} color={PRIMARY} aria-hidden="true" />
                <div>
                  <div style={{ fontWeight: 800, fontSize: 16 }}>{s.title}</div>
                  <div style={{ fontSize: 14, color: '#475569', marginTop: 2, lineHeight: 1.6 }}>{s.text}</div>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section aria-labelledby="features-title" className="landing-section">
          <h2 id="features-title" className="landing-h2">מה עוד יש</h2>
          <ul className="landing-steps" style={{ listStyle: 'none' }}>
            {FEATURES.map(f => (
              <li key={f.title} className="landing-step">
                <f.Icon size={22} color={PRIMARY} aria-hidden="true" />
                <div>
                  <div style={{ fontWeight: 800, fontSize: 16 }}>{f.title}</div>
                  <div style={{ fontSize: 14, color: '#475569', marginTop: 2, lineHeight: 1.6 }}>{f.text}</div>
                </div>
              </li>
            ))}
          </ul>
        </section>

        {/* ── Pricing in one line, with the full page linked ── */}
        <section aria-labelledby="price-title" className="landing-section landing-price">
          <h2 id="price-title" className="landing-h2" style={{ marginBottom: 6 }}>כמה זה עולה?</h2>
          <p style={{ fontSize: 15, lineHeight: 1.7, margin: 0 }}>
            כרגע הכול חינם: אין מנוי ואין תכונות בתשלום. <Link to="/pricing" style={{ color: PRIMARY, fontWeight: 700 }}>פרטים מלאים</Link>
          </p>
        </section>

        <section className="landing-section" style={{ textAlign: 'center' }}>
          <button type="button" onClick={continueAsGuest} className="landing-cta-main">המשך כאורח</button>
          <div style={{ marginTop: 12, fontSize: 14 }}>
            יש לך חשבון? <Link to="/Login" style={{ color: PRIMARY, fontWeight: 700 }}>התחברות</Link>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}

const LANDING_CSS = `
.landing-top { position: absolute; top: 0; left: 0; right: 0; z-index: 3; display: flex; justify-content: space-between; align-items: center; padding: calc(12px + var(--safe-top)) 16px 12px; max-width: 1200px; margin: 0 auto; }
.landing-link-btn { color: #fff; text-decoration: none; font-weight: 700; font-size: 14px; padding: 8px 14px; border-radius: 10px; border: 1.5px solid rgba(255,255,255,0.7); }
.landing-link-btn--solid { background: rgba(255,255,255,0.18); }
.landing-link-btn:focus-visible, .landing-cta-main:focus-visible, .landing-cta-second:focus-visible { outline: 3px solid #fde68a; outline-offset: 2px; }
.landing-hero { position: relative; min-height: min(640px, 88vh); display: flex; align-items: center; justify-content: center; overflow: hidden; background: linear-gradient(135deg, #065f46, #0d9e6e); }
.landing-hero-img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.landing-hero-shade { position: absolute; inset: 0; background: linear-gradient(180deg, rgba(0,0,0,0.45) 0%, rgba(0,0,0,0.30) 45%, rgba(0,0,0,0.65) 100%); }
.landing-hero-inner { position: relative; z-index: 2; max-width: 760px; padding: 84px 20px 40px; text-align: center; color: #fff; }
.landing-h1 { font-size: clamp(28px, 6vw, 52px); font-weight: 800; line-height: 1.15; margin: 0 0 12px; }
.landing-sub { font-size: clamp(16px, 2.4vw, 20px); line-height: 1.6; margin: 0 0 22px; color: rgba(255,255,255,0.92); }
.landing-ctas { display: flex; gap: 10px; justify-content: center; flex-wrap: wrap; }
.landing-cta-main { background: #fff; color: #065f46; border: none; border-radius: 14px; padding: 15px 30px; font-size: 18px; font-weight: 800; cursor: pointer; font-family: inherit; box-shadow: 0 8px 24px rgba(0,0,0,0.2); min-width: 200px; }
.landing-section .landing-cta-main { background: ${PRIMARY}; color: #fff; }
.landing-cta-second { color: #fff; text-decoration: none; border: 2px solid rgba(255,255,255,0.8); border-radius: 14px; padding: 13px 22px; font-size: 16px; font-weight: 700; }
.landing-note { font-size: 13px; color: rgba(255,255,255,0.85); margin: 14px auto 0; max-width: 460px; line-height: 1.6; }
.landing-stats { font-size: 14px; font-weight: 700; margin: 10px 0 0; color: #d1fae5; }
.landing-credit { position: absolute; bottom: 6px; left: 10px; z-index: 2; font-size: 10px; color: rgba(255,255,255,0.75); direction: ltr; text-decoration: none; }
.landing-main { max-width: 1100px; margin: 0 auto; padding: 8px 16px 0; }
.landing-section { padding: 28px 0 8px; }
.landing-h2 { font-size: 22px; font-weight: 800; margin: 0 0 14px; }
.landing-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.landing-card { background: #fff; border-radius: 14px; overflow: hidden; box-shadow: 0 1px 3px rgba(0,0,0,0.06), 0 4px 14px rgba(0,0,0,0.05); }
.landing-card--skeleton { height: 190px; background: #e2e8f0; }
.landing-card-img { width: 100%; aspect-ratio: 4 / 3; object-fit: cover; display: block; background: #e2e8f0; }
.landing-steps { display: grid; gap: 12px; padding: 0; margin: 0; list-style: none; }
.landing-step { position: relative; display: flex; gap: 12px; align-items: flex-start; background: #fff; border-radius: 14px; padding: 16px; box-shadow: 0 1px 3px rgba(0,0,0,0.06); }
.landing-step-num { position: absolute; top: 10px; left: 12px; font-size: 12px; font-weight: 800; color: #94a3b8; }
.landing-price { background: #ecfdf5; border-radius: 14px; padding: 18px; margin-top: 24px; }
@media (min-width: 720px) {
  .landing-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .landing-steps { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}
`;
