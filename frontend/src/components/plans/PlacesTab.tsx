// The shared list of places, like a collaborative playlist: everyone adds places (from the
// app's locations or free text) and likes the others'. Organizers mark places in or out.

import { useEffect, useRef, useState } from 'react';
import { api, type PlanPlace, type PlanState, type POI } from '../../api';
import { C, btn, card, chip, input, label, linkBtn, primaryBtn } from './ui';
import { AvatarStack } from './Avatar';
import type { Act } from './types';

export default function PlacesTab({ state, act, busy }: Readonly<{ state: PlanState; act: Act; busy: string | null }>) {
  const { plan, me } = state;
  const organizer = me.role !== 'member';
  const canAdd = plan.stage === 'collecting' || (plan.stage === 'deciding' && organizer);
  const canLike = plan.stage !== 'closed';
  const canDecide = organizer && plan.stage !== 'closed';

  const [query, setQuery] = useState('');
  const [note, setNote] = useState('');
  const [results, setResults] = useState<POI[]>([]);
  const [showDropped, setShowDropped] = useState(false);
  const seq = useRef(0);

  useEffect(() => {
    const q = query.trim();
    const mySeq = ++seq.current;
    const t = setTimeout(() => {
      if (q.length < 2) { if (mySeq === seq.current) setResults([]); return; }
      api.locations.list({ search: q, limit: 6 })
        .then(r => { if (mySeq === seq.current) setResults(r); })
        .catch(() => {});
    }, 300);
    return () => clearTimeout(t);
  }, [query]);

  const onList = new Set(state.places.map(p => p.location_id).filter(Boolean) as number[]);
  const byId = new Map(state.members.map(m => [m.id, m]));
  const clear = () => { setQuery(''); setNote(''); setResults([]); };
  const add = (place: { location_id?: number; custom_name?: string }) =>
    act('add', () => api.plans.addPlace(plan.id, { ...place, note: note.trim() || undefined }), { done: clear, success: 'נוסף לרשימה' });

  const chosen = state.places.filter(p => p.status === 'chosen');
  const open = state.places.filter(p => p.status === 'open');
  const dropped = state.places.filter(p => p.status === 'dropped');

  const row = (p: PlanPlace) => {
    const adder = p.added_by ? byId.get(p.added_by) : undefined;
    const likers = p.liked_by.map(id => byId.get(id)).filter(Boolean) as NonNullable<ReturnType<typeof byId.get>>[];
    const mine = p.added_by === me.member_id;
    return (
      <li key={p.id} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '10px 0', borderTop: '1px solid #f1f5f9', opacity: p.status === 'dropped' ? 0.6 : 1 }}>
        {p.main_image
          ? <img src={p.main_image} alt="" loading="lazy" style={{ width: 52, height: 52, borderRadius: 12, objectFit: 'cover', flexShrink: 0 }} />
          : <span aria-hidden="true" style={{ width: 52, height: 52, borderRadius: 12, background: p.location_id ? C.soft : C.purpleSoft, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, fontSize: 22 }}>{p.location_id ? '📍' : '💡'}</span>}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 15, fontWeight: 800, color: C.ink, display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
            {p.location_id
              ? <a href={`/POIDetail?id=${p.location_id}`} style={{ color: 'inherit', textDecoration: 'none' }}>{p.name}</a>
              : p.name}
            {p.status === 'chosen' && <span style={{ fontSize: 11, fontWeight: 800, color: '#fff', background: C.accent, borderRadius: 999, padding: '1px 8px' }}>נבחר</span>}
          </div>
          <div style={{ fontSize: 12, color: C.muted, marginTop: 2 }}>
            {[p.region, adder ? `הוסיף/ה: ${adder.name}` : null].filter(Boolean).join(' · ')}
          </div>
          {p.note && <div style={{ fontSize: 12, color: '#334155', marginTop: 3, background: C.bg, borderRadius: 8, padding: '3px 8px', display: 'inline-block' }}>“{p.note}”</div>}
          {(canDecide || (mine && plan.stage === 'collecting')) && (
            <div style={{ display: 'flex', gap: 10, marginTop: 6, flexWrap: 'wrap' }}>
              {canDecide && p.status !== 'chosen' && (
                <button type="button" style={{ ...linkBtn, color: C.accent, fontWeight: 800 }} disabled={busy === `c${p.id}`}
                  onClick={() => act(`c${p.id}`, () => api.plans.placeAction(plan.id, p.id, 'choose'))}>✓ נכנס לתוכנית</button>
              )}
              {canDecide && p.status !== 'dropped' && (
                <button type="button" style={linkBtn} disabled={busy === `x${p.id}`}
                  onClick={() => act(`x${p.id}`, () => api.plans.placeAction(plan.id, p.id, 'drop'))}>✕ לא נכנס</button>
              )}
              {canDecide && p.status !== 'open' && (
                <button type="button" style={linkBtn} disabled={busy === `o${p.id}`}
                  onClick={() => act(`o${p.id}`, () => api.plans.placeAction(plan.id, p.id, 'reopen'))}>↺ להחזיר להצעות</button>
              )}
              {(organizer || mine) && (
                <button type="button" style={{ ...linkBtn, color: C.red }} disabled={busy === `r${p.id}`}
                  onClick={() => act(`r${p.id}`, () => api.plans.deletePlace(plan.id, p.id))}>מחיקה</button>
              )}
            </div>
          )}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, flexShrink: 0 }}>
          <button type="button" aria-pressed={p.liked} disabled={!canLike || busy === `l${p.id}`}
            title={canLike ? (p.liked ? 'ביטול הלייק' : 'לייק') : 'התוכנית סגורה'}
            onClick={() => act(`l${p.id}`, () => api.plans.placeAction(plan.id, p.id, 'like'))}
            style={{ ...btn, minWidth: 58, ...(p.liked ? { background: '#fff1f2', borderColor: '#fb7185', color: '#e11d48' } : {}) }}>
            {p.liked ? '❤️' : '🤍'} {p.likes}
          </button>
          <AvatarStack members={likers} max={3} size={18} />
        </div>
      </li>
    );
  };

  return (
    <>
      {canAdd ? (
        <section style={card} aria-labelledby="add-place">
          <label id="add-place" htmlFor="place-search" style={label}>להוסיף מקום לרשימה</label>
          <input id="place-search" type="search" value={query} onChange={e => setQuery(e.target.value)}
            placeholder="חפשו מקום, או כתבו רעיון משלכם" style={input} maxLength={80} />
          {query.trim().length >= 2 && (
            <>
              <input value={note} onChange={e => setNote(e.target.value)} placeholder="הערה (לא חובה): למה כדאי?" maxLength={200}
                aria-label="הערה למקום" style={{ ...input, marginTop: 8, minHeight: 38, fontSize: 13 }} />
              <ul style={{ listStyle: 'none', padding: 0, margin: '6px 0 0' }}>
                {results.map(r => {
                  const id = Number(r.id);
                  const taken = onList.has(id);
                  return (
                    <li key={r.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 0', borderBottom: '1px solid #f1f5f9' }}>
                      <span style={{ flex: 1, fontSize: 14, fontWeight: 700, color: C.ink }}>{r.name}<span style={{ color: C.faint, fontWeight: 500, fontSize: 12 }}> · {r.region}</span></span>
                      <button type="button" disabled={taken || busy === 'add'} onClick={() => add({ location_id: id })}
                        style={{ ...btn, color: C.accent, borderColor: C.accent }}>{taken ? 'ברשימה' : '+ הוספה'}</button>
                    </li>
                  );
                })}
                <li style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 0' }}>
                  <span style={{ flex: 1, fontSize: 13, color: C.muted }}>💡 להוסיף בתור רעיון: “{query.trim()}”</span>
                  <button type="button" disabled={busy === 'add'} onClick={() => add({ custom_name: query.trim() })} style={btn}>+ רעיון</button>
                </li>
              </ul>
            </>
          )}
        </section>
      ) : (
        <div style={{ ...card, background: C.amberSoft, color: C.amber, fontSize: 13, fontWeight: 700 }}>
          {plan.stage === 'closed' ? 'התוכנית סגורה. אפשר רק לצפות.' : 'המארגנים בוחרים עכשיו מה נכנס. עדיין אפשר לעשות לייק.'}
        </div>
      )}

      {chosen.length > 0 && (
        <section style={card} aria-labelledby="chosen-title">
          <h3 id="chosen-title" style={{ margin: 0, fontSize: 16, fontWeight: 900, color: C.deep }}>✓ נכנסו לתוכנית ({chosen.length})</h3>
          <ul style={{ listStyle: 'none', padding: 0, margin: '6px 0 0' }}>{chosen.map(row)}</ul>
        </section>
      )}

      <section style={card} aria-labelledby="open-title">
        <h3 id="open-title" style={{ margin: 0, fontSize: 16, fontWeight: 900, color: C.ink }}>
          {chosen.length ? 'עוד הצעות' : 'הרשימה המשותפת'} ({open.length})
        </h3>
        <div style={{ fontSize: 12, color: C.faint, marginTop: 2 }}>מסודר לפי לייקים</div>
        {open.length === 0
          ? <div style={{ fontSize: 13, color: C.faint, marginTop: 10 }}>{canAdd ? 'הרשימה ריקה. תהיו הראשונים להוסיף מקום.' : 'אין הצעות פתוחות.'}</div>
          : <ul style={{ listStyle: 'none', padding: 0, margin: '6px 0 0' }}>{open.map(row)}</ul>}
      </section>

      {dropped.length > 0 && (
        <div style={{ textAlign: 'center', marginBottom: 14 }}>
          <button type="button" style={chip(showDropped, C.muted)} onClick={() => setShowDropped(v => !v)} aria-expanded={showDropped}>
            {showDropped ? 'הסתרת' : 'הצגת'} מה שלא נכנס ({dropped.length})
          </button>
          {showDropped && (
            <section style={{ ...card, marginTop: 10 }}>
              <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>{dropped.map(row)}</ul>
            </section>
          )}
        </div>
      )}

      {canAdd && open.length === 0 && chosen.length === 0 && (
        <div style={{ textAlign: 'center' }}>
          <button type="button" style={primaryBtn} onClick={() => document.getElementById('place-search')?.focus()}>+ להוסיף את המקום הראשון</button>
        </div>
      )}
    </>
  );
}
