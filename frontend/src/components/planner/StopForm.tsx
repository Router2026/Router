// The form for one stop: where, when and for how long. For a pinned stop in the planner form, and for
// adding or editing a stop of a finished route (where the time may be left open).

import { Minus, Plus } from 'lucide-react';
import { stayText, stepStay } from '../../utils/stayText';
import { MAX_PIN_MINUTES, MIN_PIN_MINUTES } from '../../utils/tripWizard';
import TimeField from '../TimeField';
import { C, chip } from '../route-builder/ui';
import PinPlacePicker, { PointPreview, type PickedPlace } from './PinPlacePicker';

const LENGTHS = [30, 60, 90, 120, 180];

export interface StopDraft {
  place: PickedPlace | null;
  start: string;
  minutes: number;
  /** true: no set time, whenever it fits. Missing: the time is always set, with no choice. */
  flexible?: boolean;
}

const fieldLabel: React.CSSProperties = { fontSize: 13, fontWeight: 700, color: C.muted, marginBottom: 6 };

const stepButton = (off: boolean): React.CSSProperties => ({
  width: 40, height: 40, borderRadius: 12, border: `1.5px solid ${C.line}`, background: '#fff', color: off ? '#cbd5e1' : C.accent,
  cursor: off ? 'default' : 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0,
});

export default function StopForm({ draft, center, onChange, onSave, onCancel }: Readonly<{
  draft: StopDraft; center: { lat: number; lng: number }; onChange: (d: StopDraft) => void; onSave: () => void; onCancel: () => void;
}>) {
  const { place, minutes } = draft;
  const step = (direction: 1 | -1) => onChange({ ...draft, minutes: stepStay(minutes, direction, MIN_PIN_MINUTES, MAX_PIN_MINUTES) });
  const ready = !!place?.name.trim();
  return (
    <div style={{ border: `1.5px solid ${C.accent}`, borderRadius: 14, padding: 14, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 14, background: '#fcfffd' }}>
      <div>
        <div style={fieldLabel}>איפה?</div>
        {!place && <PinPlacePicker center={center} onPick={p => onChange({ ...draft, place: p })} />}
        {place && (
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {place.locationId ? (
                <span style={{ flex: 1, fontSize: 15, fontWeight: 800, color: C.ink }}>{place.name}</span>
              ) : (
                <input value={place.name} maxLength={100} aria-label="שם העצירה" placeholder="איך קוראים למקום?"
                  onChange={e => onChange({ ...draft, place: { ...place, name: e.target.value } })}
                  style={{ flex: 1, minWidth: 0, border: `1.5px solid ${C.line}`, borderRadius: 12, padding: '10px 12px', fontSize: 16, fontFamily: 'inherit', color: C.ink }} />
              )}
              <button type="button" onClick={() => onChange({ ...draft, place: null })} style={chip(false)}>החלפת מקום</button>
            </div>
            {!place.locationId && (
              <>
                <PointPreview point={place} onMove={p => onChange({ ...draft, place: { ...place, ...p } })} />
                <div style={{ fontSize: 12, color: C.muted }}>נגיעה במפה מזיזה את הנקודה.</div>
              </>
            )}
          </div>
        )}
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14 }}>
        <div>
          <div style={fieldLabel}>שעת התחלה</div>
          {draft.flexible !== undefined && (
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8, fontSize: 14, color: C.ink, cursor: 'pointer' }}>
              <input type="checkbox" checked={!draft.flexible} onChange={e => onChange({ ...draft, flexible: !e.target.checked })} style={{ width: 17, height: 17, accentColor: C.accent }} />
              לקבוע שעה
            </label>
          )}
          {!draft.flexible && <TimeField label="שעת התחלה של העצירה" idPrefix="pin-start" value={draft.start} onChange={start => onChange({ ...draft, start })}
            style={{ padding: '9px 12px', border: `1.5px solid ${C.line}`, borderRadius: 12, background: '#fff', color: C.ink }} />}
        </div>
        <div style={{ flex: '1 1 200px' }}>
          <div style={fieldLabel}>כמה זמן?</div>
          <div role="group" aria-label="כמה זמן בעצירה" style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
            <button type="button" aria-label="פחות זמן" disabled={minutes <= MIN_PIN_MINUTES} onClick={() => step(-1)} style={stepButton(minutes <= MIN_PIN_MINUTES)}><Minus size={16} aria-hidden="true" /></button>
            <output aria-live="polite" style={{ minWidth: 118, textAlign: 'center', fontSize: 16, fontWeight: 800, color: C.ink }}>{stayText(minutes)}</output>
            <button type="button" aria-label="יותר זמן" disabled={minutes >= MAX_PIN_MINUTES} onClick={() => step(1)} style={stepButton(minutes >= MAX_PIN_MINUTES)}><Plus size={16} aria-hidden="true" /></button>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {LENGTHS.map(n => <button key={n} type="button" aria-pressed={minutes === n} onClick={() => onChange({ ...draft, minutes: n })} style={chip(minutes === n)}>{stayText(n)}</button>)}
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" onClick={onSave} disabled={!ready}
          style={{ flex: 1, padding: '11px', border: 'none', borderRadius: 12, background: ready ? C.accent : C.line, color: ready ? '#fff' : C.faint, fontSize: 14, fontWeight: 800, cursor: ready ? 'pointer' : 'not-allowed', fontFamily: 'inherit' }}>
          שמירת העצירה
        </button>
        <button type="button" onClick={onCancel}
          style={{ padding: '11px 16px', border: `1.5px solid ${C.line}`, borderRadius: 12, background: '#fff', color: C.muted, fontSize: 14, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>
          ביטול
        </button>
      </div>
    </div>
  );
}
