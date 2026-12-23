/**
 * GuestBanner — top bar shown when user is in guest mode.
 * Nudges the guest towards registration with a contextual message.
 * It sits in the page flow (not fixed), so it pushes the page down instead of covering headings
 * and buttons; closing it keeps it away for a week on this device.
 */
import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

const DISMISSED_KEY = 'guest_banner_dismissed';
const DISMISS_MS = 7 * 24 * 60 * 60 * 1000;

export default function GuestBanner() {
  const { isGuest, upgradeGuest } = useAuth();
  const navigate = useNavigate();
  const [dismissed, setDismissed] = useState(() => {
    try { return Date.now() - Number(localStorage.getItem(DISMISSED_KEY) ?? 0) < DISMISS_MS; } catch { return false; }
  });
  const dismiss = () => {
    try { localStorage.setItem(DISMISSED_KEY, String(Date.now())); } catch { /* blocked storage: closed for this visit */ }
    setDismissed(true);
  };

  if (!isGuest || dismissed) return null;

  return (
    <output
      className="guest-banner"
      aria-label="מצב אורח — חלק מהתכונות נעולות"
      style={{
        position: 'relative', zIndex: 1,
        background: 'linear-gradient(90deg, #0f172a 0%, #0d9e6e 100%)',
        padding: '8px 14px',
        display: 'flex', alignItems: 'center', gap: 8,
        direction: 'rtl',
        fontFamily: 'Heebo, sans-serif',
      }}
    >
      {/* Lock icon */}
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,0.7)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
        <rect x="3" y="11" width="18" height="11" rx="2" ry="2"/>
        <path d="M7 11V7a5 5 0 0 1 10 0v4"/>
      </svg>

      <span style={{ fontSize: 12, color: 'rgba(255,255,255,0.85)', flex: 1, lineHeight: 1.3 }}>
        גולש כ<strong style={{ color: '#fff' }}>אורח</strong> — הרשמה חינמית לסל מסלול, מועדפים ועוד
      </span>

      <button
        onClick={() => { upgradeGuest(); navigate('/Register'); }}
        aria-label="הרשמה חינמית לגישה מלאה"
        style={{
          padding: '4px 11px', border: 'none', borderRadius: 7,
          background: '#fff', color: '#0d9e6e',
          fontSize: 11, fontWeight: 800, cursor: 'pointer',
          fontFamily: 'Heebo, sans-serif', whiteSpace: 'nowrap', flexShrink: 0,
        }}
      >
        הרשמה
      </button>

      <button
        onClick={dismiss}
        aria-label="סגור הודעה"
        style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,0.8)', cursor: 'pointer', fontSize: 20, minWidth: 32, minHeight: 32, padding: 0, lineHeight: 1, flexShrink: 0 }}
      >
        ×
      </button>
    </output>
  );
}

