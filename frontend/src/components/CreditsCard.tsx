// How many AI plans are left: the month's free ones and the credits, with every movement of the
// wallet. Credits are earned by contributing; nothing here is for sale.

import type { CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import type { CreditEntry, PlanAllowance } from '../api';
import { useMyCredits } from '../hooks/useUserProfile';
import { C } from './community/routeFacts';

const REASONS: Record<CreditEntry['reason'], string> = {
  route_approved: 'מסלול שפרסמת אושר', report_verified: 'דיווח שלך אומת על ידי מטייל אחר', photos_approved: 'תמונות שהעלית אושרו',
  ai_plan: 'תכנון עם AI', ai_plan_refund: 'החזר על תכנון שלא הושלם', admin: 'עדכון של צוות Router',
};
const day = (iso: string) => new Date(iso).toLocaleDateString('he-IL', { day: 'numeric', month: 'long' });

export function EarnCredits({ perMonth }: Readonly<{ perMonth?: number }>) {
  return (
    <div style={{ fontSize: 14, lineHeight: 1.7, color: C.text }}>
      <b>איך מקבלים קרדיטים</b>
      <ul style={{ margin: '4px 0 0', paddingInlineStart: 20 }}>
        <li>2 קרדיטים על <Link to="/MyTrips" style={{ color: '#047857', fontWeight: 700 }}>מסלול שפורסם</Link> ואושר</li>
        <li>קרדיט על <Link to="/AddReport" style={{ color: '#047857', fontWeight: 700 }}>דיווח שטח</Link> שמטייל אחר אישר</li>
        <li>קרדיט על כל 2 תמונות שאושרו למקומות בלי תמונה</li>
      </ul>
      {!!perMonth && <div style={{ color: C.muted, fontSize: 13, marginTop: 4 }}>עד {perMonth} קרדיטים בחודש על תרומות.</div>}
    </div>
  );
}

/** "3 תכנוני AI חינם נשארו החודש" and so on; one line, for next to a plan button. */
// eslint-disable-next-line react-refresh/only-export-components
export function allowanceText(a: PlanAllowance): string {
  const free = a.free_left === 1 ? 'נשאר תכנון חינם אחד החודש' : a.free_left > 0 ? `נשארו ${a.free_left} תכנונים חינם החודש` : `תכנוני החינם מתחדשים ב־${day(a.resets_at)}`;
  return a.credits > 0 ? `${free}, ועוד ${a.credits === 1 ? 'קרדיט אחד' : `${a.credits} קרדיטים`}` : free;
}

export default function CreditsCard({ style }: Readonly<{ style?: CSSProperties }>) {
  const { data, isLoading } = useMyCredits();
  if (isLoading) return <section aria-busy="true" style={style}><h2 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: C.ink }}>תכנוני AI וקרדיטים</h2><p style={{ margin: '8px 0 0', color: C.muted, fontSize: 14 }}>טוען…</p></section>;
  if (!data) return null;
  const numbers: [string, string][] = [['תכנונים חינם שנשארו החודש', `${data.free_left} מתוך ${data.free_limit}`], ['קרדיטים', String(data.credits)]];
  return (
    <section aria-labelledby="credits-title" style={style}>
      <h2 id="credits-title" style={{ margin: '0 0 12px', fontSize: 18, fontWeight: 800, color: C.ink }}>תכנוני AI וקרדיטים</h2>
      {data.unlimited ? <p style={{ margin: 0, fontSize: 14, color: C.text }}>חשבון ניהול: תכנוני AI לא נספרים מהמכסה.</p>
        : !data.verified ? <p style={{ margin: 0, fontSize: 14, lineHeight: 1.6, color: C.text }}>תכנוני AI וקרדיטים נפתחים אחרי אימות כתובת המייל.</p>
        : (
          <>
            <dl style={{ margin: '0 0 6px', display: 'flex', gap: 32, flexWrap: 'wrap' }}>
              {numbers.map(([k, v]) => <div key={k}><dt style={{ fontSize: 13, color: C.muted }}>{k}</dt><dd style={{ margin: 0, fontSize: 22, fontWeight: 800, color: C.ink }}>{v}</dd></div>)}
            </dl>
            <p style={{ margin: '0 0 14px', fontSize: 13, color: C.muted }}>המכסה מתחדשת ב־{day(data.resets_at)}. אחרי שהיא נגמרת, כל תכנון AI עולה קרדיט אחד. בנייה ידנית, חיפוש, מסלולי קהילה ודיווחים תמיד חינם.</p>
            <EarnCredits perMonth={data.monthly_contribution_credits} />
          </>
        )}
      {!!data.entries?.length && (
        <details style={{ marginTop: 14 }}>
          <summary style={{ cursor: 'pointer', fontSize: 14, fontWeight: 700, color: '#047857', padding: '8px 0' }}>היסטוריית הקרדיטים</summary>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {data.entries.map(e => (
              <li key={e.id} style={{ display: 'flex', gap: 12, alignItems: 'baseline', padding: '10px 0', borderTop: `1px solid ${C.line}`, fontSize: 14 }}>
                <span style={{ flex: 1, color: C.text }}>{REASONS[e.reason] ?? 'עדכון'}{e.note && e.reason === 'admin' ? `: ${e.note}` : ''}{e.amount < 0 && ['route_approved', 'report_verified', 'photos_approved'].includes(e.reason) ? ' (בוטל)' : ''}</span>
                <time dateTime={e.created_at} style={{ fontSize: 13, color: C.muted }}>{day(e.created_at)}</time>
                <bdi dir="ltr" style={{ minWidth: 32, textAlign: 'left', fontWeight: 800, color: e.amount > 0 ? '#047857' : '#475569' }}>{e.amount > 0 ? `+${e.amount}` : e.amount}</bdi>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
