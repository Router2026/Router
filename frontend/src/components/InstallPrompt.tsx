import { useState, useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import Glyph from './Glyph';
import { installSnoozed, rememberInstallDismissed, countVisit } from '../utils/uiState';

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
  prompt(): Promise<void>;
}

/** Asking on the first screen of a first visit gets closed unread: wait until the visitor is engaged. */
const PAGES_BEFORE_ASKING = 3;
const VISITS_BEFORE_ASKING = 2;

function isStandalone(): boolean {
  return globalThis.matchMedia?.('(display-mode: standalone)').matches ||
    (globalThis.navigator as unknown as Record<string, unknown>).standalone === true;
}

/**
 * `ready`: the account's answer is known (or there is no account). `blocked`: something else is on
 * screen (the onboarding tour) — the prompt waits rather than stacking on top of it.
 * Shows on a return visit, or after the visitor opened a few pages in this one.
 */
export default function InstallPrompt({ ready = true, blocked = false }: Readonly<{ ready?: boolean; blocked?: boolean }>) {
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [isIos] = useState(() => /iphone|ipad|ipod/i.test(navigator.userAgent));
  const [closed, setClosed] = useState(false);
  const [visits] = useState(countVisit);
  const { pathname } = useLocation();
  const seenPaths = useRef(new Set<string>());
  const [pagesSeen, setPagesSeen] = useState(0);

  useEffect(() => {
    seenPaths.current.add(pathname);
    setPagesSeen(seenPaths.current.size);
  }, [pathname]);

  // The browser fires this once per page load, possibly before the visitor is engaged: keep it for later.
  useEffect(() => {
    const handler = (e: Event) => { e.preventDefault(); setInstallEvent(e as BeforeInstallPromptEvent); };
    globalThis.addEventListener('beforeinstallprompt', handler);
    return () => globalThis.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const engaged = visits >= VISITS_BEFORE_ASKING || pagesSeen >= PAGES_BEFORE_ASKING;
  const canInstall = isIos || !!installEvent;
  const visible = !closed && ready && !blocked && engaged && canInstall && !installSnoozed() && !isStandalone();

  const handleInstall = async () => {
    if (!installEvent) return;
    await installEvent.prompt();
    const { outcome } = await installEvent.userChoice;
    if (outcome === 'accepted') setClosed(true);
    else dismiss();
  };

  const dismiss = () => {
    rememberInstallDismissed();
    setClosed(true);
  };

  if (!visible) return null;

  const container: React.CSSProperties = {
    position: 'fixed',
    bottom: 80, // above the nav bar
    left: 12,
    right: 12,
    zIndex: 9000,
    background: '#fff',
    borderRadius: 16,
    boxShadow: '0 8px 40px rgba(0,0,0,0.18)',
    padding: '16px 18px',
    direction: 'rtl',
    fontFamily: 'Heebo, sans-serif',
    display: 'flex',
    flexDirection: 'column',
    gap: 12,
    maxWidth: 440,
    margin: '0 auto',
    animation: 'slideUp 0.3s ease',
  };

  if (isIos) {
    return (
      <>
        <style>{`@keyframes slideUp { from { opacity:0; transform:translateY(20px); } to { opacity:1; transform:translateY(0); } }`}</style>
        <div style={container}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <button onClick={dismiss} aria-label="סגור" style={{ background: '#f1f5f9', border: 'none', borderRadius: '50%', width: 28, height: 28, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#64748b', flexShrink: 0 }}>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
            </button>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: 15, fontWeight: 800, color: '#1a2e2a', marginBottom: 2 }}>הוסף למסך הבית</div>
              <div style={{ fontSize: 13, color: '#64748b', lineHeight: 1.5 }}>כדי להתקין את ראוטר כאפליקציה:</div>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, background: '#f8fafc', borderRadius: 14, padding: '12px 14px' }}>
            {[
              { icon: '⬆️', text: 'לחצו על כפתור השיתוף בסרגל התחתון' },
              { icon: '➕', text: 'גלול למטה ובחר "הוסף למסך הבית"' },
              { icon: '✅', text: 'לחצו "הוסף" לאישור' },
            ].map((step, i) => (
              <div key={step.text} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div style={{ width: 28, height: 28, borderRadius: '50%', background: '#0d9e6e', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 800, flexShrink: 0 }}>{i + 1}</div>
                <div style={{ fontSize: 13, color: '#374151', flex: 1, textAlign: 'right' }}>
                  <span style={{ marginLeft: 4 }}><Glyph e={step.icon} /></span>{step.text}
                </div>
              </div>
            ))}
          </div>

          <div style={{ fontSize: 11, color: '#94a3b8', textAlign: 'center' }}>
            פועל ב-Safari — Chrome ב-iOS אינו תומך בהתקנה
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <style>{`@keyframes slideUp { from { opacity:0; transform:translateY(20px); } to { opacity:1; transform:translateY(0); } }`}</style>
      {/* One compact row: it sits above the nav bar, so it should cover as little of the page as possible */}
      <div role="dialog" aria-label="התקנת ראוטר" style={{ ...container, flexDirection: 'row', alignItems: 'center', gap: 10, padding: '10px 12px' }}>
        <img src="/icons/icon-192.png" alt="" width={36} height={36} style={{ width: 36, height: 36, borderRadius: 9, objectFit: 'cover', flexShrink: 0 }} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 14, fontWeight: 800, color: '#1a2e2a' }}>ראוטר כאפליקציה</div>
          <div style={{ fontSize: 12, color: '#64748b' }}>גישה מהירה, גם בלי קליטה</div>
        </div>
        <button onClick={handleInstall} style={{ padding: '9px 16px', minHeight: 40, border: 'none', borderRadius: 12, background: '#0d9e6e', color: '#fff', fontSize: 14, fontWeight: 800, cursor: 'pointer', fontFamily: 'Heebo, sans-serif', flexShrink: 0 }}>
          התקנה
        </button>
        <button onClick={dismiss} aria-label="סגור" style={{ background: 'none', border: 'none', borderRadius: '50%', width: 32, height: 32, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#64748b', flexShrink: 0, padding: 0 }}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
        </button>
      </div>
    </>
  );
}
