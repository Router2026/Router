import { Link } from 'react-router-dom';
import { Check } from 'lucide-react';
import SiteFooter from '../components/SiteFooter';
import { PageBackLink } from '../components/PageBackLink';

/**
 * Pricing. Everything is free today, so the page says so.
 * OWNER DECISION: paid plans and their prices are not decided. When they are, add them to
 * PAID_PLANS; until then the page shows no prices and no "coming soon" plans.
 * The payment groundwork is in place and off: backend lib/billing (PAYMENTS_ENABLED, PAID_FEATURES,
 * provider adapter), migration 0034, and frontend useEntitlements.
 */
const PAID_PLANS: { name: string; price: string; features: string[] }[] = [];

const FREE_FEATURES = [
  'חיפוש אתרים, מפה ודפי אתר מלאים, גם בלי חשבון',
  'דיווחים מהשטח וביקורות: קריאה לכולם, כתיבה עם חשבון',
  'בונה מסלולים עצמאי ושמירת מסלולים',
  'תכנון קבוצתי עם הצבעות וצ׳אט',
  'תכנון טיול עם AI: מכסה חודשית לכל חשבון מאומת, ועוד תכנונים למי שתורם מסלולים, דיווחים ותמונות',
];

export default function Pricing() {
  return (
    <div style={{ direction: 'rtl', background: '#f0f4f3', minHeight: '100vh', fontFamily: 'Heebo, sans-serif', color: '#1a2e2a' }}>
      <div style={{ maxWidth: 720, margin: '0 auto', padding: '24px 20px 40px' }}>
        <PageBackLink />
        <h1 style={{ fontSize: 28, fontWeight: 800, margin: '8px 0 6px' }}>מחירים</h1>
        <p style={{ fontSize: 16, lineHeight: 1.7, margin: '0 0 20px', color: '#334155' }}>
          כרגע Router חינמי לגמרי. אין מנוי, אין תכונות בתשלום ואין צורך בכרטיס אשראי.
        </p>

        <section aria-labelledby="free-title" style={{ background: '#fff', borderRadius: 16, padding: 20, boxShadow: '0 1px 3px rgba(0,0,0,0.06)' }}>
          <h2 id="free-title" style={{ fontSize: 20, fontWeight: 800, margin: '0 0 4px' }}>חינם</h2>
          <div style={{ fontSize: 14, color: '#475569', marginBottom: 14 }}>כל מה שקיים היום באתר</div>
          <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 10 }}>
            {FREE_FEATURES.map(f => (
              <li key={f} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 15, lineHeight: 1.6 }}>
                <Check size={18} color="#0d9e6e" aria-hidden="true" style={{ flexShrink: 0, marginTop: 3 }} />{f}
              </li>
            ))}
          </ul>
        </section>

        {PAID_PLANS.length > 0 && (
          <section aria-label="תוכניות בתשלום" style={{ marginTop: 16, display: 'grid', gap: 12 }}>
            {PAID_PLANS.map(p => (
              <div key={p.name} style={{ background: '#fff', borderRadius: 16, padding: 20 }}>
                <h2 style={{ fontSize: 20, fontWeight: 800, margin: 0 }}>{p.name}</h2>
                <div style={{ fontSize: 16, fontWeight: 700, margin: '4px 0 10px' }}>{p.price}</div>
                <ul>{p.features.map(f => <li key={f}>{f}</li>)}</ul>
              </div>
            ))}
          </section>
        )}

        <p style={{ fontSize: 14, color: '#475569', marginTop: 20, lineHeight: 1.7 }}>
          שאלות? <Link to="/about" style={{ color: '#0d9e6e', fontWeight: 700 }}>צרו קשר</Link>
        </p>
      </div>
      <SiteFooter />
    </div>
  );
}
