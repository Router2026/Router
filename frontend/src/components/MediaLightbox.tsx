// Full-screen photo / video viewer, shared by the place carousel and the community gallery.
// RTL: "next" is on the left (← key, swipe right); both ends wrap. Esc or the backdrop closes.
// Rendered into <body> so floating buttons on the page never sit on top of it.

import { useCallback, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Camera, X } from 'lucide-react';
import IconText from './IconText';

export interface LightboxItem {
  key: string | number;
  url: string;
  type: 'image' | 'video';
  caption?: string | null;
  /** Who took it: shown as "צילום: …". */
  credit?: string;
  /** ISO date of the upload, for community items. */
  date?: string;
}

const navBtn: React.CSSProperties = {
  background: 'rgba(255,255,255,0.18)', border: 'none', color: '#fff', borderRadius: '50%', width: 44, height: 44,
  cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
};

export default function MediaLightbox({
  items, index, onIndexChange, onClose, alt, renderActions,
}: Readonly<{
  items: readonly LightboxItem[];
  index: number;
  onIndexChange: (index: number) => void;
  onClose: () => void;
  /** Alt text for photos without a caption (e.g. the place name). */
  alt?: string;
  /** Extra controls under the item (e.g. delete). */
  renderActions?: (item: LightboxItem) => React.ReactNode;
}>) {
  const count = items.length;
  const item = items[Math.min(index, count - 1)];
  const prev = useCallback(() => onIndexChange((index - 1 + count) % count), [index, count, onIndexChange]);
  const next = useCallback(() => onIndexChange((index + 1) % count), [index, count, onIndexChange]);
  const swipeX = useRef<number | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (count > 1 && e.key === 'ArrowLeft') next();
      else if (count > 1 && e.key === 'ArrowRight') prev();
    };
    globalThis.addEventListener('keydown', onKey);
    return () => globalThis.removeEventListener('keydown', onKey);
  }, [count, next, prev, onClose]);

  // The page behind does not scroll while the viewer is open; focus starts on "close".
  useEffect(() => {
    const before = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    return () => { document.body.style.overflow = before; };
  }, []);

  if (!item) return null;

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="צפייה בתמונה"
      style={{ position: 'fixed', inset: 0, zIndex: 9500, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'Heebo, sans-serif' }}
      onTouchStart={e => { swipeX.current = e.touches[0].clientX; }}
      onTouchEnd={e => {
        if (swipeX.current === null || count < 2) return;
        const dx = e.changedTouches[0].clientX - swipeX.current;
        swipeX.current = null;
        if (Math.abs(dx) > 40) { if (dx > 0) next(); else prev(); }
      }}>
      <button type="button" aria-label="סגור" tabIndex={-1} onClick={onClose}
        style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.92)', border: 'none', cursor: 'default', padding: 0 }} />
      <button ref={closeRef} type="button" onClick={onClose} aria-label="סגור"
        style={{ position: 'absolute', top: 'calc(var(--safe-top, 0px) + 14px)', right: 14, zIndex: 2, ...navBtn }}>
        <X size={22} aria-hidden="true" />
      </button>
      <div style={{ position: 'relative', maxWidth: '94vw', maxHeight: '94vh', display: 'flex', flexDirection: 'column', alignItems: 'center', zIndex: 1 }}>
        {item.type === 'video' ? (
          <video key={item.key} src={item.url} controls autoPlay playsInline style={{ maxWidth: '92vw', maxHeight: '75vh', borderRadius: 12 }}>
            <track kind="captions" />
          </video>
        ) : (
          <img key={item.key} src={item.url} alt={item.caption || alt || ''}
            style={{ maxWidth: '92vw', maxHeight: '75vh', borderRadius: 12, objectFit: 'contain' }} />
        )}
        <div style={{ marginTop: 12, textAlign: 'center', color: '#fff', direction: 'rtl' }}>
          {item.caption && <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 4 }}>{item.caption}</div>}
          {(item.credit || item.date) && (
            <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.7)' }}>
              {item.credit && <IconText icon={Camera} size={12} gap={4}>צילום: {item.credit}</IconText>}
              {item.credit && item.date && ' · '}
              {item.date && new Date(item.date).toLocaleDateString('he-IL')}
            </div>
          )}
          {renderActions?.(item)}
        </div>
        {/* RTL row: "previous" on the right pointing right, "next" on the left pointing left */}
        {count > 1 && (
          <div style={{ display: 'flex', gap: 16, marginTop: 16, direction: 'rtl' }}>
            <button type="button" onClick={prev} aria-label="הקודם" style={navBtn}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6" /></svg>
            </button>
            <span aria-live="polite" style={{ color: 'rgba(255,255,255,0.75)', fontSize: 13, alignSelf: 'center', direction: 'ltr' }}>{index + 1} / {count}</span>
            <button type="button" onClick={next} aria-label="הבא" style={navBtn}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="15 18 9 12 15 6" /></svg>
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
