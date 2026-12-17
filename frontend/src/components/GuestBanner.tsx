/**
 * GuestBanner — top bar shown when user is in guest mode.
 * Nudges the guest towards registration with a contextual message.
 * It sits in the page flow (not fixed), so it pushes the page down instead of covering headings
 * and buttons; closing it keeps it away for a week on this device.
 * Home only: elsewhere a members-only button asks for sign-in when tapped, so a bar on every page
 * only took screen space.
 */
import { useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

const DISMISSED_KEY = 'guest_banner_dismissed';
const DISMISS_MS = 7 * 24 * 60 * 60 * 1000;

export default function GuestBanner() {
  const { isGuest, upgradeGuest } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [dismissed, setDismissed] = useState(() => {
    try { return Date.now() - Number(localStorage.getItem(DISMISSED_KEY) ?? 0) < DISMISS_MS; } catch { return false; }
  });
  const dismiss = () => {
    try { localStorage.setItem(DISMISSED_KEY, String(Date.now())); } catch { /* blocked storage: closed for this visit */ }
    setDismissed(true);
  };

  if (!isGuest || dismissed) return null;
  if (pathname !== '/' && pathname.toLowerCase() !== '/home') return null;

  return (
    <output
      aria-label="מצב אורח"
      style={{
        position: 'relative', zIndex: 1,
        background: '#e8f9f3',
        borderBottom: '1px solid #c6eedf',
        padding: '6px 14px',
        display: 'flex', alignItems: 'center', gap: 8,
        direction: 'rtl',
        fontFamily: 'Heebo, sans-serif',
      }}
    >
      <span style={{ fontSize: 13, color: '#1a2e2a', flex: 1, lineHeight: 1.35 }}>
        גולשים כאורח · הרשמה חינמית שומרת מסלולים ומועדפים
      </span>

      <button
        onClick={() => { upgradeGuest(); navigate('/Register'); }}
        aria-label="הרשמה חינמית לגישה מלאה"
        style={{
          padding: '6px 12px', border: 'none', borderRadius: 8,
          background: '#0d9e6e', color: '#fff',
          fontSize: 12, fontWeight: 800, cursor: 'pointer',
          fontFamily: 'Heebo, sans-serif', whiteSpace: 'nowrap', flexShrink: 0,
        }}
      >
        הרשמה
      </button>

      <button
        onClick={dismiss}
        aria-label="סגור הודעה"
        style={{ background: 'none', border: 'none', color: '#64748b', cursor: 'pointer', fontSize: 20, minWidth: 32, minHeight: 32, padding: 0, lineHeight: 1, flexShrink: 0 }}
      >
        ×
      </button>
    </output>
  );
}

