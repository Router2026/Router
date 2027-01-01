// What Router understood, before anything is planned: one sentence, the details as chips (what wasn't
// said is marked), what has to be decided, and at most one question. Then "build it".

import { useState } from 'react';
import { CalendarDays, CloudSun, House, ListOrdered, MapPin, Navigation, Pin, Sparkles, TriangleAlert, Users, type LucideIcon } from 'lucide-react';
import type { PlannerOption, UnderstandReply } from '../../api';
import { C } from '../route-builder/ui';

const ICON: Record<UnderstandReply['items'][number]['kind'], LucideIcon> = { area: MapPin, must: Pin, date: CalendarDays, start: Navigation, return: House, people: Users, stops: ListOrdered, wishes: Sparkles };

export default function UnderstandingCard({ reply, busy, onAnswer, onApprove }: Readonly<{
  reply: UnderstandReply; busy: boolean;
  onAnswer: (o: PlannerOption) => void; onApprove: () => void;
}>) {
  const [chosen, setChosen] = useState<string | null>(null);
  const options = (list: PlannerOption[]) => (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
      {list.map(o => (
        <button key={o.value + o.label} type="button" disabled={busy} onClick={() => { setChosen(o.value + o.label); onAnswer(o); }}
          style={{ minHeight: 44, padding: '8px 16px', borderRadius: 999, border: `1.5px solid ${C.accent}`, background: busy && chosen === o.value + o.label ? C.soft : '#fff', color: '#047857', fontSize: 14, fontWeight: 800, cursor: busy ? 'default' : 'pointer', fontFamily: 'inherit', textAlign: 'right' }}>{o.label}</button>
      ))}
    </div>
  );
  return (
    <section aria-label="מה הבנתי" aria-busy={busy} style={{ background: '#fff', borderRadius: 18, boxShadow: '0 4px 20px rgba(15,23,42,0.06)', padding: 18, direction: 'rtl', display: 'grid', gap: 14 }}>
      <div>
        <h2 style={{ margin: '0 0 6px', fontSize: 15, fontWeight: 800, color: '#047857' }}>ככה הבנתי</h2>
        <p role="status" style={{ margin: 0, fontSize: 16, lineHeight: 1.65, color: C.ink }}>{reply.recap}</p>
      </div>
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {reply.items.map(i => {
          const Icon = ICON[i.kind];
          return (
            <li key={i.kind} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 999, fontSize: 13, fontWeight: 700, background: i.assumed ? '#fff' : C.soft, color: i.assumed ? C.muted : '#065f46', border: `1px ${i.assumed ? 'dashed' : 'solid'} ${i.assumed ? '#cbd5e1' : '#a7f3d0'}` }}>
              <Icon size={14} aria-hidden="true" style={{ flexShrink: 0 }} /> {i.text}{i.assumed && <span style={{ fontWeight: 400 }}>(הנחה שלי)</span>}
            </li>
          );
        })}
      </ul>
      {(reply.weather || reply.notice) && (
        <div style={{ display: 'flex', gap: 8, fontSize: 14, lineHeight: 1.6, color: '#334155' }}>
          <CloudSun size={18} color="#0284c7" aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
          <div>{reply.notice && <div>{reply.notice}</div>}{reply.weather && <div>{reply.weather}</div>}</div>
        </div>
      )}
      {reply.issues.map(i => (
        <div key={i.id} role={i.blocking ? 'alert' : undefined} style={{ borderRadius: 14, padding: '12px 14px', background: i.blocking ? '#fffbeb' : '#f8fafc', color: i.blocking ? '#92400e' : '#334155', fontSize: 14, lineHeight: 1.6 }}>
          <div style={{ display: 'flex', gap: 8 }}>{i.blocking && <TriangleAlert size={17} aria-hidden="true" style={{ flexShrink: 0, marginTop: 3 }} />}<span>{i.message}</span></div>
          {options(i.options)}
        </div>
      ))}
      {reply.question && <div><div style={{ fontSize: 15, fontWeight: 800, color: C.ink }}>{reply.question.text}</div>{options(reply.question.options)}</div>}
      {reply.ready && (
        <button type="button" onClick={onApprove} disabled={busy}
          style={{ minHeight: 52, border: 'none', borderRadius: 14, background: busy ? '#94a3b8' : C.accent, color: '#fff', fontSize: 16, fontWeight: 800, cursor: busy ? 'default' : 'pointer', fontFamily: 'inherit' }}>
          נראה טוב, לבנות את היום
        </button>
      )}
    </section>
  );
}
