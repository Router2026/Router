// Inline "מחק" → "למחוק? [כן, מחק] [ביטול]" for things a user wrote (comments, reviews,
// reports, places). Buttons are full touch size; the confirm shows a spinner while it runs.

import { useState } from 'react';
import Spinner from './Spinner';

const base: React.CSSProperties = {
  border: 'none', cursor: 'pointer', fontSize: 13, fontWeight: 700, fontFamily: 'Heebo, sans-serif',
  padding: '8px 14px', borderRadius: 10, minHeight: 36, minWidth: 44,
  display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6,
};

export default function ConfirmDelete({
  label, onConfirm, question = 'למחוק?', triggerText = 'מחק', style, triggerStyle,
}: Readonly<{
  /** What is deleted, for screen readers: "מחק ביקורת". */
  label: string;
  onConfirm: () => Promise<void> | void;
  question?: string;
  triggerText?: string;
  /** Placement; applies in both states. */
  style?: React.CSSProperties;
  /** Look of the "מחק" button only. */
  triggerStyle?: React.CSSProperties;
}>) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);

  if (!asking) {
    return (
      <button type="button" aria-label={label} onClick={() => setAsking(true)}
        style={{ ...base, background: 'none', color: '#ef4444', padding: '6px 10px', ...triggerStyle, ...style }}>
        {triggerText}
      </button>
    );
  }

  const confirm = async () => {
    setBusy(true);
    try { await onConfirm(); } finally { setBusy(false); setAsking(false); }
  };

  return (
    <span role="group" aria-label={label} style={{ display: 'inline-flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', ...style }}>
      <span style={{ fontSize: 13, color: '#64748b' }}>{question}</span>
      <button type="button" onClick={confirm} disabled={busy} aria-busy={busy}
        style={{ ...base, background: '#ef4444', color: '#fff' }}>
        {busy && <Spinner size={12} />} כן, מחק
      </button>
      <button type="button" onClick={() => setAsking(false)} disabled={busy}
        style={{ ...base, background: '#f1f5f9', color: '#475569' }}>
        ביטול
      </button>
    </span>
  );
}
