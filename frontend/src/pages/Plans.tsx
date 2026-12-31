// src/pages/Plans.tsx — my group plans (/plans) and starting a new one (/plans?new=1).

import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, type PlanKind, type PlanSummary } from '../api';
import { C, KINDS, btn, card, formatDay, input, kindMeta, label, primaryBtn, showError, stageLabel } from '../components/plans/ui';
import Glyph from '../components/Glyph';
import LoadError from '../components/LoadError';
import PageSkeleton from '../components/PageSkeleton';

export default function Plans() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const creating = params.get('new') === '1';
  const [plans, setPlans] = useState<PlanSummary[] | null>(null);
  const [failed, setFailed] = useState(false);

  const load = () => { api.plans.list().then(setPlans).catch(() => setFailed(true)); };
  useEffect(load, []);

  const openCreate = (open: boolean) => setParams(p => { if (open) p.set('new', '1'); else p.delete('new'); return p; });

  return (
    <div style={{ background: C.bg, minHeight: '100vh', direction: 'rtl', fontFamily: 'Heebo, sans-serif' }}>
      <div style={{ background: 'linear-gradient(160deg, #7c3aed 0%, #0d9e6e 100%)' }}>
        <div className="wide-on-desktop" style={{ maxWidth: 760, margin: '0 auto', padding: '36px 18px 56px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 12 }}>
          <div>
            <h1 style={{ color: '#fff', fontSize: 24, fontWeight: 800, margin: 0 }}>מתכננים ביחד</h1>
            <p style={{ color: 'rgba(255,255,255,0.88)', fontSize: 13, margin: '4px 0 0', lineHeight: 1.5 }}>
              כולם מוסיפים מקומות לרשימה אחת, עושים לייק, מסמנים מתי מתאים, ובסוף מחליטים.
            </p>
          </div>
          {!creating && (
            <button type="button" onClick={() => openCreate(true)}
              style={{ ...btn, border: 'none', background: '#fff', color: C.purple, minHeight: 42, boxShadow: '0 4px 12px rgba(0,0,0,0.12)', flexShrink: 0 }}>
              + תוכנית חדשה
            </button>
          )}
        </div>
      </div>

      <div className="wide-on-desktop" style={{ maxWidth: 760, margin: '-32px auto 0', padding: '0 14px 110px' }}>
        {creating && <CreatePlan onCancel={() => openCreate(false)} onCreated={id => navigate(`/plans/${id}`)} />}

        {failed && <div style={card}><LoadError message="התוכניות לא נטענו" onRetry={() => { setFailed(false); load(); }} /></div>}
        {!plans && !failed && <PageSkeleton header={false} cards={2} />}

        {plans && plans.length === 0 && !creating && (
          <div style={{ ...card, textAlign: 'center', padding: '32px 20px' }}>
            <div style={{ fontSize: 44 }}><Glyph e="🗺️" /> <Glyph e="🎂" /> <Glyph e="⛺" /></div>
            <h2 style={{ fontSize: 18, fontWeight: 800, color: C.ink, margin: '10px 0 6px' }}>עוד אין תוכניות</h2>
            <p style={{ fontSize: 14, color: C.muted, lineHeight: 1.6, margin: '0 0 16px' }}>
              פותחים תוכנית, שולחים קישור לקבוצה בוואטסאפ, וכולם מתכננים איתכם, גם בלי חשבון.
            </p>
            <button type="button" style={primaryBtn} onClick={() => openCreate(true)}>+ פתיחת תוכנית ראשונה</button>
          </div>
        )}

        {plans && plans.length > 0 && (
          <ul className="cards-2col" style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 10 }}>
            {plans.map(p => {
              const meta = kindMeta(p.kind);
              return (
                <li key={p.id}>
                  <button type="button" onClick={() => navigate(`/plans/${p.id}`)}
                    style={{ ...card, marginBottom: 0, width: '100%', border: 'none', cursor: 'pointer', display: 'flex', gap: 12, alignItems: 'center', fontFamily: 'Heebo, sans-serif' }}>
                    <span aria-hidden="true" style={{ width: 48, height: 48, borderRadius: 14, background: C.purpleSoft, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 24, flexShrink: 0 }}><Glyph e={meta.emoji} /></span>
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <span style={{ display: 'block', fontSize: 16, fontWeight: 800, color: C.ink }}>{p.title}</span>
                      <span style={{ display: 'block', fontSize: 12, color: C.muted, marginTop: 2 }}>
                        {[stageLabel(p.stage), p.chosen_date ? `${formatDay(p.chosen_date)}` : null, `${p.members} משתתפים`, `${p.places} מקומות`].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                    {p.my_role !== 'member' && <span style={{ fontSize: 11, fontWeight: 800, color: C.deep, background: C.soft, borderRadius: 999, padding: '3px 9px' }}>מארגן/ת</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

function CreatePlan({ onCancel, onCreated }: Readonly<{ onCancel: () => void; onCreated: (id: number) => void }>) {
  const [kind, setKind] = useState<PlanKind>('trip');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);

  const create = async () => {
    if (!title.trim() || busy) return;
    setBusy(true);
    try {
      onCreated(await api.plans.create({ title: title.trim(), kind, description: description.trim() || null }));
    } catch (err) {
      showError(err);
      setBusy(false);
    }
  };

  return (
    <section style={card} aria-labelledby="create-title">
      <h2 id="create-title" style={{ margin: '0 0 12px', fontSize: 18, fontWeight: 800, color: C.ink }}>מה מתכננים?</h2>
      <div role="radiogroup" aria-label="סוג התוכנית" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))', gap: 8 }}>
        {KINDS.map(k => (
          <button key={k.kind} type="button" role="radio" aria-checked={kind === k.kind} onClick={() => setKind(k.kind)}
            style={{ border: `2px solid ${kind === k.kind ? C.accent : C.line}`, background: kind === k.kind ? C.soft : '#fff', borderRadius: 14, padding: '10px 8px', cursor: 'pointer', fontFamily: 'Heebo, sans-serif', textAlign: 'right' }}>
            <div style={{ fontSize: 22 }} aria-hidden="true"><Glyph e={k.emoji} /></div>
            <div style={{ fontSize: 14, fontWeight: 800, color: C.ink }}>{k.label}</div>
            <div style={{ fontSize: 11, color: C.muted, lineHeight: 1.4 }}>{k.hint}</div>
          </button>
        ))}
      </div>
      <label htmlFor="new-title" style={{ ...label, marginTop: 14 }}>שם התוכנית</label>
      <input id="new-title" value={title} onChange={e => setTitle(e.target.value)} maxLength={80} autoFocus
        placeholder={kind === 'birthday' ? 'יום הולדת 30 לנועה' : kind === 'camping' ? 'קמפינג בכנרת' : 'טיול סוף שבוע עם החבר׳ה'}
        onKeyDown={e => { if (e.key === 'Enter') void create(); }} style={input} />
      <label htmlFor="new-desc" style={{ ...label, marginTop: 12 }}>כמה מילים (לא חובה)</label>
      <input id="new-desc" value={description} onChange={e => setDescription(e.target.value)} maxLength={500}
        placeholder="למשל: משהו קליל עם מים, חוזרים עד 18:00" style={input} />
      <div style={{ fontSize: 12, color: C.faint, marginTop: 8 }}>נוסיף רשימת “מי מביא מה” לפי סוג התוכנית. אפשר לשנות הכל אחר כך.</div>
      <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
        <button type="button" style={primaryBtn} disabled={!title.trim() || busy} onClick={create}>{busy ? 'פותחים…' : 'פתיחת התוכנית'}</button>
        <button type="button" style={btn} onClick={onCancel}>ביטול</button>
      </div>
    </section>
  );
}
