// The form for one stop: where, when and for how long. For a pinned stop in the planner form, and for
// adding or editing a stop of a finished route (where the time may be left open).

import { MAX_PIN_MINUTES, MIN_PIN_MINUTES, validPinMinutes } from '../../utils/tripWizard';
import TimeField from '../TimeField';
import { C, chip } from '../route-builder/ui';
import PinPlacePicker, { PointPreview, type PickedPlace } from './PinPlacePicker';

const LENGTHS = [30, 60, 90, 120];

export interface StopDraft {
  place: PickedPlace | null;
  start: string;
  minutes: string;
  /** true: no set time, whenever it fits. Missing: the time is always set, with no choice. */
  flexible?: boolean;
}

const fieldLabel: React.CSSProperties = { fontSize: 13, fontWeight: 700, color: C.muted, marginBottom: 6 };

export default function StopForm({ draft, center, onChange, onSave, onCancel }: Readonly<{
  draft: StopDraft; center: { lat: number; lng: number }; onChange: (d: StopDraft) => void; onSave: () => void; onCancel: () => void;
}>) {
  const { place } = draft;
  const minutes = Number(draft.minutes);
  const minutesOk = validPinMinutes(minutes);
  const ready = !!place?.name.trim() && minutesOk;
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
          <label htmlFor="pin-minutes" style={{ ...fieldLabel, display: 'block' }}>כמה דקות?</label>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
            <input id="pin-minutes" type="number" inputMode="numeric" min={MIN_PIN_MINUTES} max={MAX_PIN_MINUTES} step={5} value={draft.minutes} aria-invalid={!minutesOk}
              onChange={e => onChange({ ...draft, minutes: e.target.value })}
              style={{ width: 76, border: `1.5px solid ${minutesOk ? C.line : '#fca5a5'}`, borderRadius: 12, padding: '9px 10px', fontSize: 16, fontFamily: 'inherit', textAlign: 'center', color: C.ink }} />
            {LENGTHS.map(n => <button key={n} type="button" aria-pressed={minutes === n} onClick={() => onChange({ ...draft, minutes: String(n) })} style={chip(minutes === n)}>{n}</button>)}
          </div>
          {!minutesOk && <div role="alert" style={{ fontSize: 12, color: '#dc2626', marginTop: 4 }}>בין {MIN_PIN_MINUTES} ל-{MAX_PIN_MINUTES} דקות</div>}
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
