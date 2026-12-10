// Bottom sheet for sharing a route or a place: a preview of the message friends get, then
// WhatsApp, the phone's own share menu (where there is one), copy link and copy message.
// Used by the route page, My Trips and the place page.

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, Link2, MessageCircle, Share2, X } from 'lucide-react';
import { toast } from 'sonner';
import { copyText, whatsappUrl, withLink } from '../utils/share';
import PhotoCollage from './PhotoCollage';

const C = { ink: '#1a2e2a', muted: '#64748b', faint: '#94a3b8', accent: '#0d9e6e', soft: '#f0fdf8', line: '#e2e8f0', wa: '#128C7E', bubble: '#e7f8ec' };

const secondaryBtn: React.CSSProperties = {
  flex: '1 1 0', minWidth: 0, minHeight: 64, padding: '8px 6px', borderRadius: 14, border: `1.5px solid ${C.line}`,
  background: '#fff', color: C.ink, fontSize: 12.5, fontWeight: 700, cursor: 'pointer', fontFamily: 'Heebo, sans-serif',
  display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 6,
};

/** The message as WhatsApp shows it: *line* is bold. */
function MessagePreview({ text, url }: Readonly<{ text: string; url: string }>) {
  return (
    <div style={{ background: C.bubble, borderRadius: '14px 4px 14px 14px', padding: '10px 12px', fontSize: 13.5, lineHeight: 1.55, color: C.ink, maxHeight: 190, overflowY: 'auto', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
      {text.split('\n').map((line, i) => {
        const bold = /^\*(.+)\*$/.exec(line);
        return <div key={i} style={{ minHeight: line ? undefined : 8 }}>{bold ? <strong>{bold[1]}</strong> : line}</div>;
      })}
      <bdi dir="ltr" style={{ color: '#027eb5', display: 'block', textAlign: 'left' }}>{url}</bdi>
    </div>
  );
}

export default function ShareSheet({
  open, onClose, heading = 'שיתוף', title, subtitle, images = [], text, url, notice,
}: Readonly<{
  open: boolean; onClose: () => void;
  heading?: string;
  /** The cover at the top: the photos (a route's first 3 stops, like its My Trips card), title and subtitle. */
  title: string; subtitle?: string; images?: readonly string[];
  /** Message body without the link. */
  text: string; url: string;
  /** Status line under the preview (e.g. the link is still being turned on). */
  notice?: React.ReactNode;
}>) {
  const [copied, setCopied] = useState<'link' | 'text' | null>(null);
  const firstAction = useRef<HTMLAnchorElement>(null);
  // Parents pass inline handlers; keep the open/close effect from re-running on every render.
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; });
  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const full = withLink(text, url);

  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    firstAction.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCloseRef.current(); };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      before?.focus?.();
    };
  }, [open]);

  if (!open) return null;

  const copy = async (what: 'link' | 'text') => {
    const ok = await copyText(what === 'link' ? url : full);
    if (!ok) { toast.error('לא הצלחנו להעתיק. סמנו את הקישור והעתיקו ידנית.'); return; }
    setCopied(what);
    setTimeout(() => setCopied(c => (c === what ? null : c)), 2500);
    toast.success(what === 'link' ? 'הקישור הועתק' : 'ההודעה הועתקה, אפשר להדביק בכל צ\'אט');
  };

  const nativeShare = async () => {
    try {
      await navigator.share({ title, text, url });
    } catch (err) {
      // The user closed the share menu: nothing to do. Anything else: copy instead.
      if ((err as DOMException)?.name !== 'AbortError') await copy('text');
    }
  };

  // Rendered on <body>, so a parent's stacking context (a sticky bar, a map) can't cover it.
  return createPortal(
    <>
      <button type="button" aria-label="סגירה" onClick={onClose}
        style={{ position: 'fixed', inset: 0, zIndex: 4000, background: 'rgba(15,23,42,0.5)', backdropFilter: 'blur(2px)', border: 'none', padding: 0, cursor: 'default' }} />
      <div role="dialog" aria-modal="true" aria-labelledby="share-sheet-title"
        style={{ position: 'fixed', bottom: 0, left: 0, right: 0, zIndex: 4001, maxWidth: 520, margin: '0 auto', background: '#fff', borderRadius: '24px 24px 0 0', boxShadow: '0 -8px 40px rgba(0,0,0,0.18)', maxHeight: '92vh', overflowY: 'auto', direction: 'rtl', fontFamily: 'Heebo, sans-serif', padding: '10px 18px calc(18px + env(safe-area-inset-bottom, 0px))', animation: 'share-sheet-up 0.22s ease-out' }}>
        <style>{'@keyframes share-sheet-up { from { transform: translateY(24px); opacity: 0 } to { transform: none; opacity: 1 } } @media (prefers-reduced-motion: reduce) { [aria-labelledby="share-sheet-title"] { animation: none !important } }'}</style>
        <div aria-hidden="true" style={{ width: 40, height: 4, borderRadius: 2, background: C.line, margin: '0 auto 12px' }} />

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
          <h2 id="share-sheet-title" style={{ margin: 0, fontSize: 18, fontWeight: 800, color: C.ink }}>{heading}</h2>
          <button type="button" onClick={onClose} aria-label="סגירה"
            style={{ width: 36, height: 36, borderRadius: 12, border: 'none', background: '#f1f5f9', color: C.muted, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        {/* What is being shared: the same cover as the My Trips card */}
        <div style={{ position: 'relative', height: 132, borderRadius: 16, overflow: 'hidden', marginBottom: 14, background: 'linear-gradient(160deg, #0d9e6e 0%, #34d399 100%)' }}>
          <PhotoCollage images={images} />
          {images.length === 0 && <span aria-hidden="true" style={{ position: 'absolute', top: 16, left: 16, opacity: 0.35, display: 'flex' }}><Share2 size={36} color="#fff" strokeWidth={1.5} /></span>}
          <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(transparent 30%, rgba(0,0,0,0.65))' }} />
          <div style={{ position: 'absolute', bottom: 10, right: 12, left: 12 }}>
            <div style={{ fontSize: 16, fontWeight: 800, color: '#fff', lineHeight: 1.25, textShadow: '0 1px 4px rgba(0,0,0,0.4)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title}</div>
            {subtitle && <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.92)', marginTop: 3 }}>{subtitle}</div>}
          </div>
        </div>

        <div style={{ fontSize: 12, fontWeight: 700, color: C.faint, marginBottom: 6 }}>ככה זה ייראה בצ'אט</div>
        <MessagePreview text={text} url={url} />
        {notice && <div style={{ marginTop: 10, fontSize: 12.5, lineHeight: 1.5 }}>{notice}</div>}

        <a ref={firstAction} href={whatsappUrl(full)} target="_blank" rel="noopener noreferrer"
          style={{ marginTop: 16, minHeight: 52, borderRadius: 16, background: C.wa, color: '#fff', fontSize: 16, fontWeight: 800, textDecoration: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, boxShadow: '0 4px 14px rgba(18,140,126,0.25)' }}>
          <MessageCircle size={20} aria-hidden="true" /> שליחה בוואטסאפ
        </a>

        <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
          {canNativeShare && (
            <button type="button" onClick={nativeShare} style={secondaryBtn}>
              <Share2 size={20} color={C.accent} aria-hidden="true" /> אפליקציות נוספות
            </button>
          )}
          <button type="button" onClick={() => copy('link')} style={{ ...secondaryBtn, ...(copied === 'link' ? { borderColor: C.accent, background: C.soft } : {}) }}>
            {copied === 'link' ? <Check size={20} color={C.accent} aria-hidden="true" /> : <Link2 size={20} color={C.accent} aria-hidden="true" />}
            {copied === 'link' ? 'הקישור הועתק' : 'העתקת קישור'}
          </button>
          <button type="button" onClick={() => copy('text')} style={{ ...secondaryBtn, ...(copied === 'text' ? { borderColor: C.accent, background: C.soft } : {}) }}>
            {copied === 'text' ? <Check size={20} color={C.accent} aria-hidden="true" /> : <Copy size={20} color={C.accent} aria-hidden="true" />}
            {copied === 'text' ? 'ההודעה הועתקה' : 'העתקת ההודעה'}
          </button>
        </div>
      </div>
    </>,
    document.body,
  );
}
