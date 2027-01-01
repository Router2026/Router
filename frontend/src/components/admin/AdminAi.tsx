// What the AI costs, its limits, and people's credits. Costs are estimates: tokens times the price list.

import { useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api, type AiSettings, type AiUsage } from '../../api';
import LoadError from '../LoadError';
import { C } from '../community/routeFacts';

const card: CSSProperties = { background: '#fff', borderRadius: 16, padding: 18, marginBottom: 14, boxShadow: '0 2px 8px rgba(0,0,0,0.04)', overflowX: 'auto' };
const input: CSSProperties = { minHeight: 44, padding: '0 12px', border: `1.5px solid ${C.line}`, borderRadius: 10, fontSize: 16, fontFamily: 'Heebo, sans-serif', boxSizing: 'border-box', width: '100%', background: '#fff' };
const primary: CSSProperties = { minHeight: 44, padding: '0 20px', border: 'none', borderRadius: 10, background: '#047857', color: '#fff', fontWeight: 800, fontSize: 14, cursor: 'pointer', fontFamily: 'Heebo, sans-serif' };
const usd = (n: number | null | undefined) => (n == null ? 'אין נתון' : `$${n < 1 ? n.toFixed(4) : n.toFixed(2)}`);
const fail = (err: unknown) => toast.error(err instanceof Error ? err.message : 'הפעולה לא הצליחה');

function Card({ title, note, children }: Readonly<{ title: string; note?: string; children: ReactNode }>) {
  return <section style={card}><h2 style={{ margin: '0 0 4px', fontSize: 17, fontWeight: 800, color: C.ink }}>{title}</h2>{note && <p style={{ margin: '0 0 10px', fontSize: 13, color: C.muted }}>{note}</p>}{children}</section>;
}
function Table({ head, rows, empty }: Readonly<{ head: string[]; rows: ReactNode[][]; empty: string }>) {
  if (!rows.length) return <p style={{ margin: '6px 0 0', fontSize: 14, color: C.muted }}>{empty}</p>;
  const cell: CSSProperties = { textAlign: 'right', padding: '8px 10px', borderTop: `1px solid ${C.line}`, fontSize: 13, whiteSpace: 'nowrap' };
  return (
    <table style={{ width: '100%', borderCollapse: 'collapse', fontVariantNumeric: 'tabular-nums' }}>
      <thead><tr>{head.map(h => <th key={h} scope="col" style={{ ...cell, borderTop: 'none', color: C.muted, fontWeight: 700 }}>{h}</th>)}</tr></thead>
      <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} style={cell}>{c}</td>)}</tr>)}</tbody>
    </table>
  );
}

const FIELDS: [keyof AiSettings, string, string][] = [
  ['free_monthly_plans', 'תכנונים חינם לחודש, לכל משתמש', '1'], ['daily_cap_usd', 'תקרת הוצאה יומית (דולר)', '0.01'],
  ['warn_percent', 'התראה כשמגיעים לאחוז מהתקרה', '1'], ['monthly_contribution_credits', 'מקסימום קרדיטים על תרומה בחודש', '1'],
];
const KINDS: Record<string, string> = { plan_form: 'טופס תכנון', plan_text: 'תכנון חופשי', understand: 'הבנת בקשה', chat: 'שיחה על מסלול', plan_bucket: 'סידור סל', plan_revise: 'עדכון מסלול', assistant: 'עוזר הטיולים', route_search: 'חיפוש חכם' };

const PLANNER_STEP: Record<string, string> = { understood: 'הובן', planned: 'נבנה', failed: 'לא נבנה', corrected: 'תוקן' };

/** One planner event in a line. The data is a log (backend lib/trip-agents/events.ts), so every field may be missing. */
function plannerLine({ kind, data: d }: AiUsage['planner'][number]): string {
  const list = (v: unknown) => (Array.isArray(v) ? v : []);
  if (kind === 'understood') return [list(d.said).at(-1), list(d.issues).length ? `בעיות: ${list(d.issues).join(', ')}` : '', d.question ? `נשאל: ${d.question}` : ''].filter(Boolean).join(' · ');
  if (kind === 'planned') return [d.title, `${list(d.stops).length} עצירות`, `${Math.round(Number(d.ms ?? 0) / 1000)} שנ׳`, d.source === 'backup' ? 'בלי הסוכנים' : '', list(d.unmet).join(', ')].filter(Boolean).join(' · ');
  if (kind === 'corrected') return [d.text || 'עריכה ידנית', list(d.changes).join(', '), d.failed ? `נכשל: ${d.failed}` : ''].filter(Boolean).join(' · ');
  return [d.code, d.message].filter(Boolean).join(' · ');
}

