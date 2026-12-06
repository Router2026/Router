// When: organizers offer days, everyone answers yes or maybe, organizers set the date.

import { useState } from 'react';
import { api, type PlanState } from '../../api';
import { C, btn, card, chip, formatDay, input, label, linkBtn, primaryBtn } from './ui';
import { AvatarStack } from './Avatar';
import type { Act } from './types';
import Glyph from '../Glyph';
import DateField from '../DateField';

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export default function DatesTab({ state, act, busy }: Readonly<{ state: PlanState; act: Act; busy: string | null }>) {
  const { plan, me } = state;
  const organizer = me.role !== 'member';
  const open = plan.stage !== 'closed';
  const [day, setDay] = useState('');
  const byId = new Map(state.members.map(m => [m.id, m]));
  const people = (ids: number[]) => ids.map(id => byId.get(id)).filter(Boolean) as NonNullable<ReturnType<typeof byId.get>>[];
  const best = Math.max(0, ...state.dates.map(d => d.yes.length));

  return (
    <>
      {plan.chosen_date && (
        <div style={{ ...card, background: C.soft, display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ fontSize: 26 }} aria-hidden="true"><Glyph e="📅" /></span>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 12, color: C.deep, fontWeight: 700 }}>התאריך נקבע</div>
            <div style={{ fontSize: 17, fontWeight: 800, color: C.deep }}>{formatDay(plan.chosen_date, true)}</div>
          </div>
          {organizer && open && (
            <button type="button" style={linkBtn} onClick={() => act('unset', () => api.plans.update(plan.id, { chosen_date: null }))}>ביטול</button>
          )}
        </div>
      )}

      {organizer && open && (
        <section style={card}>
          <label htmlFor="new-day" style={label}>להציע יום</label>
          <div style={{ display: 'flex', gap: 8 }}>
            <DateField id="new-day" min={today()} value={day} onChange={setDay} style={{ ...input, flex: 1, boxSizing: 'border-box' }} />
            <button type="button" style={primaryBtn} disabled={!day || busy === 'addDate'}
              onClick={() => act('addDate', () => api.plans.addDate(plan.id, day), { done: () => setDay('') })}>הוספה</button>
          </div>
          <div style={{ fontSize: 12, color: C.faint, marginTop: 6 }}>הציעו כמה ימים, וכולם יסמנו מתי מתאים להם.</div>
        </section>
      )}

      <section style={card} aria-labelledby="dates-title">
        <h3 id="dates-title" style={{ margin: 0, fontSize: 16, fontWeight: 800, color: C.ink }}>מתי מתאים?</h3>
        {state.dates.length === 0 ? (
          <div style={{ fontSize: 13, color: C.faint, marginTop: 10 }}>
            {organizer ? 'עוד לא הוצעו ימים. הוסיפו יום למעלה.' : 'המארגנים עוד לא הציעו ימים.'}
          </div>
        ) : (
          <ul style={{ listStyle: 'none', padding: 0, margin: '8px 0 0' }}>
            {state.dates.map(d => {
              const top = best > 0 && d.yes.length === best;
              const isChosen = plan.chosen_date === d.day;
              return (
                <li key={d.id} style={{ padding: '12px 0', borderTop: '1px solid #f1f5f9' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <div style={{ flex: 1, minWidth: 120 }}>
                      <div style={{ fontSize: 15, fontWeight: 800, color: C.ink }}>
                        {formatDay(d.day)} {top && !isChosen && <span title="הכי הרבה מתאים" aria-label="הכי הרבה מתאים"><Glyph e="⭐" /></span>}
                        {isChosen && <span style={{ fontSize: 11, color: '#fff', background: C.accent, borderRadius: 999, padding: '1px 8px', marginInlineStart: 6 }}>נקבע</span>}
                      </div>
                      <div style={{ fontSize: 12, color: C.muted, marginTop: 2 }}>{d.yes.length} מתאים · {d.maybe.length} אולי</div>
                    </div>
                    <div role="group" aria-label={`התשובה שלי ל${formatDay(d.day)}`} style={{ display: 'flex', gap: 6 }}>
                      <button type="button" disabled={!open || busy === `y${d.id}`} aria-pressed={d.my_answer === 'yes'} style={chip(d.my_answer === 'yes')}
                        onClick={() => act(`y${d.id}`, () => api.plans.voteDate(plan.id, d.id, d.my_answer === 'yes' ? null : 'yes'))}>מתאים</button>
                      <button type="button" disabled={!open || busy === `m${d.id}`} aria-pressed={d.my_answer === 'maybe'} style={chip(d.my_answer === 'maybe', C.amber)}
                        onClick={() => act(`m${d.id}`, () => api.plans.voteDate(plan.id, d.id, d.my_answer === 'maybe' ? null : 'maybe'))}>אולי</button>
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 8, flexWrap: 'wrap' }}>
                    <AvatarStack members={people(d.yes)} max={6} size={22} />
                    {organizer && open && !isChosen && (
                      <button type="button" style={{ ...btn, minHeight: 30, padding: '3px 10px', fontSize: 12, color: C.accent, borderColor: C.accent }}
                        onClick={() => act(`set${d.id}`, () => api.plans.update(plan.id, { chosen_date: d.day }), { success: 'התאריך נקבע' })}>לקבוע את היום הזה</button>
                    )}
                    {organizer && open && (
                      <button type="button" style={{ ...linkBtn, color: C.red }} onClick={() => act(`dd${d.id}`, () => api.plans.deleteDate(plan.id, d.id))}>הסרה</button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </>
  );
}
