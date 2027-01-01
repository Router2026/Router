/**
 * AgentPlanView: the trip agents' day plan as a result, before it's saved. The day, map and stops
 * with reasons and tips; "swap" on each stop and "add it anyway" for places left out (times are
 * re-estimated after an edit, with a way back); "tweak the plan" buttons that run it again.
 * Used by the free-text planner and the route planner form. The page renders its own actions
 * (save, publish...) from the edited stops: `children` gets them.
 * The page owns the edits (`edited`, null = the agents' plan as is), so it can keep them when the
 * user opens a place and comes back. Clear them for a new plan: they belong to one plan.
 */

import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CalendarClock, MessageSquareWarning, ArrowDown, ArrowLeftRight, ArrowUp, Clock, Droplets, Feather, Flag, GripVertical, Hourglass, House, Navigation, Pencil, Pin, Plus, Route as RouteIcon, RotateCcw, Trash2, TriangleAlert, X } from 'lucide-react';
import { toast, type AgentAlternative, type AgentPlan, type AgentPlanStop, type PlanTweak, type Revision } from '../api';
import {
  addStop, alternativesFor, arrivalAfter, centroid, dayProblems, dayTotals, editStop, includeStop, isFixed, lateStops, MAX_DAY_STOPS, moveStop, removeStop, swapStop,
} from '../utils/planEdit';
import { hasEdits } from '../utils/planRevision';
import { useDragReorder } from '../hooks/useDragReorder';
import ReviseBox, { RevisionSummary } from './planner/ReviseBox';
import StopForm, { type StopDraft } from './planner/StopForm';
import { CONDITION_LABEL, DROP_LABEL, SLOT_LABEL, openUnmet, planWarnings } from '../utils/planLabels';
import { stayText } from '../utils/stayText';
import DayEdge from './DayEdge';
import { samePoint } from '../utils/savedTrip';
import { formatReportAge } from '../utils/reportAge';
import { wazeUrl } from '../utils/dayShare';
import PlanCheckCard from './PlanCheckCard';
import RouteMap from './RouteMap';
import Glyph from './Glyph';

/** "Tweak the plan" buttons: the same request again with one change. Each counts as a plan. */
const TWEAKS: { id: PlanTweak; label: string; icon: typeof Feather }[] = [
  { id: 'less_driving', label: 'פחות נסיעה', icon: RouteIcon },
  { id: 'easier', label: 'קל יותר', icon: Feather },
  { id: 'more_water', label: 'יותר מים', icon: Droplets },
  { id: 'shorter', label: 'יום קצר יותר', icon: Hourglass },
];

const ALT_NOTE: Record<AgentAlternative['kind'], string> = { spare: '', dropped: 'לא נכנס ליום', rejected: 'מזג האוויר' };

const C = { ink: '#0f172a', muted: '#64748b', line: '#e2e8f0', accent: '#0d9e6e', accentSoft: '#f0fdf8', warn: '#b45309', warnSoft: '#fffbeb' };
const card: React.CSSProperties = { background: '#fff', borderRadius: 18, boxShadow: '0 4px 20px rgba(15,23,42,0.06)', padding: '18px 18px', direction: 'rtl' };

function formatDate(iso: string): string {
  const d = new Date(`${iso}T12:00:00`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'long' });
}

export interface PlanEdits {
  /** The day as shown: the agents' stops, or the user's edit of them. */
  stops: AgentPlanStop[];
  edited: boolean;
  /** Left-out lines for saving (places added back are not "left out"). */
  warnings: string[];
  driveMinutes: number;
  distanceKm: number;
  /** When the day ends, and the drive to where it ends (when it ends at a chosen place). */
  endTime: string;
  home?: AgentPlan['arrivalHome'];
  /** Why this day can't be saved as it is (Hebrew), or null. */
  blocked: string | null;
}