function Settings({ settings }: Readonly<{ settings: AiSettings }>) {
  const qc = useQueryClient();
  const [form, setForm] = useState<Record<keyof AiSettings, string>>(() => Object.fromEntries(FIELDS.map(([k]) => [k, String(settings[k])])) as Record<keyof AiSettings, string>);
  const save = useMutation({
    mutationFn: () => api.admin.saveAiSettings(Object.fromEntries(FIELDS.map(([k]) => [k, Number(form[k])]))),
    onSuccess: () => { toast.success('ההגדרות נשמרו'); qc.invalidateQueries({ queryKey: ['admin', 'ai'] }); }, onError: fail,
  });
  return (
    <form onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate(); }} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12, alignItems: 'end' }}>
      {FIELDS.map(([k, label, step]) => (
        <label key={k} style={{ fontSize: 13, fontWeight: 700, color: '#475569' }}>{label}
          <input type="number" min={0} step={step} required value={form[k]} onChange={e => setForm(f => ({ ...f, [k]: e.target.value }))} style={{ ...input, marginTop: 6 }} />
        </label>
      ))}
      <button type="submit" disabled={save.isPending} style={primary}>{save.isPending ? 'שומר…' : 'שמירת ההגדרות'}</button>
    </form>
  );
}

function Credits() {
  const qc = useQueryClient();
  const [who, setWho] = useState(''), [asked, setAsked] = useState(''), [amount, setAmount] = useState(''), [note, setNote] = useState('');
  const { data, error, isFetching } = useQuery({ queryKey: ['admin', 'credits', asked], queryFn: () => api.admin.userCredits(asked), enabled: !!asked, retry: false });
  const move = useMutation({
    mutationFn: () => api.admin.moveCredits(data!.user.id, Number(amount), note.trim()),
    onSuccess: r => { toast.success(`היתרה עכשיו ${r.balance}`); setAmount(''); setNote(''); qc.invalidateQueries({ queryKey: ['admin'] }); }, onError: fail,
  });
  const n = Number(amount);
  return (
    <>
      <form onSubmit={e => { e.preventDefault(); setAsked(who.trim()); }} style={{ display: 'flex', gap: 8 }}>
        <input value={who} onChange={e => setWho(e.target.value)} aria-label="משתמש" placeholder="שם משתמש, מייל או מספר" style={input} />
        <button type="submit" disabled={!who.trim() || isFetching} style={primary}>חיפוש</button>
      </form>
      {error && <p role="alert" style={{ fontSize: 14, color: '#b91c1c' }}>{error instanceof Error ? error.message : 'לא נמצא'}</p>}
      {data && (
        <>
          <p style={{ fontSize: 14, color: C.text }}><b>{data.user.name}</b>: {data.credits} קרדיטים, {data.free_left} מתוך {data.free_limit} תכנונים חינם נשארו החודש{data.verified ? '' : ', חשבון לא מאומת'}</p>
          <form onSubmit={e => { e.preventDefault(); move.mutate(); }} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
            <input type="number" step={1} value={amount} onChange={e => setAmount(e.target.value)} aria-label="כמות" placeholder="למשל 3 או 2-" style={{ ...input, width: 130 }} />
            <input value={note} onChange={e => setNote(e.target.value)} maxLength={200} aria-label="סיבה" placeholder="סיבה (תופיע בהיסטוריה)" style={{ ...input, flex: 1, minWidth: 180, width: 'auto' }} />
            <button type="submit" disabled={!Number.isInteger(n) || n === 0 || !note.trim() || move.isPending} style={primary}>{n < 0 ? 'משיכה' : 'הענקה'}</button>
          </form>
          <Table head={['מתי', 'כמה', 'סיבה', 'הערה']} empty="אין תנועות" rows={data.entries.map(e => [new Date(e.created_at).toLocaleString('he-IL'), <bdi key="a" dir="ltr">{e.amount > 0 ? `+${e.amount}` : e.amount}</bdi>, e.reason, e.note ?? ''])} />
        </>
      )}
    </>
  );
}

