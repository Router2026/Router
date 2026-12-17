// The app's "are you sure?" dialog. Call it with askConfirm() from utils/confirm; this host is
// mounted once in App. Built on <dialog>.showModal(), which gives focus trapping, Esc to cancel
// and an inert page behind it without extra code.

import { useEffect, useRef, useState } from 'react';
import { registerConfirmHost, type ConfirmRequest } from '../utils/confirm';

const font = 'Heebo, sans-serif';
const btn: React.CSSProperties = {
  flex: 1, minHeight: 44, borderRadius: 12, border: 'none', cursor: 'pointer',
  fontFamily: font, fontSize: 15, fontWeight: 700,
};

export function ConfirmHost() {
  const [req, setReq] = useState<ConfirmRequest | null>(null);
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => registerConfirmHost(next => setReq(prev => { prev?.resolve(false); return next; })), []);

  useEffect(() => {
    const d = ref.current;
    if (!req || !d || d.open) return;
    // No showModal (Safari < 15.4, jsdom): open it non-modal rather than leave the caller waiting.
    if (typeof d.showModal === 'function') d.showModal();
    else d.setAttribute('open', '');
  }, [req]);

  const finish = (ok: boolean) => {
    req?.resolve(ok);
    setReq(null);
    if (ref.current?.open) ref.current.close?.();
  };

  if (!req) return null;

  return (
    <dialog
      ref={ref}
      dir="rtl"
      aria-labelledby={req.title ? 'confirm-title' : undefined}
      aria-describedby="confirm-msg"
      onCancel={e => { e.preventDefault(); finish(false); }}
      onClick={e => { if (e.target === e.currentTarget) finish(false); }}
      style={{
        border: 'none', borderRadius: 18, padding: 0, width: 'min(92vw, 380px)', margin: 'auto', // index.css resets every margin to 0, which pins a modal to the top
        boxShadow: '0 20px 50px rgba(15,23,42,0.25)', fontFamily: font, color: '#0f172a',
      }}
    >
      <div style={{ padding: '22px 20px 18px' }}>
        {req.title && <h2 id="confirm-title" style={{ margin: '0 0 8px', fontSize: 18, fontWeight: 800 }}>{req.title}</h2>}
        <p id="confirm-msg" style={{ margin: 0, fontSize: 15, lineHeight: 1.55, color: '#334155', whiteSpace: 'pre-line' }}>{req.message}</p>
        <div style={{ display: 'flex', gap: 10, marginTop: 20 }}>
          <button type="button" autoFocus={!req.danger} onClick={() => finish(true)}
            style={{ ...btn, background: req.danger ? '#dc2626' : '#0d9e6e', color: '#fff' }}>
            {req.confirmText ?? 'אישור'}
          </button>
          <button type="button" autoFocus={req.danger} onClick={() => finish(false)}
            style={{ ...btn, background: '#f1f5f9', color: '#334155' }}>
            {req.cancelText ?? 'ביטול'}
          </button>
        </div>
      </div>
    </dialog>
  );
}
