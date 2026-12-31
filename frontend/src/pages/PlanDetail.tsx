// src/pages/PlanDetail.tsx — one group plan (/plans/:id). Open to members: signed in, or guests
// who joined from the WhatsApp link with just a name (their token is on this device).
// Tabs: the shared list of places, when, who's coming, who brings what. Refreshes while open.

import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { api, type PlanGroupType, type PlanStage, type PlanState, type Region } from '../api';
import { useAuth } from '../context/AuthContext';
import PlacesTab from '../components/plans/PlacesTab';
import DatesTab from '../components/plans/DatesTab';
import PeopleTab from '../components/plans/PeopleTab';
import ItemsTab from '../components/plans/ItemsTab';
import PlanRouteCard from '../components/plans/PlanRouteCard';
import type { Act } from '../components/plans/types';
import { C, GROUP_TYPES, STAGES, btn, card, chip, formatDay, input, kindMeta, label, linkBtn, primaryBtn, showError } from '../components/plans/ui';
import { AvatarStack } from '../components/plans/Avatar';
import Glyph from '../components/Glyph';
import { askConfirm } from '../utils/confirm';
import LoadError from '../components/LoadError';
import PageSkeleton from '../components/PageSkeleton';
import { isMissing } from '../utils/loadError';

const REFRESH_MS = 15_000;

const TABS = [
  { id: 'places', label: 'מקומות', icon: '📍' },
  { id: 'dates', label: 'מתי', icon: '📅' },
  { id: 'people', label: 'מי מגיע', icon: '🙋' },
  { id: 'items', label: 'מה מביאים', icon: '🎒' },
] as const;
type Tab = (typeof TABS)[number]['id'];

const joinUrl = (token: string) => `${globalThis.location.origin}/join/${token}`;
const whatsappUrl = (title: string, url: string) =>
  `https://wa.me/?text=${encodeURIComponent(`מתכננים ביחד: "${title}"\nתוסיפו מקומות, תעשו לייק ותגידו אם אתם באים\n${url}`)}`;