export default function AdminAi() {
  const { data, isLoading, isError, isFetching, refetch } = useQuery({ queryKey: ['admin', 'ai'], queryFn: api.admin.aiUsage, staleTime: 0 });
  if (isLoading) return <p style={{ textAlign: 'center', color: C.muted, padding: 32 }}>טוען…</p>;
  if (isError || !data) return <LoadError message="נתוני ה־AI לא נטענו" busy={isFetching} onRetry={() => { void refetch(); }} />;
  const { today, settings } = data;
  const month = data.months[0];
  const top: [string, string][] = [['הוצאה היום', `${usd(today.spent_usd)} מתוך $${settings.daily_cap_usd}`], ['הוצאה החודש', usd(month?.spent_usd ?? 0)], ['עלות ממוצעת לתכנון', usd(data.avg_plan_usd)]];
  return (
    <>
      {(today.stopped || today.warned) && (
        <p role="alert" style={{ ...card, background: today.stopped ? '#fef2f2' : '#fffbeb', color: today.stopped ? '#991b1b' : '#92400e', fontSize: 14, fontWeight: 700 }}>
          {today.stopped ? 'התקרה היומית הושגה. תכנוני AI עצורים עד מחר, או עד שהתקרה תעלה.' : 'ההוצאה היום מתקרבת לתקרה היומית.'}
        </p>
      )}
      <Card title="עלות AI" note="העלות משוערת לפי מספר הטוקנים והמחירון.">
        <dl style={{ display: 'flex', gap: '12px 36px', flexWrap: 'wrap', margin: 0 }}>{top.map(([k, v]) => <div key={k}><dt style={{ fontSize: 13, color: C.muted }}>{k}</dt><dd style={{ margin: 0, fontSize: 20, fontWeight: 800, color: C.ink }}><bdi>{v}</bdi></dd></div>)}</dl>
      </Card>
      <Card title="הגדרות"><Settings key={JSON.stringify(settings)} settings={settings} /></Card>
      <Card title="לפי יום"><Table head={['יום', 'עלות', 'תכנונים', 'נכשלו']} empty="אין שימוש עדיין" rows={data.days.map(d => [d.day, usd(d.spent_usd), d.plans, d.failed])} /></Card>
      <Card title="לפי חודש"><Table head={['חודש', 'עלות', 'תכנונים']} empty="אין שימוש עדיין" rows={data.months.map(m => [m.month, usd(m.spent_usd), m.plans])} /></Card>
      <Card title="לפי סוג"><Table head={['סוג', 'פעמים', 'עלות', 'ממוצע']} empty="אין שימוש עדיין" rows={data.kinds.map(k => [KINDS[k.kind] ?? k.kind, k.runs, usd(k.cost_usd), usd(k.avg_usd)])} /></Card>
      <Card title="משתמשים כבדים"><Table head={['שם', 'תכנונים', 'סך הפעלות', 'עלות', 'קרדיטים']} empty="אין שימוש עדיין" rows={data.heavy_users.map(u => [u.name, u.plans, u.runs, usd(u.cost_usd), u.balance])} /></Card>
      <Card title="קרדיטים של משתמש"><Credits /></Card>
      <Card title="שיחות תכנון אחרונות" note="מה ביקשו במילים, מה הובן, מה נבנה ומה תוקן אחר כך. מקום היציאה לא נשמר."><Table head={['מתי', 'מי', 'שלב', 'פרטים']} empty="אין שיחות עדיין" rows={(data.planner ?? []).map(e => [new Date(e.created_at).toLocaleString('he-IL'), e.name ?? 'משתמש שנמחק', PLANNER_STEP[e.kind] ?? e.kind, plannerLine(e)])} /></Card>
      <Card title="חשבונות שנראים של אותו אדם" note="תיבת מייל זהה, או אותו מכשיר. המכסה והקרדיטים שלהם משותפים."><Table head={['לפי', 'חשבונות']} empty="לא נמצאו" rows={data.duplicates.map(d => [d.reason === 'email' ? 'מייל' : 'מכשיר', d.users.map(u => u.name).join(', ')])} /></Card>
      <Card title="הפעלות אחרונות"><Table head={['מתי', 'מי', 'סוג', 'טוקנים', 'עלות', 'מצב']} empty="אין שימוש עדיין" rows={data.recent.map(r => [new Date(r.created_at).toLocaleString('he-IL'), r.name ?? 'אורח', KINDS[r.kind] ?? r.kind, (r.input_tokens + r.output_tokens).toLocaleString('he-IL'), usd(r.cost_usd), r.status])} /></Card>
    </>
  );
}
