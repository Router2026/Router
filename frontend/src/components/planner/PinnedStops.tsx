// Planner form: stops the user fixes (place, start time, length). The planner builds the rest of the
// day around them. Shows what can't work together, and what the forecast makes risky: nothing is
// changed for the user, they keep, move or replace it.

import { useEffect, useState } from 'react';
import { CloudAlert, Pencil, Pin as PinIcon, Plus, Trash2, TriangleAlert } from 'lucide-react';
import type { DayCheck } from '../../api';
import { MAX_PINS, type Pin } from '../../utils/tripWizard';
import { stayText } from '../../utils/stayText';
import { fromMinutes, toMinutes } from '../../utils/routeSchedule';
import { C, chip } from '../route-builder/ui';
import StopForm, { type StopDraft } from './StopForm';

const newKey = () => `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const byStart = (a: Pin, b: Pin) => toMinutes(a.start) - toMinutes(b.start);

const iconButton: React.CSSProperties = { width: 36, height: 36, border: `1px solid ${C.line}`, borderRadius: 10, background: '#fff', color: C.muted, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0, flexShrink: 0 };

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
  const [draft, setDraft] = useState<(StopDraft & { key: string }) | null>(null);
  /** Risks the user chose to live with; a different risk asks again. */
  const [accepted, setAccepted] = useState<string[]>([]);
  const open = draft !== null;
  useEffect(() => { onEditing(open); }, [open, onEditing]);

  const edit = (p: Pin, replace = false) => setDraft({
    key: p.key, start: p.start, minutes: p.minutes,
    place: replace ? null : { locationId: p.locationId, name: p.name, lat: p.lat, lng: p.lng },
  });
  const save = () => {
    if (!draft?.place) return;
    const { locationId, name, lat, lng } = draft.place;
    const pin: Pin = { key: draft.key, locationId, name: name.trim(), lat, lng, start: draft.start, minutes: draft.minutes };
    onChange([...pins.filter(p => p.key !== pin.key), pin].sort(byStart));
    setDraft(null);
  };
  const editor = draft && <StopForm draft={draft} center={center} onChange={d => setDraft({ ...d, key: draft.key })} onSave={save} onCancel={() => setDraft(null)} />;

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
                    <div style={{ fontSize: 13, color: C.muted }}><bdi dir="ltr">{p.start}–{fromMinutes(toMinutes(p.start) + p.minutes)}</bdi> · {stayText(p.minutes)}</div>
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
        <button type="button" onClick={() => setDraft({ key: newKey(), place: null, start: defaultStart, minutes: 60 })}
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, padding: '12px', border: '1.5px dashed #6ee7b7', borderRadius: 14, background: C.soft, color: '#047857', fontSize: 14, fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit' }}>
          <Plus size={16} aria-hidden="true" /> הוסף עצירה משלי
        </button>
      ) : <div style={{ fontSize: 13, color: C.muted }}>אפשר לנעוץ עד {MAX_PINS} עצירות.</div>)}
    </div>
  );
}
