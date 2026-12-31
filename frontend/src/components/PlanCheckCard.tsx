/**
 * PlanCheckCard: what the planned day doesn't meet, right above the stops: what, why and what to do
 * instead. Problems (safety, or something the user asked for) are an alert; what nobody could check
 * (opening hours, a far-off forecast) is a quieter list below.
 */

import { Info, TriangleAlert } from 'lucide-react';
import type { UnmetRequirement } from '../api';

const card: React.CSSProperties = { borderRadius: 18, boxShadow: '0 4px 20px rgba(15,23,42,0.06)', padding: '16px 18px', direction: 'rtl', fontSize: 14, lineHeight: 1.6 };
const list: React.CSSProperties = { listStyle: 'none', margin: '8px 0 0', padding: 0, display: 'grid', gap: 10 };

function Item({ item }: Readonly<{ item: UnmetRequirement }>) {
  return (
    <li>
      <div style={{ fontWeight: 800 }}>{item.what}</div>
      {item.why && <div>{item.why}</div>}
      {item.suggestion && <div><strong>מה אפשר לעשות: </strong>{item.suggestion}</div>}
    </li>
  );
}

export default function PlanCheckCard({ unmet, edited }: Readonly<{ unmet: UnmetRequirement[]; edited: boolean }>) {
  const problems = [...unmet.filter((u) => u.kind === 'safety'), ...unmet.filter((u) => u.kind === 'request')];
  const unchecked = unmet.filter((u) => u.kind === 'unchecked');
  return (
    <>
      {problems.length > 0 && (
        <section role="alert" style={{ ...card, background: '#fffbeb', color: '#92400e', border: '1.5px solid #fcd34d' }}>
          <h3 style={{ display: 'flex', alignItems: 'center', gap: 7, margin: 0, fontSize: 16, fontWeight: 800 }}>
            <TriangleAlert size={18} aria-hidden="true" /> חשוב לדעת לפני שיוצאים
          </h3>
          <ul style={list}>{problems.map((u) => <Item key={`${u.code}${u.what}`} item={u} />)}</ul>
          {edited && <div style={{ marginTop: 10, fontSize: 13 }}>הבדיקה נעשתה לפני השינויים שלך.</div>}
        </section>
      )}
      {unchecked.length > 0 && (
        <section aria-label="מה לא נבדק" style={{ ...card, background: '#f8fafc', color: '#475569', fontSize: 13 }}>
          <h3 style={{ display: 'flex', alignItems: 'center', gap: 7, margin: 0, fontSize: 14, fontWeight: 800 }}>
            <Info size={16} aria-hidden="true" /> מה לא נבדק
          </h3>
          <ul style={list}>{unchecked.map((u) => <Item key={`${u.code}${u.what}`} item={u} />)}</ul>
        </section>
      )}
    </>
  );
}
