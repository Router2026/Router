// Who brings what: anyone adds an item, takes a free one, and marks theirs done.

import { useState } from 'react';
import { api, type PlanItem, type PlanState } from '../../api';
import { C, btn, card, input, linkBtn, primaryBtn } from './ui';
import { Avatar } from './Avatar';
import type { Act } from './types';

export default function ItemsTab({ state, act, busy }: Readonly<{ state: PlanState; act: Act; busy: string | null }>) {
  const { plan, me } = state;
  const organizer = me.role !== 'member';
  const [title, setTitle] = useState('');
  const byId = new Map(state.members.map(m => [m.id, m]));
  const free = state.items.filter(i => i.assignee_id === null).length;
  const doneCount = state.items.filter(i => i.done).length;

  const add = () => act('addItem', () => api.plans.addItem(plan.id, title.trim()), { done: () => setTitle('') });

  const row = (i: PlanItem) => {
    const who = i.assignee_id ? byId.get(i.assignee_id) : undefined;
    const mine = i.assignee_id === me.member_id;
    const canToggle = mine || organizer || (i.assignee_id === null && i.created_by === me.member_id);
    const canDelete = organizer || i.created_by === me.member_id;
    return (
      <li key={i.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 0', borderTop: '1px solid #f1f5f9' }}>
        <input type="checkbox" checked={i.done} disabled={!canToggle || busy === `d${i.id}`} aria-label={`${i.title} מוכן`}
          onChange={() => act(`d${i.id}`, () => api.plans.changeItem(plan.id, i.id, i.done ? 'undone' : 'done'))}
          style={{ width: 20, height: 20, accentColor: C.accent, flexShrink: 0 }} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 14, fontWeight: 800, color: i.done ? C.faint : C.ink, textDecoration: i.done ? 'line-through' : 'none' }}>{i.title}</div>
          {canDelete && (
            <button type="button" style={{ ...linkBtn, fontSize: 11 }} onClick={() => act(`x${i.id}`, () => api.plans.deleteItem(plan.id, i.id))}>מחיקה</button>
          )}
        </div>
        {who ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Avatar member={who} size={24} />
            <span style={{ fontSize: 12, fontWeight: 700, color: mine ? C.accent : C.muted }}>{mine ? 'אני' : who.name}</span>
            {(mine || organizer) && (
              <button type="button" style={linkBtn} aria-label="לשחרר" title="לשחרר" disabled={busy === `u${i.id}`}
                onClick={() => act(`u${i.id}`, () => api.plans.changeItem(plan.id, i.id, 'unclaim'))}>✕</button>
            )}
          </div>
        ) : (
          <button type="button" style={{ ...btn, color: C.accent, borderColor: C.accent }} disabled={busy === `c${i.id}`}
            onClick={() => act(`c${i.id}`, () => api.plans.changeItem(plan.id, i.id, 'claim'))}>אני מביא/ה</button>
        )}
      </li>
    );
  };

  return (
    <>
      <section style={card}>
        <div style={{ display: 'flex', gap: 8 }}>
          <input value={title} onChange={e => setTitle(e.target.value)} maxLength={80} placeholder="מה צריך להביא? למשל: מחצלת"
            aria-label="פריט חדש" style={{ ...input, flex: 1 }}
            onKeyDown={e => { if (e.key === 'Enter' && title.trim()) add(); }} />
          <button type="button" style={primaryBtn} disabled={!title.trim() || busy === 'addItem'} onClick={add}>הוספה</button>
        </div>
      </section>

      <section style={card} aria-labelledby="items-title">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
          <h3 id="items-title" style={{ margin: 0, fontSize: 16, fontWeight: 900, color: C.ink }}>מי מביא מה</h3>
          {state.items.length > 0 && <span style={{ fontSize: 12, color: free ? C.amber : C.accent, fontWeight: 700 }}>
            {free ? `${free} עוד בלי מישהו` : 'הכל מחולק 🎉'} · {doneCount}/{state.items.length} מוכן
          </span>}
        </div>
        {state.items.length === 0
          ? <div style={{ fontSize: 13, color: C.faint, marginTop: 10 }}>הרשימה ריקה. הוסיפו את מה שצריך להביא.</div>
          : <ul style={{ listStyle: 'none', padding: 0, margin: '6px 0 0' }}>{state.items.map(row)}</ul>}
      </section>
    </>
  );
}
