// The text and facts of one of my routes: to publish it, or to change them from the card in My Trips.

import { useEffect, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import { X } from 'lucide-react';
import type { RoutePractical, Trip } from '../../api';
import { ROUTE_DESC_MAX, ROUTE_NAME_MAX, routeNameError } from '../../utils/validation';
import { TRIP_DIFFICULTIES, TRIP_TYPES } from '../RouteReview';
import Spinner from '../Spinner';
import PracticalFields from './PracticalFields';
import { C, groupLabel, practicalOf } from './routeFacts';

export interface RouteForm {
  name: string; description: string; points_of_interest: string; recommended_stops: string;
  difficulty: string | null; group_type: string | null; practical: RoutePractical;
}

const field: CSSProperties = { width: '100%', padding: '11px 13px', border: `1.5px solid ${C.line}`, borderRadius: 12, fontSize: 16, fontFamily: 'Heebo, sans-serif', color: C.ink, boxSizing: 'border-box', lineHeight: 1.6, resize: 'vertical', background: '#fff' };
const labelStyle: CSSProperties = { display: 'block', fontSize: 13, fontWeight: 700, color: '#475569', marginBottom: 6 };

function Text({ id, label, hint, ...rest }: Readonly<{ id: string; label: string; hint?: string; value: string; onChange: (v: string) => void; rows?: number; maxLength?: number; placeholder?: string }>) {
  const { value, onChange, rows, maxLength, placeholder } = rest;
  const props = { id, value, maxLength, placeholder, style: field, onChange: (e: { target: { value: string } }) => onChange(e.target.value) };
  return (
    <div>
      <label htmlFor={id} style={labelStyle}>{label}</label>
      {rows ? <textarea {...props} rows={rows} /> : <input {...props} />}
      {hint && <div role="alert" style={{ fontSize: 13, color: '#b91c1c', marginTop: 4 }}>{hint}</div>}
    </div>
  );
}

function Choice({ id, label, value, options, onChange }: Readonly<{ id: string; label: string; value: string | null; options: string[]; onChange: (v: string | null) => void }>) {
  return (
    <div style={{ flex: 1, minWidth: 140 }}>
      <label htmlFor={id} style={labelStyle}>{label}</label>
      <select id={id} value={value ?? ''} onChange={e => onChange(e.target.value || null)} style={{ ...field, minHeight: 46 }}>
        {!value && <option value="">לא צוין</option>}
        {[...new Set([...(value ? [value] : []), ...options])].map(o => <option key={o} value={o}>{o}</option>)}
      </select>
    </div>
  );
}

export default function RouteDialog({ mode, trip, busy, onClose, onSubmit, footer }: Readonly<{
  mode: 'publish' | 'edit';
  trip: Trip;
  busy: boolean;
  onClose: () => void;
  onSubmit: (form: RouteForm) => void;
  footer?: ReactNode;
}>) {
  const [form, setForm] = useState<RouteForm>({
    name: trip.name ?? '', description: trip.description ?? '', points_of_interest: '', recommended_stops: '',
    difficulty: trip.difficulty || null, group_type: groupLabel(trip.group_type) ?? trip.group_type ?? null, practical: practicalOf(trip),
  });
  const set = <K extends keyof RouteForm>(k: K, v: RouteForm[K]) => setForm(f => ({ ...f, [k]: v }));
  const problem = routeNameError(form.name);
  const box = useRef<HTMLFormElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.querySelector('input')?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); before?.focus?.(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const submit = (e: FormEvent) => { e.preventDefault(); if (!problem && !busy) onSubmit(form); };
  const publishing = mode === 'publish';
  const title = publishing ? 'פרסום המסלול לקהילה' : 'עריכת המסלול';

  return (
    <div role="dialog" aria-modal="true" aria-label={title} style={{ position: 'fixed', inset: 0, zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', direction: 'rtl', padding: 16, fontFamily: 'Heebo, sans-serif' }}>
      <button type="button" tabIndex={-1} aria-hidden="true" onClick={onClose} style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.6)', border: 'none', cursor: 'default', padding: 0 }} />
      <form ref={box} onSubmit={submit} noValidate style={{ position: 'relative', background: '#fff', borderRadius: 16, width: '100%', maxWidth: 540, maxHeight: '90vh', overflowY: 'auto' }}>
        <div style={{ position: 'sticky', top: 0, zIndex: 1, background: '#fff', borderBottom: `1px solid ${C.line}`, padding: '14px 20px', display: 'flex', alignItems: 'center', gap: 8 }}>
          <div style={{ flex: 1 }}>
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: C.ink }}>{title}</h2>
            {publishing && <p style={{ margin: '2px 0 0', fontSize: 13, lineHeight: 1.5, color: C.muted }}>המסלול יופיע לכולם. אחרי שהצוות יאשר אותו מתקבלים קרדיטים לתכנון AI.</p>}
          </div>
          <button type="button" onClick={onClose} aria-label="סגירה" style={{ width: 44, height: 44, border: 'none', background: 'none', color: C.muted, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><X size={20} aria-hidden="true" /></button>
        </div>
        <div style={{ padding: 20, display: 'grid', gap: 16 }}>
          <Text id="route-name" label="שם המסלול" value={form.name} onChange={v => set('name', v)} maxLength={ROUTE_NAME_MAX} hint={form.name ? problem ?? undefined : undefined} />
          <Text id="route-desc" label="תיאור" rows={4} maxLength={ROUTE_DESC_MAX} value={form.description} onChange={v => set('description', v)} placeholder="מה מיוחד במסלול, ולמי הוא מתאים?" />
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <Choice id="route-group" label="מתאים ל" value={form.group_type} options={TRIP_TYPES.map(([v]) => v)} onChange={v => set('group_type', v)} />
            <Choice id="route-difficulty" label="רמת קושי" value={form.difficulty} options={TRIP_DIFFICULTIES.map(([v]) => v)} onChange={v => set('difficulty', v)} />
          </div>
          {publishing && (
            <>
              <Text id="route-poi" label="נקודות עניין (לא חובה)" rows={2} maxLength={2000} value={form.points_of_interest} onChange={v => set('points_of_interest', v)} />
              <Text id="route-stops" label="המלצות לעצירה (לא חובה)" rows={2} maxLength={2000} value={form.recommended_stops} onChange={v => set('recommended_stops', v)} />
            </>
          )}
          <PracticalFields value={form.practical} onChange={v => set('practical', v)} />
          <p style={{ margin: 0, fontSize: 13, color: C.muted }}>סמנו רק מה שידוע לכם. מה שלא מסומן לא יוצג.</p>
          {footer}
        </div>
        <div style={{ position: 'sticky', bottom: 0, background: '#fff', borderTop: `1px solid ${C.line}`, padding: '12px 20px', display: 'flex', gap: 10 }}>
          <button type="button" onClick={onClose} style={{ flex: 1, minHeight: 46, borderRadius: 12, border: `1.5px solid ${C.line}`, background: '#fff', color: '#475569', fontWeight: 700, fontSize: 15, cursor: 'pointer', fontFamily: 'inherit' }}>ביטול</button>
          <button type="submit" disabled={!!problem || busy} aria-busy={busy}
            style={{ flex: 2, minHeight: 46, borderRadius: 12, border: 'none', background: problem || busy ? '#94a3b8' : '#047857', color: '#fff', fontWeight: 800, fontSize: 15, cursor: problem || busy ? 'default' : 'pointer', fontFamily: 'inherit', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
            {busy && <Spinner />}{publishing ? 'פרסום' : 'שמירה'}
          </button>
        </div>
      </form>
    </div>
  );
}
