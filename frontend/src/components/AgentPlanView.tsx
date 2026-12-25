/**
 * AgentPlanView: the trip agents' day plan as a result, before it's saved. The day, map and stops
 * with reasons and tips; "swap" on each stop and "add it anyway" for places left out (times are
 * re-estimated after an edit, with a way back); "tweak the plan" buttons that run it again.
 * Used by the free-text planner and the route planner form. The page renders its own actions
 * (save, publish...) from the edited stops: `children` gets them.
 * The page owns the edits (`edited`, null = the agents' plan as is), so it can keep them when the
 * user opens a place and comes back. Clear them for a new plan: they belong to one plan.
 */

import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeftRight, Droplets, Feather, Flag, Hourglass, House, Navigation, Pin, Plus, Route as RouteIcon, RotateCcw, X, type LucideIcon } from 'lucide-react';
import { toast, type AgentAlternative, type AgentPlan, type AgentPlanStop, type PlanTweak } from '../api';
import { alternativesFor, arrivalAfter, centroid, dayTotals, includeStop, latePin, swapStop } from '../utils/planEdit';
import { CONDITION_LABEL, DROP_LABEL, SLOT_LABEL, planWarnings } from '../utils/planLabels';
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
}

export default function AgentPlanView({
  plan, edited, onEdited, running, tweakRunning, onTweak, resultRef, children,
}: Readonly<{
  plan: AgentPlan;
  edited: AgentPlanStop[] | null;
  onEdited: (stops: AgentPlanStop[] | null) => void;
  running: boolean;
  tweakRunning: PlanTweak | null;
  /** Runs the request again with one change; `near` is the day's middle (for "less driving"). */
  onTweak: (tweak: PlanTweak, near: { lat: number; lng: number } | null) => void;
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

  /** A change that would make a pinned stop late isn't made: the pin's time is the user's. */
  function apply(next: AgentPlanStop[], placeName: string): boolean {
    const late = latePin(next);
    if (late) {
      toast.error(`עם ${placeName} אי אפשר להגיע ל${late.name} עד ${late.arrival}, ולכן המסלול לא השתנה.`);
      return false;
    }
    onEdited(next);
    return true;
  }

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
          הסוכנים לא היו זמינים הפעם, אז בנינו מסלול מהיר מהמקומות המומלצים באזור. אפשר לנסות שוב מאוחר יותר לתכנון מלא.
        </div>
      )}
      <div ref={resultRef} style={card}>
        <div style={{ fontSize: 12, color: C.muted }}>{plan.date && `${formatDate(plan.date)} · `}<bdi dir="ltr">{plan.startTime}–{endTime}</bdi>{plan.sunset && <> · שקיעה <bdi dir="ltr">{plan.sunset}</bdi></>}</div>
        <h2 style={{ fontSize: 21, fontWeight: 800, color: C.ink, margin: '6px 0 8px' }}>{plan.title}</h2>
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
        </div>
      </div>

      {edited && (
        <div role="status" style={{ ...card, padding: '10px 14px', display: 'flex', alignItems: 'center', gap: 10, fontSize: 13, color: '#334155' }}>
          <span style={{ flex: 1 }}>שינית את המסלול. השעות והנסיעות מחושבות מחדש בהערכה.</span>
          <button type="button" onClick={() => { onEdited(null); setSwapFor(null); }}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 4, background: 'none', border: 'none', color: C.accent, fontWeight: 800, cursor: 'pointer', fontSize: 13, fontFamily: 'inherit' }}>
            <RotateCcw size={13} aria-hidden="true" /> חזרה לתוכנית המקורית
          </button>
        </div>
      )}

      {(plan.shortfall || plan.adjusted) && (
        <div role="status" style={{ ...card, background: '#eff6ff', color: '#1e40af', fontSize: 14, lineHeight: 1.6, display: 'grid', gap: 6 }}>
          {plan.shortfall && <div>{plan.shortfall.message}</div>}
          {plan.adjusted && <div>{plan.adjusted}</div>}
        </div>
      )}

      {(plan.pinRisks?.length || plan.conditionsNote || !plan.forecastAvailable || plan.rejected.length > 0 || plan.dropped.length > 0) && (
        <div style={{ ...card, background: C.warnSoft, color: C.warn, fontSize: 14, display: 'grid', gap: 6 }}>
          {plan.pinRisks?.map((r) => <div key={r.key} style={{ fontWeight: 700 }}>{r.message}</div>)}
          {plan.conditionsNote && <div>{plan.conditionsNote}</div>}
          {!plan.forecastAvailable && <div>אין עדיין תחזית לתאריך הזה. כדאי לבדוק שוב קרוב ליום הטיול.</div>}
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

      <RouteMap
        height={300}
        activeId={activeStop}
        start={plan.departure}
        onSelect={(id) => setActiveStop(Number(id))}
        stops={stops.map((s) => ({ id: s.id, name: s.name, lat: s.lat, lng: s.lng, image: s.image, time: s.arrival }))}
      />

      {plan.departure && <DayEdge icon={Navigation} time={plan.departure.time} text={`יציאה מ${plan.departure.label}`} />}

      <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 10 }}>
        {stops.map((s, i) => (
          <li key={s.id} onClick={() => setActiveStop(s.id)} style={{ ...card, display: 'grid', gap: 6, cursor: 'pointer', outline: activeStop === s.id ? `2px solid ${C.accent}` : 'none' }}>
            {(i > 0 || plan.departure) && s.driveMinutesFromPrev > 0 && (
              <div style={{ fontSize: 12, color: C.muted }}><Glyph e="🚗" /> {s.driveMinutesFromPrev} דק׳ נסיעה ({s.distanceFromPrevKm} ק״מ){waitText(s)}</div>
            )}
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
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
              {alternatives.length > 0 && !s.pinnedKey && (
                <button type="button" aria-expanded={swapFor === s.id} aria-label={`החלף את ${s.name}`}
                  onClick={(e) => { e.stopPropagation(); setSwapFor(swapFor === s.id ? null : s.id); }}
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
          </li>
        ))}
      </ol>

      {home && (
        <DayEdge
          icon={isReturn(plan) ? House : Flag} time={home.time}
          text={isReturn(plan) ? `חזרה ל${home.label}` : `סיום ב${home.label}`}
          drive={`${edited ? 'כ-' : ''}${home.driveMinutes} דק׳ נסיעה (${home.distanceKm} ק״מ)`}
        />
      )}

      <div style={{ ...card, display: 'grid', gap: 10 }}>
        <div style={{ fontSize: 14, fontWeight: 800, color: C.ink }}>לכוונן את התוכנית</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {TWEAKS.map(({ id, label, icon: Icon }) => (
            <button key={id} type="button" disabled={running} onClick={() => onTweak(id, id === 'less_driving' ? centroid(stops) : null)}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: '#fff', border: `1.5px solid ${C.line}`, color: '#334155', borderRadius: 999, padding: '7px 14px', fontSize: 13, fontWeight: 700, cursor: running ? 'default' : 'pointer', fontFamily: 'inherit' }}>
              <Icon size={14} aria-hidden="true" color={C.accent} /> {tweakRunning === id ? 'מכוונן…' : label}
            </button>
          ))}
        </div>
        <div style={{ fontSize: 12, color: C.muted }}>כל כיוונון בונה את היום מחדש ונספר כאחד מהתכנונים היומיים שלך.</div>
      </div>

      <div style={{ ...card, fontSize: 13, color: C.muted, lineHeight: 1.6 }}>{plan.safetyFooter}</div>

      {children({ stops, edited: !!edited, warnings: planWarnings(plan, stops), driveMinutes: totals.driveMinutes, distanceKm: totals.km })}
    </>
  );
}

