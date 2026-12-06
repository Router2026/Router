import { Link, useLocation } from 'react-router-dom';

/** Shown for any path App.tsx doesn't know. On Vercel the server also answers 404 (see vercel.json). */
export default function NotFound() {
  const { pathname } = useLocation();
  return (
    <section style={{ minHeight: '60vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24, textAlign: 'center', fontFamily: 'Heebo, sans-serif' }}>
      <p style={{ fontSize: 64, fontWeight: 900, color: '#0d9e6e', margin: 0, lineHeight: 1 }}>404</p>
      <h1 style={{ fontSize: 22, fontWeight: 800, color: '#1e293b', margin: 0 }}>הדף לא נמצא</h1>
      <p style={{ color: '#64748b', margin: 0, maxWidth: 360 }}>
        לא מצאנו דף בכתובת <bdi dir="ltr" style={{ fontFamily: 'monospace' }}>{pathname}</bdi>. אולי הקישור ישן או שיש בו טעות הקלדה.
      </p>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', justifyContent: 'center' }}>
        <Link to="/" style={{ padding: '10px 20px', borderRadius: 12, background: '#0d9e6e', color: '#fff', fontWeight: 700, textDecoration: 'none' }}>לדף הבית</Link>
        <Link to="/Explore" style={{ padding: '10px 20px', borderRadius: 12, border: '2px solid #0d9e6e', color: '#0d9e6e', fontWeight: 700, textDecoration: 'none' }}>גילוי אתרים</Link>
      </div>
    </section>
  );
}
