// Planner form: how many stops, as an exact number or a range. Pinned stops count too.

import { Minus, Plus } from 'lucide-react';
import { MAX_STOPS, MIN_STOPS } from '../../utils/tripWizard';
import { C, chip } from '../route-builder/ui';

function Stepper({ label, value, min, max, onChange }: Readonly<{ label: string; value: number; min: number; max: number; onChange: (n: number) => void }>) {
  const button = (off: boolean): React.CSSProperties => ({
    width: 40, height: 40, borderRadius: 12, border: `1.5px solid ${C.line}`, background: '#fff', color: off ? '#cbd5e1' : C.accent,
    cursor: off ? 'default' : 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0,
  });
  return (
    <div role="group" aria-label={label} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
      <span style={{ fontSize: 13, fontWeight: 700, color: C.muted }}>{label}</span>
      <button type="button" aria-label={`${label}: פחות`} disabled={value <= min} onClick={() => onChange(value - 1)} style={button(value <= min)}><Minus size={16} aria-hidden="true" /></button>
      <output aria-live="polite" style={{ minWidth: 20, textAlign: 'center', fontSize: 20, fontWeight: 800, color: C.ink }}>{value}</output>
      <button type="button" aria-label={`${label}: יותר`} disabled={value >= max} onClick={() => onChange(value + 1)} style={button(value >= max)}><Plus size={16} aria-hidden="true" /></button>
    </div>
  );
}

export default function StopCount({ min, max, onChange }: Readonly<{ min: number; max: number; onChange: (min: number, max: number) => void }>) {
  const exact = min === max;
  const toRange = () => { if (exact) onChange(min === MAX_STOPS ? min - 1 : min, min === MAX_STOPS ? min : min + 1); };
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" aria-pressed={exact} onClick={() => onChange(max, max)} style={chip(exact)}>מספר מדויק</button>
        <button type="button" aria-pressed={!exact} onClick={toRange} style={chip(!exact)}>טווח</button>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px 22px' }}>
        {exact ? (
          <Stepper label="עצירות" value={min} min={MIN_STOPS} max={MAX_STOPS} onChange={n => onChange(n, n)} />
        ) : (
          <>
            <Stepper label="לפחות" value={min} min={MIN_STOPS} max={max - 1} onChange={n => onChange(n, max)} />
            <Stepper label="לכל היותר" value={max} min={min + 1} max={MAX_STOPS} onChange={n => onChange(min, n)} />
          </>
        )}
      </div>
    </div>
  );
}