function waitText(s: AgentPlanStop): string {
  if (s.waitMinutes <= 0) return '';
  return s.slot === 'sunset' && !s.pinnedKey ? ` · המתנה ${s.waitMinutes} דק׳ לשקיעה` : ` · ${s.waitMinutes} דק׳ פנויות לפני העצירה`;
}

const isReturn = ({ departure: d, arrivalHome: h }: AgentPlan) => !!d && !!h && d.lat === h.lat && d.lng === h.lng;

/** Where the day starts or ends: a slim row before the first stop and after the last. */
function DayEdge({ icon: Icon, time, text, drive }: Readonly<{ icon: LucideIcon; time: string; text: string; drive?: string }>) {
  return (
    <div style={{ ...card, padding: '12px 18px', display: 'grid', gap: 4 }}>
      {drive && <div style={{ fontSize: 12, color: C.muted }}><Glyph e="🚗" /> {drive}</div>}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <bdi dir="ltr" style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 800, color: '#2563eb', fontSize: 15, minWidth: 48 }}>{time}</bdi>
        <Icon size={16} color="#2563eb" aria-hidden="true" style={{ flexShrink: 0 }} />
        <span style={{ fontSize: 15, fontWeight: 700, color: C.ink }}>{text}</span>
      </div>
    </div>
  );
}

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
              {a.category} · {a.km} ק״מ מכאן · כ-{a.visitMinutes} דק׳{a.kind !== 'spare' ? ` · ${ALT_NOTE[a.kind]}` : ''}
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
