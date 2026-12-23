import { Link } from 'react-router-dom';

/** Links every public page shares: about, pricing, legal, accessibility. */
const LINKS: { to: string; label: string }[] = [
  { to: '/about', label: 'אודות וצור קשר' },
  { to: '/pricing', label: 'מחירים' },
  { to: '/terms', label: 'תנאי שימוש' },
  { to: '/privacy', label: 'מדיניות פרטיות' },
  { to: '/accessibility', label: 'הצהרת נגישות' },
  { to: '/disclaimer', label: 'הסתייגות משפטית' },
];

export default function SiteFooter({ compact = false }: Readonly<{ compact?: boolean }>) {
  return (
    <footer
      aria-label="קישורי מידע"
      style={{ direction: 'rtl', padding: compact ? '16px 16px 8px' : '28px 20px 24px', textAlign: 'center', fontFamily: 'Heebo, sans-serif' }}
    >
      <nav aria-label="מידע משפטי ואודות" style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '6px 16px', fontSize: 13 }}>
        {LINKS.map(l => (
          <Link key={l.to} to={l.to} style={{ color: '#475569', textDecoration: 'underline', textUnderlineOffset: 3 }}>{l.label}</Link>
        ))}
      </nav>
      <div style={{ fontSize: 12, color: '#64748b', marginTop: 10 }}>© {new Date().getFullYear()} Router · routeril.com</div>
    </footer>
  );
}
