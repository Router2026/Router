import React from 'react';

const HOURS = Array.from({ length: 24 }, (_, h) => String(h).padStart(2, '0'));
const STEP_MINUTES = ['00', '15', '30', '45'];

/**
 * 24-hour time picker (hours + minutes selects). Native time inputs follow the browser's locale
 * and show AM/PM on English browsers.
 */
export default function TimeField({
  value, onChange, label, idPrefix, style,
}: Readonly<{ value: string; onChange: (hhmm: string) => void; label: string; idPrefix: string; style?: React.CSSProperties }>) {
  const [h = '09', m = '00'] = value.split(':');
  const minutes = STEP_MINUTES.includes(m) ? STEP_MINUTES : [...STEP_MINUTES, m].sort();
  const select: React.CSSProperties = {
    appearance: 'none', border: 'none', background: 'transparent', fontSize: 16, fontWeight: 700,
    fontFamily: 'Heebo, sans-serif', color: 'inherit', cursor: 'pointer', padding: '0 2px', textAlign: 'center',
  };
  return (
    <div role="group" aria-label={label} dir="ltr" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 2, ...style }}>
      <select id={`${idPrefix}-h`} aria-label={`${label}: שעה`} value={h} onChange={e => onChange(`${e.target.value}:${m}`)} style={select}>
        {HOURS.map(x => <option key={x} value={x}>{x}</option>)}
      </select>
      <span aria-hidden="true" style={{ fontWeight: 700 }}>:</span>
      <select id={`${idPrefix}-m`} aria-label={`${label}: דקות`} value={m} onChange={e => onChange(`${h}:${e.target.value}`)} style={select}>
        {minutes.map(x => <option key={x} value={x}>{x}</option>)}
      </select>
    </div>
  );
}
