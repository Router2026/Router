// Asking the agent to update the day as it is now: only the edits are sent, and what the user pinned or
// changed by hand stays. And what the last update changed, with a way back.

import { useState } from 'react';
import { ArrowUpDown, Clock, Hourglass, Minus, Plus, RotateCcw, Sparkles, type LucideIcon } from 'lucide-react';
import type { Revision } from '../../api';
import { C } from '../route-builder/ui';

const card: React.CSSProperties = { background: '#fff', borderRadius: 18, boxShadow: '0 4px 20px rgba(15,23,42,0.06)', padding: 18, direction: 'rtl', display: 'grid', gap: 10 };
const MAX_TEXT = 300;

const HINTS = ['תקצר את היום בשעה', 'תוסיף עצירת קפה', 'תחליף את העצירה השנייה במשהו עם צל'];

export default function ReviseBox({ edited, chat, busy, disabled, error, onRevise, onCancel }: Readonly<{
  /** The user changed something, so there is what to update even with no words. */
  edited: boolean;
  /** The conversation page: the same update, worded as the next sentence in the conversation. */
  chat?: boolean;
  busy: boolean;
  disabled: boolean;
  error: string | null;
  /** Resolves true when the day was updated. */
  onRevise: (instruction: string) => Promise<boolean>;
  onCancel: () => void;
}>) {
  const [text, setText] = useState('');
  const ready = !disabled && !busy && (edited || text.trim() !== '');
  return (
    <section style={card} aria-labelledby="revise-title" aria-busy={busy}>
      <h3 id="revise-title" style={{ margin: 0, fontSize: 15, fontWeight: 800, color: C.ink }}>{chat ? 'רוצה לשנות משהו?' : 'לשפר את המסלול עם הסוכן'}</h3>
      <div style={{ fontSize: 13, color: C.muted, lineHeight: 1.5 }}>{chat ? 'כותבים במשפט אחד, ורק זה משתנה. מה שביקשת ומה שערכת בעצמך נשאר.' : 'הסוכן מעדכן את המסלול הזה ולא בונה חדש. עצירות נעוצות ומה שערכת בעצמך לא ישתנו.'}</div>
      {chat && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {HINTS.map(h => (
            <button key={h} type="button" disabled={busy} onClick={() => setText(h)}
              style={{ minHeight: 36, background: C.soft, color: '#047857', border: '1px solid #a7f3d0', borderRadius: 999, padding: '4px 12px', fontSize: 13, cursor: 'pointer', fontFamily: 'inherit' }}>{h}</button>
          ))}
        </div>
      )}
      <textarea value={text} onChange={e => setText(e.target.value)} maxLength={MAX_TEXT} rows={2} disabled={busy} aria-label="מה לשפר?"
        placeholder={edited ? 'מה לשפר? אפשר גם להשאיר ריק' : 'מה לשפר? למשל: משהו רגוע יותר אחרי הצהריים'}
        style={{ border: `1.5px solid ${C.line}`, borderRadius: 12, padding: '10px 12px', fontSize: 16, fontFamily: 'inherit', color: C.ink, resize: 'vertical' }} />
      {error && <div role="alert" style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 10, padding: '8px 10px', fontSize: 13, color: '#b91c1c', lineHeight: 1.5 }}>{error}</div>}
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" disabled={!ready} onClick={() => { void onRevise(text).then(done => { if (done) setText(''); }); }}
          style={{ flex: 1, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 7, padding: 12, border: 'none', borderRadius: 12, background: ready ? C.accent : C.line, color: ready ? '#fff' : C.muted, fontSize: 15, fontWeight: 800, cursor: ready ? 'pointer' : 'default', fontFamily: 'inherit' }}>
          <Sparkles size={16} aria-hidden="true" /> {busy ? 'מעדכן את המסלול…' : 'עדכון המסלול'}
        </button>
        {busy && (
          <button type="button" onClick={onCancel} style={{ padding: '12px 16px', border: `1.5px solid ${C.line}`, borderRadius: 12, background: '#fff', color: C.muted, fontSize: 14, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>ביטול</button>
        )}
      </div>
    </section>
  );
}

const ICON: Record<Revision['changes'][number]['type'], LucideIcon> = { added: Plus, removed: Minus, time: Clock, duration: Hourglass, order: ArrowUpDown };

export function RevisionSummary({ revision, onUndo }: Readonly<{ revision: Revision; onUndo?: () => void }>) {
  return (
    <section role="status" aria-label="מה השתנה בעדכון" style={{ ...card, background: C.soft, border: '1px solid #a7f3d0' }}>
      <div style={{ fontSize: 14, fontWeight: 700, color: '#065f46', lineHeight: 1.5 }}>{revision.note}</div>
      {revision.changes.length > 0 && (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 8 }}>
          {revision.changes.map((c, i) => {
            const Icon = ICON[c.type];
            // "before → after" reads right to left here, so the arrow points left.
            return (
              <li key={`${c.type}${c.name}${i}`} style={{ display: 'flex', gap: 8, fontSize: 13, lineHeight: 1.5, color: '#334155' }}>
                <Icon size={15} color={C.accent} aria-hidden="true" style={{ flexShrink: 0, marginTop: 3 }} />
                <span><strong style={{ color: C.ink }}>{c.name}</strong> · {c.detail.replaceAll('→', '←')}{c.why && <span style={{ color: C.muted }}> · {c.why}</span>}</span>
              </li>
            );
          })}
        </ul>
      )}
      {onUndo && (
        <button type="button" onClick={onUndo}
          style={{ justifySelf: 'start', display: 'inline-flex', alignItems: 'center', gap: 5, background: 'none', border: 'none', padding: 0, color: '#047857', fontSize: 13, fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit' }}>
          <RotateCcw size={13} aria-hidden="true" /> ביטול העדכון
        </button>
      )}
    </section>
  );
}