/** Editing every stop by hand and updating the day with the agent (the route planner form only). */
export interface PlanEditor {
  /** The hour the user asked to finish by, and the fewest stops they asked for. */
  dayEnd: string;
  minStops: number;
  onRevise: (stops: AgentPlanStop[], instruction: string) => Promise<boolean>;
  onCancelRevise: () => void;
  revising: boolean;
  error: string | null;
  /** What the last update changed, and a way back from it. */
  revision?: Revision;
  onUndo?: () => void;
  /** The conversation page words the update as a conversation. */
  chat?: boolean;
}

/** The stop form: an existing stop's id, or 'new'. */
type OpenForm = { id: number | 'new'; draft: StopDraft };

export default function AgentPlanView({
  plan, edited, onEdited, running, tweakRunning, onTweak, editor, resultRef, children,
}: Readonly<{
  plan: AgentPlan;
  edited: AgentPlanStop[] | null;
  onEdited: (stops: AgentPlanStop[] | null) => void;
  running: boolean;
  tweakRunning: PlanTweak | null;
  /** Runs the request again with one change; `near` is the day's middle (for "less driving"). */
  onTweak: (tweak: PlanTweak, near: { lat: number; lng: number } | null) => void;
  editor?: PlanEditor;
  resultRef?: React.Ref<HTMLDivElement>;
  children: (edits: PlanEdits) => React.ReactNode;
}>) {
  const navigate = useNavigate();
  const [activeStop, setActiveStop] = useState<number | null>(null);
  const [swapFor, setSwapFor] = useState<number | null>(null);
  const [confirmAdd, setConfirmAdd] = useState<number | null>(null);

  const stops = edited ?? plan.stops;
  const dayStart = plan.stops[0]?.arrival ?? plan.startTime;
  const alternatives = plan.alternatives ?? [];
  const altById = new Map(alternatives.map((a) => [a.id, a]));
  const inDay = new Set(stops.map((s) => s.id));
  const home = edited ? arrivalAfter(stops, plan.arrivalHome) : plan.arrivalHome;
  const endTime = edited ? home?.time ?? stops.at(-1)?.departure ?? plan.endTime : plan.endTime;
  const totals = edited ? dayTotals(stops, home) : { driveMinutes: plan.totalDriveMinutes, km: plan.totalDistanceKm };

  // With a check, the missing forecast is said there.
  const noForecastLine = !plan.forecastAvailable && !plan.check;

  const [form, setForm] = useState<OpenForm | null>(null);
  const problems = editor && edited ? dayProblems(stops, { departure: plan.departure, home, dayEnd: editor.dayEnd, minStops: editor.minStops }) : { blocking: [], notes: [] };
  /** The day must not change under an update that is on its way. */
  const locked = running || !!editor?.revising;
  function move(from: number, to: number) {
    if (locked) return;
    onEdited(moveStop(stops, from, to, dayStart, plan.departure));
  }

  const listRef = useRef<HTMLOListElement>(null);
  const { grab, follow, drop, cancel, dragging, dropSide } = useDragReorder(listRef, move);

  /** Swapping or adding a suggestion never makes a stop at a fixed time late: that time is the user's. */
  function apply(next: AgentPlanStop[], placeName: string): boolean {
    const late = lateStops(next, plan.departure);
    if (late.length > lateStops(stops, plan.departure).length) {
      toast.error(`עם ${placeName} אי אפשר להגיע ל${late[0].name} עד ${late[0].arrival}, ולכן המסלול לא השתנה.`);
      return false;
    }
    onEdited(next);
    return true;
  }

  function openForm(s: AgentPlanStop) {
    setSwapFor(null);
    setForm({
      id: s.id,
      draft: {
        place: { locationId: s.id > 0 ? s.id : null, name: s.name, lat: s.lat, lng: s.lng, category: s.category, region: s.region ?? undefined, image: s.image ?? undefined },
        start: s.arrival, minutes: s.visitMinutes,
        // A pinned stop always has its time.
        ...(s.pinnedKey ? {} : { flexible: !isFixed(s) }),
      },
    });
  }

  /** Saved as asked, even when it clashes: the problem is shown and the user decides what gives. */
  function saveForm() {
    if (!form?.draft.place) return;
    const { draft, id } = form;
    const place = { ...draft.place!, name: draft.place!.name.trim() };
    if (place.locationId && place.locationId !== id && inDay.has(place.locationId)) {
      toast.error(`${place.name} כבר במסלול.`);
      return;
    }
    const values = { place, start: draft.flexible ? null : draft.start, minutes: draft.minutes };
    onEdited(id === 'new' ? addStop(stops, values, dayStart, plan.departure) : editStop(stops, id, values, dayStart, plan.departure));
    setForm(null);
  }

  const stopForm = form && (
    <StopForm draft={form.draft} center={centroid(stops) ?? { lat: 32, lng: 34.9 }} onChange={(draft) => setForm({ ...form, draft })} onSave={saveForm} onCancel={() => setForm(null)} />
  );
  let blocked: string | null = null;
  if (form) blocked = 'יש עצירה פתוחה לעריכה. צריך לשמור או לבטל אותה קודם.';
  else if (problems.blocking.length) blocked = 'צריך לסדר את השעות לפני ששומרים את המסלול.';

  function swap(stopId: number, alt: AgentAlternative) {
    if (!apply(swapStop(stops, stopId, alt, dayStart, plan.departure), alt.name)) return;
    setSwapFor(null);
    setActiveStop(alt.id);
  }

  function addAnyway(id: number) {
    const alt = altById.get(id);
    if (!alt) return;
    setConfirmAdd(null);
    if (!apply(includeStop(stops, alt, dayStart, plan.departure), alt.name)) return;
    setActiveStop(id);
  }

  return (
    <>
      {plan.source === 'backup' && (
        <div role="status" style={{ ...card, background: '#eff6ff', color: '#1e40af', fontSize: 14, lineHeight: 1.6 }}>
          התכנון המלא לא היה זמין הפעם, אז בנינו מסלול מהיר מהמקומות המומלצים באזור. אפשר לנסות שוב מאוחר יותר לתכנון מלא.
        </div>
      )}
      <div ref={resultRef} style={card}>
        <div style={{ fontSize: 12, color: C.muted }}>{plan.date && `${formatDate(plan.date)} · `}<bdi dir="ltr">{plan.startTime}–{endTime}</bdi>{plan.sunset && <> · שקיעה <bdi dir="ltr">{plan.sunset}</bdi></>}</div>
        <h2 style={{ fontSize: 21, fontWeight: 800, color: C.ink, margin: '6px 0 8px' }}>{plan.title}</h2>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 16px', margin: '0 0 10px', fontSize: 15, fontWeight: 800, color: C.ink }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Navigation size={15} color={C.accent} aria-hidden="true" /> יציאה <bdi dir="ltr">{plan.departure?.time ?? plan.startTime}</bdi></span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><House size={15} color={C.accent} aria-hidden="true" /> {home && isReturn(plan) ? 'חזרה צפויה' : 'סיום צפוי'} <bdi dir="ltr">{endTime}</bdi></span>
        </div>
        <p style={{ fontSize: 15, color: '#334155', lineHeight: 1.7, margin: 0 }}>{plan.overview}</p>
        {plan.why && (
          <div style={{ marginTop: 10, background: C.accentSoft, borderRadius: 12, padding: '10px 12px', fontSize: 14, color: '#065f46', lineHeight: 1.7 }}>
            <strong>למה בניתי ככה: </strong>{plan.why}
          </div>
        )}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, marginTop: 12, fontSize: 13, color: C.muted }}>
          <span>{stops.length} עצירות</span>
          <span>{edited ? `כ-${totals.driveMinutes}` : totals.driveMinutes} דק׳ נסיעה</span>
          <span>{edited ? `כ-${totals.km}` : totals.km} ק״מ</span>
          {(edited || plan.travelSource === 'estimate') && <span>זמני הנסיעה הם הערכה, בלי פקקים</span>}
        </div>
        {!!plan.notes?.length && (
          <ul style={{ margin: '10px 0 0', padding: 0, listStyle: 'none', display: 'grid', gap: 4, fontSize: 13, color: C.muted, lineHeight: 1.5 }}>
            {plan.notes.map((n) => <li key={n}>{n}</li>)}
          </ul>
        )}
      </div>

      {editor?.revision && !edited && <RevisionSummary revision={editor.revision} onUndo={locked ? undefined : editor.onUndo} />}

      {edited && (
        <div role="status" style={{ ...card, padding: '10px 14px', display: 'flex', alignItems: 'center', gap: 10, fontSize: 13, color: '#334155' }}>
          <span style={{ flex: 1 }}>שינית את המסלול. השעות והנסיעות מחושבות מחדש בהערכה.</span>
          <button type="button" disabled={locked} onClick={() => { onEdited(null); setSwapFor(null); setForm(null); }}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 4, background: 'none', border: 'none', color: C.accent, fontWeight: 800, cursor: 'pointer', fontSize: 13, fontFamily: 'inherit' }}>
            <RotateCcw size={13} aria-hidden="true" /> חזרה לתוכנית המקורית
          </button>
        </div>
      )}

      {problems.blocking.length + problems.notes.length > 0 && (
        <div role="alert" style={{ ...card, padding: '12px 16px', fontSize: 14, lineHeight: 1.55, display: 'grid', gap: 6, ...(problems.blocking.length ? { background: '#fef2f2', color: '#b91c1c' } : { background: C.warnSoft, color: C.warn }) }}>
          {[...problems.blocking, ...problems.notes].map((text) => (
            <div key={text} style={{ display: 'flex', gap: 7 }}><TriangleAlert size={16} aria-hidden="true" style={{ flexShrink: 0, marginTop: 3 }} /><span>{text}</span></div>
          ))}
        </div>
      )}

      {!edited && (plan.shortfall || plan.adjusted) && (
        <div role="status" style={{ ...card, background: '#eff6ff', color: '#1e40af', fontSize: 14, lineHeight: 1.6, display: 'grid', gap: 6 }}>
          {plan.shortfall && <div>{plan.shortfall.message}</div>}
          {plan.adjusted && <div>{plan.adjusted}</div>}
        </div>
      )}

      <PlanCheckCard unmet={openUnmet(plan, stops)} edited={!!edited} />

      {(plan.pinRisks?.length || plan.conditionsNote || noForecastLine || plan.rejected.length > 0 || plan.dropped.length > 0) && (
        <div style={{ ...card, background: C.warnSoft, color: C.warn, fontSize: 14, display: 'grid', gap: 6 }}>
          {plan.pinRisks?.map((r) => <div key={r.key} style={{ fontWeight: 700 }}>{r.message}</div>)}
          {plan.conditionsNote && <div>{plan.conditionsNote}</div>}
          {noForecastLine && <div>אין עדיין תחזית לתאריך הזה. כדאי לבדוק שוב קרוב ליום הטיול.</div>}
          {plan.rejected.filter((r) => !inDay.has(r.id)).map((r) => (
            <LeftOut key={`r${r.id}`} text={`${r.name} לא נכלל: ${r.codes.map((c) => CONDITION_LABEL[c] ?? c).join(', ')}`}
              canAdd={altById.has(r.id)} confirming={confirmAdd === r.id} risky
              onAdd={() => setConfirmAdd(r.id)} onConfirm={() => addAnyway(r.id)} onCancel={() => setConfirmAdd(null)} />
          ))}
          {plan.dropped.filter((d) => !inDay.has(d.id)).map((d) => (
            <LeftOut key={`d${d.id}`} text={`${d.name} לא נכנס ליום: ${DROP_LABEL[d.reason] ?? d.reason}`}
              canAdd={altById.has(d.id)} confirming={confirmAdd === d.id}
              onAdd={() => addAnyway(d.id)} onConfirm={() => addAnyway(d.id)} onCancel={() => setConfirmAdd(null)} />
          ))}
        </div>
      )}

      <div className="desk-side desk-map"><RouteMap
        height={300}
        activeId={activeStop}
        start={plan.departure}
        onSelect={(id) => setActiveStop(Number(id))}
        stops={stops.map((s) => ({ id: s.id, name: s.name, lat: s.lat, lng: s.lng, image: s.image, time: s.arrival }))}
      /></div>

      {plan.departure && <DayEdge icon={Navigation} time={plan.departure.time} text={`יציאה מ${plan.departure.label}`} />}

      <ol ref={listRef} style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 10 }}>
        {stops.map((s, i) => (
          <li key={s.id} onClick={() => setActiveStop(s.id)} style={{ ...card, display: 'grid', gap: 6, cursor: 'pointer', outline: activeStop === s.id ? `2px solid ${C.accent}` : 'none', opacity: dragging === i ? 0.45 : 1, ...dropLine(dropSide(i, stops.length)) }}>
            {(i > 0 || plan.departure) && s.driveMinutesFromPrev > 0 && (
              <div style={{ fontSize: 12, color: C.muted }}><Glyph e="🚗" /> {s.driveMinutesFromPrev} דק׳ נסיעה ({s.distanceFromPrevKm} ק״מ){waitText(s)}</div>
            )}
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
              <bdi dir="ltr" style={{ unicodeBidi: 'isolate', fontVariantNumeric: 'tabular-nums', fontWeight: 800, color: C.accent, fontSize: 15, minWidth: 92 }}>{s.arrival}–{s.departure}</bdi>
              {s.id > 0 ? (
                <button type="button" onClick={() => navigate(`/POIDetail?id=${s.id}`)}
                  style={{ flex: 1, background: 'none', border: 'none', padding: 0, fontSize: 16, fontWeight: 800, color: C.ink, cursor: 'pointer', textAlign: 'right', fontFamily: 'inherit' }}>{s.name}</button>
              ) : <span style={{ flex: 1, fontSize: 16, fontWeight: 800, color: C.ink }}>{s.name}</span>}
              {s.pinnedKey && (
                <span title="עצירה שקבעת: המקום והשעה לא משתנים" style={{ display: 'inline-flex', alignItems: 'center', gap: 4, alignSelf: 'center', background: C.accentSoft, color: '#047857', borderRadius: 999, padding: '4px 10px', fontSize: 12, fontWeight: 800 }}>
                  <Pin size={13} aria-hidden="true" /> נעוצה
                </span>
              )}
              {s.mustKey && !s.pinnedKey && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, alignSelf: 'center', background: C.accentSoft, color: '#047857', borderRadius: 999, padding: '4px 10px', fontSize: 12, fontWeight: 800 }}>
                  <Pin size={13} aria-hidden="true" /> העצירה שביקשת
                </span>
              )}
              {!s.pinnedKey && isFixed(s) && (
                <span title="שעה שקבעת" style={{ display: 'inline-flex', alignItems: 'center', gap: 4, alignSelf: 'center', color: '#047857', fontSize: 12, fontWeight: 800 }}>
                  <Clock size={13} aria-hidden="true" /> שעה קבועה
                </span>
              )}
              {alternatives.length > 0 && !s.pinnedKey && !locked && (
                <button type="button" aria-expanded={swapFor === s.id} aria-label={`החלף את ${s.name}`}
                  onClick={(e) => { e.stopPropagation(); setForm(null); setSwapFor(swapFor === s.id ? null : s.id); }}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 4, alignSelf: 'center', background: swapFor === s.id ? C.accentSoft : '#fff', border: `1px solid ${swapFor === s.id ? C.accent : C.line}`, color: C.accent, borderRadius: 999, padding: '4px 10px', fontSize: 12, fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit' }}>
                  <ArrowLeftRight size={13} aria-hidden="true" /> החלף
                </button>
              )}
            </div>
            <div style={{ fontSize: 12, color: C.muted, display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <span>{s.category}</span>
              {s.region && <span>· {s.region}</span>}
              <span>· {SLOT_LABEL[s.slot]}</span>
              {s.difficulty === 'מאתגר' && <span>· מאתגר</span>}
              {s.hasWater && s.category !== 'מים' && <span>· מים</span>}
              {s.hasShade && <span>· צל</span>}
              {s.accessible && <span>· נגיש</span>}
            </div>
            {s.reason && <div style={{ fontSize: 13, color: '#065f46', background: C.accentSoft, borderRadius: 10, padding: '6px 10px', lineHeight: 1.5 }}><Glyph e="🧭" /> {s.reason}</div>}
            {s.tip && <div style={{ fontSize: 14, color: '#334155', lineHeight: 1.6 }}><Glyph e="💡" /> {s.tip}</div>}
            {s.hours && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: C.muted }}>
                <CalendarClock size={14} aria-hidden="true" /> פתוח באותו יום: <bdi dir="ltr">{s.hours}</bdi>
              </div>
            )}
            {s.reports?.map((r) => (
              <div key={r.date + r.text} style={{ display: 'flex', gap: 6, fontSize: 13, lineHeight: 1.5, color: r.danger ? '#b91c1c' : '#334155' }}>
                <MessageSquareWarning size={14} aria-hidden="true" style={{ flexShrink: 0, marginTop: 3 }} />
                <span>{formatReportAge(r.date) || r.date}, מטייל דיווח: {r.text}</span>
              </div>
            ))}
            <a href={wazeUrl(s.lat, s.lng)} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} aria-label={`ניווט ל${s.name}`}
              style={{ justifySelf: 'start', display: 'inline-flex', alignItems: 'center', gap: 5, minHeight: 36, fontSize: 13, fontWeight: 800, color: '#047857', textDecoration: 'none' }}>
              <Navigation size={14} aria-hidden="true" /> ניווט לכאן
            </a>
            {s.conditions.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {s.conditions.map((c) => (
                  <span key={c} style={{ background: C.warnSoft, color: C.warn, borderRadius: 999, padding: '2px 8px', fontSize: 11, fontWeight: 700 }}>{CONDITION_LABEL[c] ?? c}</span>
                ))}
              </div>
            )}
            {swapFor === s.id && (
              <SwapPanel options={alternativesFor(s, stops, alternatives)} onPick={(a) => swap(s.id, a)} onClose={() => setSwapFor(null)} />
            )}
            {editor && form?.id === s.id && <div onClick={(e) => e.stopPropagation()} style={{ cursor: 'default' }}>{stopForm}</div>}
            {editor && form?.id !== s.id && (
              <div onClick={(e) => e.stopPropagation()} style={{ display: 'flex', alignItems: 'center', gap: 6, borderTop: `1px solid ${C.line}`, paddingTop: 8, marginTop: 2, cursor: 'default' }}>
                <span onPointerDown={(e) => grab(e, i)} onPointerMove={follow} onPointerUp={drop} onPointerCancel={cancel}
                  aria-hidden="true" title="גרירה לשינוי הסדר" style={{ ...tool, touchAction: 'none', cursor: dragging === null ? 'grab' : 'grabbing', border: 'none', ...(locked ? { visibility: 'hidden' } : {}) }}><GripVertical size={18} /></span>
                <button type="button" disabled={locked || i === 0} onClick={() => move(i, i - 1)} aria-label={`להקדים את ${s.name}`} style={toolStyle(locked || i === 0)}><ArrowUp size={16} aria-hidden="true" /></button>
                <button type="button" disabled={locked || i === stops.length - 1} onClick={() => move(i, i + 1)} aria-label={`לאחר את ${s.name}`} style={toolStyle(locked || i === stops.length - 1)}><ArrowDown size={16} aria-hidden="true" /></button>
                <button type="button" disabled={locked} onClick={() => openForm(s)} aria-label={`עריכת ${s.name}`} style={{ ...toolStyle(locked), width: 'auto', padding: '0 12px', gap: 5, marginInlineStart: 'auto', fontSize: 13, fontWeight: 800 }}><Pencil size={14} aria-hidden="true" /> עריכה</button>
                <button type="button" disabled={locked || stops.length === 1} onClick={() => onEdited(removeStop(stops, s.id, dayStart, plan.departure))} aria-label={`הסרת ${s.name}`} style={toolStyle(locked || stops.length === 1)}><Trash2 size={15} aria-hidden="true" /></button>
              </div>
            )}
          </li>
        ))}
      </ol>

      {editor && form?.id === 'new' && <div style={card}>{stopForm}</div>}
      {editor && !form && stops.length < MAX_DAY_STOPS && (
        <button type="button" disabled={locked} onClick={() => { setSwapFor(null); setForm({ id: 'new', draft: { place: null, start: '12:00', minutes: 60, flexible: true } }); }}
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, padding: 13, border: '1.5px dashed #6ee7b7', borderRadius: 14, background: C.accentSoft, color: '#047857', fontSize: 14, fontWeight: 800, cursor: locked ? 'default' : 'pointer', fontFamily: 'inherit' }}>
          <Plus size={16} aria-hidden="true" /> הוספת עצירה
        </button>
      )}

      {home && (
        <DayEdge
          icon={isReturn(plan) ? House : Flag} time={home.time}
          text={isReturn(plan) ? `חזרה ל${home.label}` : `סיום ב${home.label}`}
          drive={`${edited ? 'כ-' : ''}${home.driveMinutes} דק׳ נסיעה (${home.distanceKm} ק״מ)`}
        />
      )}

      {editor && (
        <ReviseBox chat={editor.chat} edited={!!edited || hasEdits(plan, stops)} busy={editor.revising} disabled={running || !!form} error={editor.error}
          onRevise={(text) => { setSwapFor(null); return editor.onRevise(stops, text); }} onCancel={editor.onCancelRevise} />
      )}

      <div style={{ ...card, display: 'grid', gap: 10 }}>
        <div style={{ fontSize: 14, fontWeight: 800, color: C.ink }}>לכוונן את התוכנית</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {TWEAKS.map(({ id, label, icon: Icon }) => (
            <button key={id} type="button" disabled={locked} onClick={() => onTweak(id, id === 'less_driving' ? centroid(stops) : null)}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: '#fff', border: `1.5px solid ${C.line}`, color: '#334155', borderRadius: 999, padding: '7px 14px', fontSize: 13, fontWeight: 700, cursor: running ? 'default' : 'pointer', fontFamily: 'inherit' }}>
              <Icon size={14} aria-hidden="true" color={C.accent} /> {tweakRunning === id ? 'מכוונן…' : label}
            </button>
          ))}
        </div>
        <div style={{ fontSize: 12, color: C.muted }}>כל כיוונון בונה את היום מחדש ונספר כאחד מתכנוני ה־AI של החודש.</div>
      </div>

      <div style={{ ...card, fontSize: 13, color: C.muted, lineHeight: 1.6 }}>{plan.safetyFooter}</div>

      {children({ stops, edited: !!edited, warnings: planWarnings(plan, stops), driveMinutes: totals.driveMinutes, distanceKm: totals.km, endTime, home, blocked })}
    </>
  );
}

