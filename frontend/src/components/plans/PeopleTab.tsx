// Who's coming: my RSVP and how many I bring, the member list, and (organizers) roles and removal.

import { useState } from 'react';
import { api, type PlanMember, type PlanState, type Rsvp } from '../../api';
import { C, btn, card, chip, input, linkBtn, roleLabel } from './ui';
import { Avatar } from './Avatar';
import type { Act } from './types';
import { askConfirm } from '../../utils/confirm';

const RSVP: { value: Rsvp; label: string; color: string }[] = [
  { value: 'yes', label: 'מגיע/ה', color: C.accent },
  { value: 'maybe', label: 'אולי', color: C.amber },
  { value: 'no', label: 'לא הפעם', color: C.muted },
];
const rsvpText = (m: PlanMember) =>
  m.rsvp === 'yes' ? `מגיע/ה${m.plus_count ? ` +${m.plus_count}` : ''}` : m.rsvp === 'maybe' ? 'אולי' : m.rsvp === 'no' ? 'לא מגיע/ה' : 'עוד לא ענה/תה';

export default function PeopleTab({ state, act, busy, onLeft }: Readonly<{ state: PlanState; act: Act; busy: string | null; onLeft: () => void }>) {
  const { plan, me } = state;
  const self = state.members.find(m => m.id === me.member_id);
  const [name, setName] = useState('');
  const [editingName, setEditingName] = useState(false);
  const counts = {
    yes: state.members.filter(m => m.rsvp === 'yes').length,
    maybe: state.members.filter(m => m.rsvp === 'maybe').length,
    none: state.members.filter(m => !m.rsvp).length,
  };

  const canRemove = (m: PlanMember) =>
    m.id !== me.member_id && m.role !== 'owner' && (me.role === 'owner' || (me.role === 'co' && m.role === 'member'));

  return (
    <>
      {self && (
        <section style={card} aria-labelledby="my-rsvp">
          <h3 id="my-rsvp" style={{ margin: '0 0 10px', fontSize: 16, fontWeight: 800, color: C.ink }}>אני...</h3>
          <div role="group" aria-label="האם אני מגיע/ה" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {RSVP.map(r => (
              <button key={r.value} type="button" aria-pressed={self.rsvp === r.value} disabled={busy === 'rsvp'}
                style={chip(self.rsvp === r.value, r.color)}
                onClick={() => act('rsvp', () => api.plans.updateMe(plan.id, { rsvp: self.rsvp === r.value ? null : r.value }))}>
                {r.label}
              </button>
            ))}
          </div>
          {self.rsvp === 'yes' && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 12 }}>
              <span style={{ fontSize: 13, color: '#334155', fontWeight: 700 }}>מביא/ה איתי עוד</span>
              <button type="button" style={btn} aria-label="פחות" disabled={self.plus_count <= 0 || busy === 'plus'}
                onClick={() => act('plus', () => api.plans.updateMe(plan.id, { plus_count: self.plus_count - 1 }))}>−</button>
              <span style={{ fontSize: 16, fontWeight: 800, minWidth: 20, textAlign: 'center' }} aria-live="polite">{self.plus_count}</span>
              <button type="button" style={btn} aria-label="יותר" disabled={self.plus_count >= 20 || busy === 'plus'}
                onClick={() => act('plus', () => api.plans.updateMe(plan.id, { plus_count: self.plus_count + 1 }))}>+</button>
            </div>
          )}
          {me.is_guest && (
            editingName ? (
              <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                <input value={name} onChange={e => setName(e.target.value)} maxLength={40} aria-label="השם שלי" style={{ ...input, flex: 1 }} />
                <button type="button" style={btn} disabled={name.trim().length < 2}
                  onClick={() => act('name', () => api.plans.updateMe(plan.id, { guest_name: name.trim() }), { done: () => setEditingName(false) })}>שמירה</button>
              </div>
            ) : (
              <button type="button" style={{ ...linkBtn, marginTop: 10 }} onClick={() => { setName(self.name); setEditingName(true); }}>
                מופיע/ה בתור “{self.name}” · שינוי שם
              </button>
            )
          )}
        </section>
      )}

      <section style={card} aria-labelledby="people-title">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
          <h3 id="people-title" style={{ margin: 0, fontSize: 16, fontWeight: 800, color: C.ink }}>מי בתוכנית ({state.members.length})</h3>
          <span style={{ fontSize: 12, color: C.muted }}>{state.going} מגיעים · {counts.maybe} אולי · {counts.none} לא ענו</span>
        </div>
        <ul style={{ listStyle: 'none', padding: 0, margin: '8px 0 0' }}>
          {state.members.map(m => (
            <li key={m.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 0', borderTop: '1px solid #f1f5f9' }}>
              <Avatar member={m} size={36} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 800, color: C.ink }}>
                  {m.name}{m.id === me.member_id ? ' (אני)' : ''}
                  {roleLabel(m) && <span style={{ fontSize: 11, fontWeight: 700, color: m.is_guest ? C.muted : C.deep, marginInlineStart: 6 }}>{roleLabel(m)}</span>}
                </div>
                <div style={{ fontSize: 12, color: m.rsvp === 'yes' ? C.accent : C.muted }}>{rsvpText(m)}</div>
              </div>
              {me.role === 'owner' && m.role !== 'owner' && !m.is_guest && (
                <button type="button" style={{ ...linkBtn, color: C.deep }} disabled={busy === `role${m.id}`}
                  onClick={() => act(`role${m.id}`, () => api.plans.setRole(plan.id, m.id, m.role === 'co' ? 'member' : 'co'))}>
                  {m.role === 'co' ? 'הסרת מארגן/ת' : 'מארגן/ת שותף/ה'}
                </button>
              )}
              {canRemove(m) && (
                <button type="button" style={{ ...linkBtn, color: C.red }} aria-label={`הסרת ${m.name}`} disabled={busy === `rm${m.id}`}
                  onClick={async () => { if (await askConfirm({ message: `להסיר את ${m.name} מהתוכנית?`, confirmText: 'הסרה', danger: true })) act(`rm${m.id}`, () => api.plans.removeMember(plan.id, m.id)); }}>הסרה</button>
              )}
            </li>
          ))}
        </ul>
      </section>

      {me.role !== 'owner' && (
        <div style={{ textAlign: 'center' }}>
          <button type="button" style={linkBtn}
            onClick={async () => { if (await askConfirm({ message: 'לצאת מהתוכנית?', confirmText: 'יציאה' })) act('leave', () => api.plans.leave(plan.id), { done: onLeft }); }}>
            יציאה מהתוכנית
          </button>
        </div>
      )}
    </>
  );
}