export default function PlanDetail() {
  const { id = '' } = useParams();
  const planId = Number(id);
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = (TABS.some(t => t.id === params.get('tab')) ? params.get('tab') : 'places') as Tab;
  const { user, isGuest } = useAuth();
  const signedIn = !!user && !isGuest;

  const [state, setState] = useState<PlanState | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'missing' | 'failed'>('loading');
  const [busy, setBusy] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);

  const load = useCallback(async () => {
    if (!Number.isSafeInteger(planId) || planId <= 0) { setStatus('missing'); return; }
    try {
      setState(await api.plans.get(planId));
      setStatus('ready');
    } catch (err) {
      // 401/404: not a member (or the plan is gone). Keep showing the last state on a network blip.
      if (isMissing(err)) setStatus('missing');
      else setStatus(s => (s === 'loading' ? 'failed' : s));
    }
  }, [planId]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const tick = () => { if (document.visibilityState === 'visible') void load(); };
    const t = setInterval(tick, REFRESH_MS);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', tick); };
  }, [load]);

  const act: Act = async (key, fn, opts) => {
    setBusy(key);
    try {
      await fn();
      opts?.done?.();
      if (opts?.success) toast.success(opts.success);
      await load();
      return true;
    } catch (err) {
      showError(err);
      void load();
      return false;
    } finally {
      setBusy(null);
    }
  };

  if (status === 'loading') {
    return <PageSkeleton />;
  }
  if (status === 'failed') {
    return <LoadError page message="התוכנית לא נטענה" onRetry={() => { setStatus('loading'); void load(); }} />;
  }
  if (status === 'missing' || !state) {
    return (
      <div style={{ padding: '60px 20px', textAlign: 'center', direction: 'rtl', fontFamily: 'Heebo, sans-serif' }}>
        <div style={{ fontSize: 42 }}><Glyph e="🔒" /></div>
        <h1 style={{ fontSize: 20, fontWeight: 800, color: C.ink, margin: '8px 0' }}>התוכנית לא נמצאה</h1>
        <p style={{ fontSize: 14, color: C.muted, lineHeight: 1.6, maxWidth: 360, margin: '0 auto 16px' }}>
          אולי היא נמחקה, או שעוד לא הצטרפתם. בקשו מהמארגנים את קישור ההזמנה.
        </p>
        <button type="button" style={primaryBtn} onClick={() => navigate(signedIn ? '/plans' : '/')}>{signedIn ? 'לתוכניות שלי' : 'לדף הבית'}</button>
      </div>
    );
  }

  const { plan, me } = state;
  const organizer = me.role !== 'member';
  const meta = kindMeta(plan.kind);
  const stageIdx = STAGES.findIndex(s => s.stage === plan.stage);
  const chosenCount = state.places.filter(p => p.status === 'chosen').length;
  const setStage = (stage: PlanStage) => act('stage', () => api.plans.update(plan.id, { stage }));
  const setTab = (t: Tab) => setParams(p => { p.set('tab', t); return p; }, { replace: true });

  return (
    <div style={{ background: C.bg, minHeight: '100vh', direction: 'rtl', fontFamily: 'Heebo, sans-serif' }}>
      {/* Header */}
      <div style={{ background: 'linear-gradient(160deg, #0d9e6e 0%, #0bba7e 100%)' }}>
        <div className="wide-on-desktop" style={{ maxWidth: 760, margin: '0 auto', padding: '28px 18px 52px' }}>
          {signedIn && (
            <button type="button" onClick={() => navigate('/plans')} style={{ ...linkBtn, color: 'rgba(255,255,255,0.9)', fontSize: 13, marginBottom: 10 }}>→ התוכניות שלי</button>
          )}
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
            <span style={{ fontSize: 34, lineHeight: 1 }} aria-hidden="true"><Glyph e={meta.emoji} /></span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <h1 style={{ color: '#fff', fontSize: 23, fontWeight: 800, margin: 0, lineHeight: 1.25 }}>{plan.title}</h1>
              <div style={{ color: 'rgba(255,255,255,0.9)', fontSize: 13, marginTop: 4 }}>
                {[meta.label, plan.region, plan.chosen_date ? `${formatDay(plan.chosen_date)}` : null, `${state.going} מגיעים`].filter(Boolean).join(' · ')}
              </div>
              {plan.description && <p style={{ color: 'rgba(255,255,255,0.92)', fontSize: 13, margin: '8px 0 0', lineHeight: 1.5 }}>{plan.description}</p>}
            </div>
            <AvatarStack members={state.members} max={4} size={30} />
          </div>
        </div>
      </div>

      <div className="wide-on-desktop" style={{ maxWidth: 760, margin: '-36px auto 0', padding: '0 14px 110px' }}>
        {/* Stage */}
        <section style={card} aria-label="שלב התוכנית">
          <ol style={{ display: 'flex', gap: 6, listStyle: 'none', padding: 0, margin: 0 }}>
            {STAGES.map((s, i) => (
              <li key={s.stage} aria-current={i === stageIdx ? 'step' : undefined}
                style={{ flex: 1, textAlign: 'center', padding: '8px 4px', borderRadius: 12, fontSize: 12, fontWeight: 800,
                  background: i === stageIdx ? C.accent : i < stageIdx ? C.soft : C.bg, color: i === stageIdx ? '#fff' : i < stageIdx ? C.deep : C.faint }}>
                {i < stageIdx ? '✓ ' : ''}{s.label}
              </li>
            ))}
          </ol>
          <div style={{ fontSize: 12, color: C.muted, marginTop: 8 }}>{STAGES[stageIdx]?.hint}</div>
          {organizer && (
            <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
              {plan.stage === 'collecting' && <button type="button" style={primaryBtn} disabled={busy === 'stage'} onClick={() => setStage('deciding')}>עוברים להחלטה ←</button>}
              {plan.stage === 'deciding' && (
                <>
                  <button type="button" style={primaryBtn} disabled={busy === 'stage'}
                    onClick={async () => {
                      if (!chosenCount && !(await askConfirm({ message: 'עוד לא נבחרו מקומות. לסגור בכל זאת?', confirmText: 'סגירה' }))) return;
                      void setStage('closed');
                    }}>סוגרים את התוכנית ✓</button>
                  <button type="button" style={btn} disabled={busy === 'stage'} onClick={() => setStage('collecting')}>חזרה לאיסוף</button>
                </>
              )}
              {plan.stage === 'closed' && <button type="button" style={btn} disabled={busy === 'stage'} onClick={() => setStage('deciding')}>לפתוח מחדש</button>}
            </div>
          )}
        </section>

        <PlanRouteCard state={state} reload={load} />

        {organizer && <InviteBox state={state} act={act} busy={busy} />}

        {organizer && (
          <div style={{ marginBottom: 12 }}>
            <button type="button" style={linkBtn} aria-expanded={showSettings} onClick={() => setShowSettings(v => !v)}>
              <Glyph e="⚙️" /> {showSettings ? 'סגירת ההגדרות' : 'הגדרות התוכנית'}
            </button>
            {showSettings && <Settings state={state} act={act} busy={busy} onDeleted={() => navigate('/plans', { replace: true })} />}
          </div>
        )}

        {/* Tabs */}
        <div role="tablist" aria-label="חלקי התוכנית"
          style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6, background: '#fff', borderRadius: 16, padding: 5, marginBottom: 14, boxShadow: '0 2px 12px rgba(0,0,0,0.06)', position: 'sticky', top: 8, zIndex: 5 }}>
          {TABS.map(t => {
            const count = t.id === 'places' ? state.places.filter(p => p.status !== 'dropped').length
              : t.id === 'dates' ? state.dates.length : t.id === 'people' ? state.members.length : state.items.length;
            return (
              <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} id={`tab-${t.id}`} aria-controls={`panel-${t.id}`}
                onClick={() => setTab(t.id)}
                style={{ border: 'none', borderRadius: 12, padding: '8px 2px', cursor: 'pointer', fontFamily: 'Heebo, sans-serif', fontSize: 12, fontWeight: 800,
                  background: tab === t.id ? C.soft : 'transparent', color: tab === t.id ? C.deep : C.muted }}>
                <div aria-hidden="true" style={{ fontSize: 17 }}><Glyph e={t.icon} /></div>
                {t.label}{count ? ` (${count})` : ''}
              </button>
            );
          })}
        </div>

        <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
          {tab === 'places' && <PlacesTab state={state} act={act} busy={busy} />}
          {tab === 'dates' && <DatesTab state={state} act={act} busy={busy} />}
          {tab === 'people' && <PeopleTab state={state} act={act} busy={busy} onLeft={() => navigate(signedIn ? '/plans' : '/', { replace: true })} />}
          {tab === 'items' && <ItemsTab state={state} act={act} busy={busy} />}
        </div>

        {me.is_guest && (
          <div style={{ ...card, background: C.purpleSoft, fontSize: 13, color: '#4c1d95', lineHeight: 1.6 }}>
            הצטרפתם בתור אורחים. התוכנית שמורה רק במכשיר הזה. כדי לראות אותה גם ממכשיר אחר,{' '}
            <button type="button" style={{ ...linkBtn, color: C.purple, fontWeight: 800, fontSize: 13 }} onClick={() => navigate('/Register')}>פתחו חשבון</button>
            {' '}והיכנסו שוב מהקישור.
          </div>
        )}
      </div>
    </div>
  );
}