const tool: React.CSSProperties = { width: 36, height: 36, border: `1px solid ${C.line}`, borderRadius: 10, background: '#fff', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: 0, color: C.muted, fontFamily: 'inherit', flexShrink: 0 };
const toolStyle = (off: boolean): React.CSSProperties => ({ ...tool, cursor: off ? 'default' : 'pointer', color: off ? '#cbd5e1' : C.muted });

/** The line between two cards where a dragged stop would land. */
function dropLine(side: 'before' | 'after' | null): React.CSSProperties {
  if (!side) return {};
  return { boxShadow: `0 ${side === 'before' ? -6 : 6}px 0 -2px ${C.accent}` };
}

function waitText(s: AgentPlanStop): string {
  if (s.waitMinutes <= 0) return '';
  return s.slot === 'sunset' && !s.pinnedKey ? ` · המתנה ${s.waitMinutes} דק׳ לשקיעה` : ` · ${s.waitMinutes} דק׳ פנויות לפני העצירה`;
}

const isReturn = (p: AgentPlan) => samePoint(p.departure, p.arrivalHome);

/** Up to 5 places to put instead of a stop, nearest first. */
function SwapPanel({ options, onPick, onClose }: Readonly<{
  options: (AgentAlternative & { km: number })[];
  onPick: (a: AgentAlternative) => void;
  onClose: () => void;
}>) {
  return (
    <div onClick={(e) => e.stopPropagation()} style={{ background: '#f8fafc', borderRadius: 12, padding: 10, display: 'grid', gap: 6 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <span style={{ fontSize: 12, fontWeight: 800, color: C.muted }}>במקום זה, אפשר:</span>
        <button type="button" onClick={onClose} aria-label="סגור"
          style={{ background: 'none', border: 'none', padding: 2, cursor: 'pointer', color: C.muted, display: 'flex' }}><X size={15} aria-hidden="true" /></button>
      </div>
      {options.length === 0 && <div style={{ fontSize: 13, color: C.muted }}>אין כרגע מקומות מתאימים להחלפה. אפשר לנסות "לכוונן את התוכנית" למטה.</div>}
      {options.map((a) => (
        <button key={a.id} type="button" onClick={() => onPick(a)}
          style={{ display: 'flex', alignItems: 'center', gap: 10, background: '#fff', border: `1px solid ${C.line}`, borderRadius: 10, padding: '8px 10px', cursor: 'pointer', textAlign: 'right', fontFamily: 'inherit' }}>
          {a.image
            ? <img src={a.image} alt="" loading="lazy" style={{ width: 40, height: 40, borderRadius: 8, objectFit: 'cover', flexShrink: 0 }} />
            : <span aria-hidden="true" style={{ width: 40, height: 40, borderRadius: 8, background: C.accentSoft, flexShrink: 0 }} />}
          <span style={{ flex: 1, minWidth: 0 }}>
            <span style={{ display: 'block', fontSize: 14, fontWeight: 800, color: C.ink }}>{a.name}</span>
            <span style={{ display: 'block', fontSize: 12, color: C.muted }}>
              {a.category} · {a.km} ק״מ מכאן · {stayText(a.visitMinutes)}{a.kind !== 'spare' ? ` · ${ALT_NOTE[a.kind]}` : ''}
              {a.hasShade ? ' · צל' : ''}{a.accessible ? ' · נגיש' : ''}
            </span>
          </span>
          <ArrowLeftRight size={15} aria-hidden="true" color={C.accent} />
        </button>
      ))}
    </div>
  );
}

/** A place left out of the day, with "add it anyway" (a weather risk asks once more first). */
function LeftOut({ text, canAdd, risky, confirming, onAdd, onConfirm, onCancel }: Readonly<{
  text: string; canAdd: boolean; risky?: boolean; confirming: boolean;
  onAdd: () => void; onConfirm: () => void; onCancel: () => void;
}>) {
  const btn: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 4, borderRadius: 999, padding: '3px 10px', fontSize: 12, fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit' };
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
      <span style={{ flex: '1 1 200px' }}>{text}</span>
      {canAdd && !confirming && (
        <button type="button" onClick={onAdd} style={{ ...btn, background: '#fff', border: `1px solid ${C.warn}`, color: C.warn }}>
          <Plus size={12} aria-hidden="true" /> הוסף בכל זאת
        </button>
      )}
      {confirming && risky && (
        <span role="alert" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span style={{ fontSize: 12, fontWeight: 700 }}>זה עלול להיות מסוכן ביום הזה. בטוח?</span>
          <button type="button" onClick={onConfirm} style={{ ...btn, background: C.warn, border: 'none', color: '#fff' }}>כן, הוסף</button>
          <button type="button" onClick={onCancel} style={{ ...btn, background: 'none', border: 'none', color: C.warn }}>ביטול</button>
        </span>
      )}
    </div>
  );
}
