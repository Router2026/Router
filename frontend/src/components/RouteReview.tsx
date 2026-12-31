/**
 * RouteReview — the last step before saving a route (RouteGenerator): what the day looks like,
 * why it's built this way (for agent-planned routes), and the save / navigate / publish actions.
 */

import { useRef, useState } from 'react';
import RouteMap from './RouteMap';
import StylePicker from './StylePicker';
import TimeField from './TimeField';
import { googleMapsRouteUrl, type Schedule } from '../utils/routeSchedule';
import { Car, ChevronLeft, Compass, Lightbulb, MapPin, Pencil, X } from 'lucide-react';
import { ROUTE_DESC_MAX, ROUTE_NAME_MAX, routeNameError } from '../utils/validation';

export const TRIP_TYPES = [['יחיד', 'יחיד'], ['זוג', 'זוג'], ['משפחה', 'משפחה'], ['חברים', 'חברים']] as const;
export const TRIP_DIFFICULTIES = [['קל - משפחות', '#16a34a'], ['בינוני', '#d97706'], ['קשה', '#dc2626'], ['מאתגר', '#7c3aed']] as const;

export interface RouteDetails {
  tripType: string;
  /** One to three. */
  tripStyles: string[];
  tripDifficulty: string;
}

const C = { ink: '#1a2e2a', muted: '#64748b', faint: '#94a3b8', line: '#e2e8f0', accent: '#0d9e6e', soft: '#f0fdf8', deep: '#065f46' };
const card: React.CSSProperties = { background: '#fff', borderRadius: 16, padding: '16px', marginBottom: 14, boxShadow: '0 2px 10px rgba(0,0,0,0.05)', direction: 'rtl' };

function Chip({ active, color = C.accent, onClick, children }: Readonly<{ active: boolean; color?: string; onClick: () => void; children: React.ReactNode }>) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active}
      style={{ padding: '6px 14px', borderRadius: 16, border: `2px solid ${active ? color : C.line}`, background: active ? `${color}15` : '#fff', color: active ? color : C.muted, fontFamily: 'Heebo, sans-serif', fontWeight: active ? 700 : 500, fontSize: 12, cursor: 'pointer' }}>
      {children}
    </button>
  );
}


