// Planner form: stops the user fixes (place, start time, length). The planner builds the rest of the
// day around them. Shows what can't work together, and what the forecast makes risky: nothing is
// changed for the user, they keep, move or replace it.

import { useEffect, useState } from 'react';
import { CloudAlert, Pencil, Pin as PinIcon, Plus, Trash2, TriangleAlert } from 'lucide-react';
import type { DayCheck } from '../../api';
import { MAX_PINS, MAX_PIN_MINUTES, MIN_PIN_MINUTES, validPinMinutes, type Pin } from '../../utils/tripWizard';
import { fromMinutes, toMinutes } from '../../utils/routeSchedule';
import TimeField from '../TimeField';
import { C, chip } from '../route-builder/ui';
import PinPlacePicker, { PointPreview, type PickedPlace } from './PinPlacePicker';

const LENGTHS = [30, 60, 90, 120];
const newKey = () => `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const byStart = (a: Pin, b: Pin) => toMinutes(a.start) - toMinutes(b.start);

interface Draft { key: string; place: PickedPlace | null; start: string; minutes: string }

const iconButton: React.CSSProperties = { width: 36, height: 36, border: `1px solid ${C.line}`, borderRadius: 10, background: '#fff', color: C.muted, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0, flexShrink: 0 };
const fieldLabel: React.CSSProperties = { fontSize: 13, fontWeight: 700, color: C.muted, marginBottom: 6 };

function PinEditor({ draft, center, onChange, onSave, onCancel }: Readonly<{
  draft: Draft; center: { lat: number; lng: number }; onChange: (d: Draft) => void; onSave: () => void; onCancel: () => void;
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
          <TimeField label="שעת התחלה של העצירה" idPrefix="pin-start" value={draft.start} onChange={start => onChange({ ...draft, start })}
            style={{ padding: '9px 12px', border: `1.5px solid ${C.line}`, borderRadius: 12, background: '#fff', color: C.ink }} />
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

export default function PinnedStops({ pins, onChange, conflicts, risks, center, defaultStart, onEditing }: Readonly<{
  pins: Pin[];
  onChange: (pins: Pin[]) => void;
  conflicts: DayCheck['conflicts'];
  risks: DayCheck['pin_risks'];
  /** Where the "mark on the map" map opens. */
  center: { lat: number; lng: number };
  /** Start time offered for a new stop. */
  defaultStart: string;
  /** An open editor holds an unsaved stop: the page shouldn't plan the day without it. */
  onEditing: (open: boolean) => void;
}>) {
  const [draft, setDraft] = useState<Draft | null>(null);
  /** Risks the user chose to live with; a different risk asks again. */
  const [accepted, setAccepted] = useState<string[]>([]);
  const open = draft !== null;
  useEffect(() => { onEditing(open); }, [open, onEditing]);

  const edit = (p: Pin, replace = false) => setDraft({
    key: p.key, start: p.start, minutes: String(p.minutes),
    place: replace ? null : { locationId: p.locationId, name: p.name, lat: p.lat, lng: p.lng },
  });
  const save = () => {
    if (!draft?.place) return;
    const pin: Pin = { key: draft.key, ...draft.place, name: draft.place.name.trim(), start: draft.start, minutes: Number(draft.minutes) };
    onChange([...pins.filter(p => p.key !== pin.key), pin].sort(byStart));
    setDraft(null);
  };
  const editor = draft && <PinEditor draft={draft} center={center} onChange={setDraft} onSave={save} onCancel={() => setDraft(null)} />;

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 10 }}>
      {pins.length > 0 && (
        <ul aria-label="עצירות נעוצות" style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 10 }}>
          {pins.map(p => {
            const risk = risks.find(r => r.key === p.key);
            const riskId = risk && `${p.key}|${risk.codes.join()}`;
            const clash = conflicts.some(c => c.keys.includes(p.key));
            if (draft?.key === p.key) return <li key={p.key}>{editor}</li>;
            return (
              <li key={p.key} style={{ border: `1.5px solid ${clash ? '#fca5a5' : C.line}`, borderRadius: 14, padding: '10px 12px', background: '#fff' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <PinIcon size={17} color={C.accent} aria-hidden="true" style={{ flexShrink: 0 }} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 15, fontWeight: 800, color: C.ink }}>{p.name}</div>
                    <div style={{ fontSize: 13, color: C.muted }}><bdi dir="ltr">{p.start}–{fromMinutes(toMinutes(p.start) + p.minutes)}</bdi> · {p.minutes} דק׳</div>
                  </div>
                  <button type="button" aria-label={`עריכת ${p.name}`} onClick={() => edit(p)} style={iconButton}><Pencil size={15} aria-hidden="true" /></button>
                  <button type="button" aria-label={`מחיקת ${p.name}`} onClick={() => onChange(pins.filter(x => x.key !== p.key))} style={iconButton}><Trash2 size={15} aria-hidden="true" /></button>
                </div>
                {risk && (
                  <div role="status" style={{ marginTop: 8, background: '#fffbeb', color: '#b45309', borderRadius: 10, padding: '8px 10px', fontSize: 13, lineHeight: 1.5 }}>
                    <CloudAlert size={14} aria-hidden="true" style={{ verticalAlign: 'middle', marginInlineEnd: 5 }} />
                    {risk.message}
                    {accepted.includes(riskId!) ? (
                      <div style={{ fontWeight: 700 }}>בחרת להשאיר אותה.</div>
                    ) : (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
                        <button type="button" onClick={() => setAccepted(a => [...a, riskId!])} style={chip(false)}>להשאיר</button>
                        <button type="button" onClick={() => edit(p)} style={chip(false)}>לשנות שעה</button>
                        <button type="button" onClick={() => edit(p, true)} style={chip(false)}>להחליף מקום</button>
                      </div>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {conflicts.length > 0 && (
        <div role="alert" style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 12, padding: '10px 12px', color: '#b91c1c', fontSize: 13, lineHeight: 1.55, display: 'grid', gap: 6 }}>
          {conflicts.map(c => (
            <div key={`${c.code}${c.keys.join()}`} style={{ display: 'flex', gap: 6 }}>
              <TriangleAlert size={15} aria-hidden="true" style={{ flexShrink: 0, marginTop: 3 }} /><span>{c.message}</span>
            </div>
          ))}
        </div>
      )}

      {draft && !pins.some(p => p.key === draft.key) && editor}

      {!draft && (pins.length < MAX_PINS ? (
        <button type="button" onClick={() => setDraft({ key: newKey(), place: null, start: defaultStart, minutes: '60' })}
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, padding: '12px', border: '1.5px dashed #6ee7b7', borderRadius: 14, background: C.soft, color: '#047857', fontSize: 14, fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit' }}>
          <Plus size={16} aria-hidden="true" /> הוסף עצירה משלי
        </button>
      ) : <div style={{ fontSize: 13, color: C.muted }}>אפשר לנעוץ עד {MAX_PINS} עצירות.</div>)}
    </div>
  );
}
