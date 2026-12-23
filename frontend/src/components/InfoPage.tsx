import type { ReactNode } from 'react';
import SiteFooter from './SiteFooter';
import { PageBackLink } from './PageBackLink';

/** Shell for the info pages (about, accessibility, account deletion, legal): header, body, footer. */
export function InfoPage({ title, updated, children }: Readonly<{ title: string; updated?: string; children: ReactNode }>) {
  return (
    <div dir="rtl" style={{ minHeight: '100vh', background: '#f8fafc', fontFamily: 'Heebo, sans-serif', color: '#1a2e2a' }}>
      <header style={{ background: 'linear-gradient(135deg, #0d9e6e 0%, #0bba7e 100%)', padding: '24px 20px 20px', color: '#fff' }}>
        <div style={{ maxWidth: 680, margin: '0 auto' }}>
          <PageBackLink light />
          <h1 style={{ margin: '14px 0 0', fontSize: 24, fontWeight: 800 }}>{title}</h1>
          {updated && <p style={{ margin: '6px 0 0', fontSize: 13, opacity: 0.9 }}>עודכן לאחרונה: {updated}</p>}
        </div>
      </header>
      <div style={{ maxWidth: 680, margin: '0 auto', padding: '28px 20px 20px', fontSize: 15, lineHeight: 1.8, color: '#334155' }}>
        {children}
      </div>
      <SiteFooter />
    </div>
  );
}

/** A titled section of an info page. */
export function InfoSection({ title, children }: Readonly<{ title: string; children: ReactNode }>) {
  return (
    <section style={{ marginBottom: 26 }}>
      <h2 style={{ fontSize: 18, fontWeight: 800, color: '#1a2e2a', margin: '0 0 8px' }}>{title}</h2>
      {children}
    </section>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export const infoLink = { color: '#0d7a56', fontWeight: 700 } as const;