export default function RouteReview({
  schedule, start, description, onDescription, why, warnings, safetyFooter, distanceKm,
  routeName, onRouteName, details, onDetails, onRemove, onEdit, onOpenPlace,
  saving, onSave, onPublish, startTimeEdit,
}: Readonly<{
  schedule: Schedule;
  start: { lat: number; lng: number } | null;
  /** Shown with the route and published with it: the agents' text to start from, or the user's own. */
  description: string;
  onDescription: (v: string) => void;
  why: string | null;
  warnings: string[];
  safetyFooter: string | null;
  /** null when a stop has no coordinates. */
  distanceKm: number | null;
  /** Hand-built routes: changes when the user leaves; every time on the page follows from it. */
  startTimeEdit?: { value: string; onChange: (hhmm: string) => void };
  routeName: string;
  onRouteName: (v: string) => void;
  details: RouteDetails;
  onDetails: (d: RouteDetails) => void;
  /** Only for hand-built routes: agent-planned times would no longer hold. */
  onRemove?: (poiId: string) => void;
  onEdit?: () => void;
  /** Opens a stop's place page (coming back returns to this route). */
  onOpenPlace?: (poiId: string) => void;
  saving: boolean;
  onSave: () => void;
  onPublish: () => void;
}>) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const { stops } = schedule;

  /** A saved route needs a real name (a blank one used to become "מסלול ב..."). */
  const checkName = (): boolean => {
    const err = routeNameError(routeName);
    setNameError(err);
    if (err) {
      nameRef.current?.focus();
      nameRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    return !err;
  };
  const mapsUrl = googleMapsRouteUrl(stops.map(s => ({ lat: s.poi.latitude, lng: s.poi.longitude })), start);

  return (
    <div className="desk-split">
      {/* Title + where it came from */}
      <div style={{ ...card, paddingBottom: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 8 }}>
          <span style={{ fontSize: 11, fontWeight: 800, borderRadius: 999, padding: '3px 10px', background: schedule.planned ? C.soft : '#f1f5f9', color: schedule.planned ? C.deep : C.muted, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            {schedule.planned ? <><span aria-hidden="true">🤖</span> תוכנן ע״י הסוכנים</> : <><MapPin size={12} aria-hidden="true" /> מסלול שבנית · זמנים משוערים</>}
          </span>
          {onEdit && (
            <button type="button" onClick={onEdit} style={{ background: 'none', border: 'none', color: C.accent, fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'Heebo, sans-serif', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <Pencil size={13} aria-hidden="true" /> ערוך עצירות
            </button>
          )}
        </div>
        <label htmlFor="route-name" style={{ display: 'block', fontSize: 12, fontWeight: 700, color: C.muted, marginBottom: 2 }}>שם המסלול *</label>
        <input id="route-name" ref={nameRef} value={routeName} maxLength={ROUTE_NAME_MAX}
          onChange={e => { onRouteName(e.target.value); if (nameError) setNameError(null); }}
          placeholder="למשל: מעיינות בגליל עם הילדים"
          aria-invalid={!!nameError} aria-describedby={nameError ? 'route-name-error' : undefined}
          style={{ width: '100%', border: 'none', borderBottom: `2px dashed ${nameError ? '#dc2626' : C.line}`, outline: 'none', fontSize: 19, fontWeight: 800, color: C.ink, textAlign: 'right', fontFamily: 'Heebo, sans-serif', background: 'transparent', padding: '4px 0', boxSizing: 'border-box' }} />
        {nameError && <div id="route-name-error" role="alert" style={{ fontSize: 12, color: '#dc2626', fontWeight: 700, marginTop: 4 }}>{nameError}</div>}
        <label htmlFor="route-desc" style={{ display: 'block', fontSize: 12, fontWeight: 700, color: C.muted, margin: '14px 0 4px' }}>תיאור המסלול (לא חובה)</label>
        <textarea id="route-desc" value={description} maxLength={ROUTE_DESC_MAX} rows={description.length > 160 ? 5 : 3} onChange={e => onDescription(e.target.value)}
          placeholder="מה מיוחד במסלול? למי הוא מתאים?"
          style={{ width: '100%', border: `1.5px solid ${C.line}`, borderRadius: 12, padding: '10px 12px', fontSize: 14, color: '#334155', lineHeight: 1.7, fontFamily: 'Heebo, sans-serif', background: '#fff', resize: 'vertical', boxSizing: 'border-box' }} />

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', textAlign: 'center', marginTop: 14, gap: 4 }}>
          {[
            [String(stops.length), 'עצירות'],
            [`${schedule.startTime}–${schedule.endTime}`, 'שעות'],
            [schedule.driveMinutes === null ? 'לא זמין' : `${schedule.driveMinutes}`, "דק' נסיעה"],
            [distanceKm === null ? 'לא זמין' : distanceKm.toFixed(1), 'ק"מ'],
          ].map(([v, l]) => (
            <div key={l}>
              <bdi dir="ltr" style={{ display: 'block', fontSize: 16, fontWeight: 800, color: C.accent, fontVariantNumeric: 'tabular-nums' }}>{v}</bdi>
              <div style={{ fontSize: 11, color: C.faint }}>{l}</div>
            </div>
          ))}
        </div>
        {startTimeEdit && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 12, fontSize: 13, color: C.muted }}>
            <span>שעת יציאה</span>
            <TimeField label="שעת יציאה" idPrefix="route-start" value={startTimeEdit.value} onChange={startTimeEdit.onChange}
              style={{ border: `1px solid ${C.line}`, borderRadius: 10, padding: '4px 8px', color: C.ink, background: '#fff' }} />
          </div>
        )}
        {(schedule.driveMinutes === null || distanceKm === null) && (
          <div style={{ fontSize: 12, color: C.faint, textAlign: 'center', marginTop: 8 }}>
            לחלק מהעצירות אין מיקום מדויק, אז אי אפשר לחשב את זמן הנסיעה והמרחק.
          </div>
        )}
      </div>

      {/* Why */}
      {why && (
        <div style={{ ...card, background: C.soft, border: '1px solid #bbf7d0' }}>
          <div style={{ fontSize: 13, fontWeight: 800, color: C.deep, marginBottom: 4 }}>למה בניתי את המסלול ככה</div>
          <div style={{ fontSize: 14, color: C.deep, lineHeight: 1.7 }}>{why}</div>
        </div>
      )}

      {warnings.length > 0 && (
        <div role="note" style={{ ...card, background: '#fffbeb', border: '1px solid #fde68a' }}>
          <div style={{ fontSize: 13, fontWeight: 800, color: '#92400e', marginBottom: 6 }}>שימו לב</div>
          <ul style={{ margin: 0, paddingInlineStart: 18, display: 'grid', gap: 4 }}>
            {warnings.map(w => <li key={w} style={{ fontSize: 13, color: '#92400e', lineHeight: 1.5 }}>{w}</li>)}
          </ul>
        </div>
      )}

      {/* Map */}
      <div className="desk-side desk-map" style={{ marginBottom: 14 }}>
        <RouteMap
          height={300}
          start={start}
          activeId={activeId}
          onSelect={id => setActiveId(String(id))}
          stops={stops.map(s => ({ id: s.poi.id, name: s.poi.name, lat: s.poi.latitude, lng: s.poi.longitude, image: s.poi.main_image, time: s.arrival }))}
        />
      </div>

      {/* Timeline */}
      <div style={card}>
        <div style={{ fontSize: 15, fontWeight: 800, color: C.ink, marginBottom: 12 }}>לוח הזמנים</div>
        {start && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6, fontSize: 13, fontWeight: 700, color: '#2563eb' }}>
            <span aria-hidden="true" style={{ width: 14, height: 14, borderRadius: 7, background: '#2563eb', border: '3px solid #dbeafe' }} />
            <bdi dir="ltr" style={{ fontVariantNumeric: 'tabular-nums' }}>{schedule.startTime}</bdi> יציאה מנקודת ההתחלה
          </div>
        )}
        <ol style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {stops.map((s, i) => {
            const active = activeId === s.poi.id;
            return (
              <li key={s.poi.id}>
                {(i > 0 || start) && s.driveMinutesFromPrev > 0 && (
                  <div style={{ fontSize: 12, color: C.faint, padding: '4px 30px 6px 0', display: 'flex', alignItems: 'center', gap: 5 }}><Car size={13} aria-hidden="true" /> {s.driveMinutesFromPrev} דק' נסיעה</div>
                )}
                <div role="button" tabIndex={0} onClick={() => setActiveId(s.poi.id)} onKeyDown={e => { if (e.key === 'Enter') setActiveId(s.poi.id); }}
                  style={{ display: 'flex', gap: 12, padding: 10, borderRadius: 14, cursor: 'pointer', background: active ? C.soft : 'transparent', outline: active ? `2px solid ${C.accent}` : 'none' }}>
                  <div style={{ width: 28, height: 28, borderRadius: '50%', background: C.accent, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 800, flexShrink: 0 }}>{i + 1}</div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'baseline' }}>
                      <span style={{ fontSize: 15, fontWeight: 800, color: C.ink }}>{s.poi.name}</span>
                      <bdi dir="ltr" style={{ fontSize: 12, fontWeight: 800, color: C.accent, fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>{s.arrival}–{s.departure}</bdi>
                    </div>
                    <div style={{ fontSize: 11, color: C.faint, marginTop: 1 }}>
                      {[s.poi.category, s.slotLabel, `${s.durationMinutes} דק'`].filter(Boolean).join(' · ')}
                    </div>
                    {s.reason && <div style={{ marginTop: 6, fontSize: 12.5, color: C.deep, background: C.soft, borderRadius: 10, padding: '5px 9px', lineHeight: 1.5, display: 'flex', gap: 6 }}><Compass size={14} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" /><span>{s.reason}</span></div>}
                    {s.tip && <div style={{ marginTop: 5, fontSize: 12.5, color: '#92400e', background: '#fffbeb', borderRadius: 10, padding: '5px 9px', lineHeight: 1.5, display: 'flex', gap: 6 }}><Lightbulb size={14} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" /><span>{s.tip}</span></div>}
                    {onOpenPlace && (
                      <button type="button" aria-label={`פרטים על ${s.poi.name}`} onClick={e => { e.stopPropagation(); onOpenPlace(s.poi.id); }}
                        style={{ marginTop: 6, display: 'inline-flex', alignItems: 'center', gap: 2, background: 'none', border: 'none', padding: 0, color: C.accent, fontSize: 12, fontWeight: 800, cursor: 'pointer', fontFamily: 'Heebo, sans-serif' }}>
                        פרטים על המקום <ChevronLeft size={14} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                  {onRemove && (
                    <button type="button" aria-label={`הסר את ${s.poi.name}`} onClick={e => { e.stopPropagation(); onRemove(s.poi.id); }}
                      style={{ alignSelf: 'flex-start', background: 'none', border: 'none', color: C.faint, cursor: 'pointer', padding: 2, display: 'flex' }}><X size={17} aria-hidden="true" /></button>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
        {!schedule.planned && (
          <div style={{ fontSize: 11, color: C.faint, marginTop: 8 }}>הזמנים משוערים: יציאה ב-{schedule.startTime} ונסיעה לפי מרחק. אפשר לבנות עם "בנייה חכמה" כדי לקבל תכנון לפי שעות היום ומזג האוויר.</div>
        )}
      </div>

      {/* Optional details */}
      <details style={{ ...card, padding: '12px 16px' }}>
        <summary style={{ fontSize: 14, fontWeight: 800, color: C.ink, cursor: 'pointer' }}>פרטים נוספים (לא חובה)</summary>
        <div style={{ marginTop: 12, display: 'grid', gap: 12 }}>
          <div>
            <div style={{ fontSize: 12, fontWeight: 700, color: C.muted, marginBottom: 6 }}>סוג הטיול</div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {TRIP_TYPES.map(([id, label]) => <Chip key={id} active={details.tripType === id} onClick={() => onDetails({ ...details, tripType: id })}>{label}</Chip>)}
            </div>
          </div>
          <StylePicker styles={details.tripStyles} onChange={tripStyles => onDetails({ ...details, tripStyles })} />
          <div>
            <div style={{ fontSize: 12, fontWeight: 700, color: C.muted, marginBottom: 6 }}>רמת קושי</div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {TRIP_DIFFICULTIES.map(([d, color]) => <Chip key={d} color={color} active={details.tripDifficulty === d} onClick={() => onDetails({ ...details, tripDifficulty: d })}>{d}</Chip>)}
            </div>
          </div>
        </div>
      </details>

      {safetyFooter && <div style={{ fontSize: 12, color: C.muted, lineHeight: 1.6, margin: '0 4px 14px', direction: 'rtl' }}>{safetyFooter}</div>}

      {/* Actions */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <button type="button" onClick={() => { if (checkName()) onSave(); }} disabled={saving || stops.length === 0}
          style={{ width: '100%', padding: '16px', border: 'none', borderRadius: 18, background: 'linear-gradient(135deg, #0d9e6e, #0bba7e)', color: '#fff', fontSize: 16, fontWeight: 800, cursor: saving ? 'default' : 'pointer', fontFamily: 'Heebo, sans-serif', opacity: saving ? 0.7 : 1, boxShadow: '0 8px 24px rgba(13,158,110,0.25)' }}>
          {saving ? 'שומר...' : 'שמור מסלול'}
        </button>
        <div style={{ display: 'flex', gap: 10 }}>
          {mapsUrl && (
            <a href={mapsUrl} target="_blank" rel="noopener noreferrer"
              style={{ flex: 1, padding: '13px', border: `2px solid ${C.accent}`, borderRadius: 16, background: '#fff', color: C.accent, fontSize: 14, fontWeight: 800, textAlign: 'center', textDecoration: 'none', fontFamily: 'Heebo, sans-serif' }}>
              נווט בכל המסלול
            </a>
          )}
          <button type="button" onClick={() => { if (checkName()) onPublish(); }} disabled={saving}
            style={{ flex: 1, padding: '13px', border: '2px solid #7c3aed', borderRadius: 16, background: '#faf5ff', color: '#7c3aed', fontSize: 14, fontWeight: 800, cursor: 'pointer', fontFamily: 'Heebo, sans-serif' }}>
            פרסם לכולם
          </button>
        </div>
      </div>
    </div>
  );
}