function InviteBox({ state, act, busy }: Readonly<{ state: PlanState; act: Act; busy: string | null }>) {
  const { plan, invite_token: token } = state;
  const url = token ? joinUrl(token) : null;
  const copy = () => { if (url) navigator.clipboard.writeText(url).then(() => toast.success('הקישור הועתק')).catch(() => toast.error('לא הצלחנו להעתיק')); };

  return (
    <section style={{ ...card, background: C.soft }} aria-label="הזמנת חברים">
      {url ? (
        <>
          <div style={{ fontSize: 13, color: C.deep, fontWeight: 700, marginBottom: 8 }}>
            שלחו את הקישור לקבוצה. אפשר להצטרף עם חשבון או רק עם שם.
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <a href={whatsappUrl(plan.title, url)} target="_blank" rel="noopener noreferrer"
              style={{ ...btn, background: '#25d366', borderColor: '#25d366', color: '#fff', textDecoration: 'none' }}>שליחה בוואטסאפ</a>
            <button type="button" style={btn} onClick={copy}>העתקת קישור</button>
            <button type="button" style={btn} disabled={busy === 'invite'} title="הקישור הקודם יפסיק לעבוד"
              onClick={async () => { if (await askConfirm({ title: 'ליצור קישור חדש?', message: 'הקישור הקודם יפסיק לעבוד (מי שכבר הצטרף נשאר).', confirmText: 'קישור חדש' })) act('invite', () => api.plans.newInvite(plan.id)); }}>קישור חדש</button>
          </div>
          <button type="button" style={{ ...linkBtn, marginTop: 8 }} onClick={() => act('inviteOff', () => api.plans.disableInvite(plan.id))}>
            כיבוי הקישור (מי שכבר הצטרף נשאר)
          </button>
        </>
      ) : (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ flex: 1, fontSize: 13, color: C.deep, fontWeight: 700, minWidth: 160 }}>הזמינו את החברים לתכנן איתכם</span>
          <button type="button" style={primaryBtn} disabled={busy === 'invite'} onClick={() => act('invite', () => api.plans.newInvite(plan.id))}>
            {busy === 'invite' ? '…' : 'יצירת קישור הזמנה'}
          </button>
        </div>
      )}
    </section>
  );
}

