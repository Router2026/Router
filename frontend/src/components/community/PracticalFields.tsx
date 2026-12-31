// What a creator can say about a route (all optional). Pressing a chosen answer again clears it:
// not said means nothing is shown.

import type { CSSProperties } from 'react';
import type { RoutePractical } from '../../api';
import { C, SEASONS } from './routeFacts';

const chip = (on: boolean): CSSProperties => ({
  minHeight: 36, padding: '6px 14px', borderRadius: 999, border: `1.5px solid ${on ? '#047857' : C.line}`, background: on ? '#047857' : '#fff',
  color: on ? '#fff' : '#475569', fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'Heebo, sans-serif',
});

function Row<T>({ label, options, value, onPick }: Readonly<{ label: string; options: readonly (readonly [T, string])[]; value: T | null | undefined; onPick: (v: T | null) => void }>) {
  return (
    <div role="group" aria-label={label}>
      <div style={{ fontSize: 13, fontWeight: 700, color: '#475569', marginBottom: 6 }}>{label}</div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {options.map(([v, text]) => <button key={text} type="button" aria-pressed={value === v} onClick={() => onPick(value === v ? null : v)} style={chip(value === v)}>{text}</button>)}
      </div>
    </div>
  );
}

export default function PracticalFields({ value, onChange }: Readonly<{ value: RoutePractical; onChange: (v: RoutePractical) => void }>) {
  const seasons = value.best_seasons ?? [];
  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <div role="group" aria-label="עונה מומלצת">
        <div style={{ fontSize: 13, fontWeight: 700, color: '#475569', marginBottom: 6 }}>עונה מומלצת</div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {SEASONS.map(s => {
            const on = seasons.includes(s);
            return <button key={s} type="button" aria-pressed={on} style={chip(on)} onClick={() => { const next = on ? seasons.filter(x => x !== s) : [...seasons, s]; onChange({ ...value, best_seasons: next.length ? next : null }); }}>{s}</button>;
          })}
        </div>
      </div>
      <Row label="כניסה" options={[['free', 'חופשית'], ['paid', 'בתשלום']] as const} value={value.entry_cost} onPick={v => onChange({ ...value, entry_cost: v })} />
      <Row label="הזמנה מראש" options={[[true, 'צריך להזמין'], [false, 'לא צריך']] as const} value={value.needs_booking} onPick={v => onChange({ ...value, needs_booking: v })} />
      <Row label="צורת המסלול" options={[[true, 'מעגלי'], [false, 'לא מעגלי']] as const} value={value.is_circular} onPick={v => onChange({ ...value, is_circular: v })} />
    </div>
  );
}