function Settings({ state, act, busy, onDeleted }: Readonly<{ state: PlanState; act: Act; busy: string | null; onDeleted: () => void }>) {
  const { plan, me } = state;
  const [title, setTitle] = useState(plan.title);
  const [description, setDescription] = useState(plan.description ?? '');
  const [regionId, setRegionId] = useState<number | ''>(plan.region_id ?? '');
  const [groupType, setGroupType] = useState<PlanGroupType | ''>(plan.group_type ?? '');
  const [regions, setRegions] = useState<Region[]>([]);
  useEffect(() => { api.regions.list().then(setRegions).catch(() => {}); }, []);
  // When no region is set but every place in the plan is in one region, offer it instead of a bare "not chosen".
  const placeRegions = [...new Set(state.places.filter(p => p.status !== 'dropped').map(p => p.region).filter(Boolean))] as string[];
  const suggested = regionId === '' && placeRegions.length === 1 ? regions.find(r => r.name === placeRegions[0]) : undefined;

  const save = () => act('settings', () => api.plans.update(plan.id, {
    title: title.trim(), description: description.trim() || null,
    region_id: regionId === '' ? null : regionId, group_type: groupType === '' ? null : groupType,
  }), { success: 'נשמר' });

  return (
    <section style={{ ...card, marginTop: 8 }} aria-label="הגדרות התוכנית">
      <label htmlFor="plan-title" style={label}>שם</label>
      <input id="plan-title" value={title} onChange={e => setTitle(e.target.value)} maxLength={80} style={input} />
      <label htmlFor="plan-desc" style={{ ...label, marginTop: 12 }}>תיאור</label>
      <textarea id="plan-desc" value={description} onChange={e => setDescription(e.target.value)} maxLength={500} rows={2}
        style={{ ...input, padding: 10, minHeight: 60, resize: 'vertical' }} />
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 12 }}>
        <div>
          <label htmlFor="plan-region" style={label}>אזור</label>
          {/* Until the list arrives the select can't show the saved region, so it would read "not chosen". */}
          <select id="plan-region" value={regions.length ? regionId : ''} disabled={!regions.length}
            onChange={e => setRegionId(e.target.value ? Number(e.target.value) : '')} style={input}>
            <option value="">{regions.length ? 'לא נבחר' : (plan.region ?? 'טוען אזורים…')}</option>
            {regions.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
          {suggested && (
            <button type="button" style={{ ...linkBtn, fontSize: 12, marginTop: 4 }} onClick={() => setRegionId(suggested.id)}>
              כל המקומות בתוכנית ב{suggested.name}, לבחור אותו?
            </button>
          )}
        </div>
        <div>
          <span style={label}>מי נוסע</span>
          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
            {GROUP_TYPES.map(g => (
              <button key={g.value} type="button" aria-pressed={groupType === g.value} style={{ ...chip(groupType === g.value), minHeight: 30, padding: '3px 10px', fontSize: 12 }}
                onClick={() => setGroupType(groupType === g.value ? '' : g.value)}>{g.label}</button>
            ))}
          </div>
        </div>
      </div>
      <div style={{ fontSize: 12, color: C.faint, marginTop: 6 }}>האזור וסוג הקבוצה עוזרים לבנות מסלול מהתוכנית.</div>
      <div style={{ display: 'flex', gap: 8, marginTop: 14, alignItems: 'center' }}>
        <button type="button" style={primaryBtn} disabled={!title.trim() || busy === 'settings'} onClick={save}>שמירה</button>
        {me.role === 'owner' && (
          <button type="button" style={{ ...linkBtn, color: C.red, marginInlineStart: 'auto' }}
            onClick={async () => { if (await askConfirm({ title: `למחוק את "${plan.title}"?`, message: 'התוכנית תימחק לכולם. אי אפשר לבטל.', confirmText: 'מחיקה', danger: true })) act('delete', () => api.plans.remove(plan.id), { done: onDeleted }); }}>
            מחיקת התוכנית
          </button>
        )}
      </div>
    </section>
  );
}
