/**
 * AgentPlanner — free-text request → a full day plan by the six trip agents (any signed-in user).
 * Streams progress from POST /api/ai/trip-agents, then shows the plan and hands the stops to
 * RouteGenerator (same state shape the Trip Bucket uses) for the map and saving.
 */
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { streamTripAgents, ApiError, type AgentAlternative, type AgentEvent, type AgentPlan, type AgentPlanStop, type PlanTweak, type POI } from '../api';
import { alternativesFor, centroid, dayTotals, includeStop, swapStop } from '../utils/planEdit';
import { ArrowLeftRight, Droplets, Feather, Hourglass, Plus, Route as RouteIcon, RotateCcw, X } from 'lucide-react';
import AgentWorkflow from '../components/AgentWorkflow';
import { useAgentRun } from '../hooks/useAgentRun';
import { FREE_TEXT_AGENTS } from '../utils/agents';
import RouteMap from '../components/RouteMap';
import Glyph from '../components/Glyph';

const EXAMPLES = [
  'בא לי מסלול מים בצפון',
  'טיול קל עם עגלה ליד ירושלים בשבת, 3 עצירות',
  'מסלול מאתגר במדבר ליד מצפה רמון מחר ב-6 בבוקר',
  'יום בגליל המערבי עם תצפית לשקיעה',
];

const SLOT_LABEL: Record<AgentPlanStop['slot'], string> = { morning: 'בוקר', midday: 'צהריים', afternoon: 'אחר הצהריים', sunset: 'שקיעה' };

const CONDITION_LABEL: Record<string, string> = {
  flash_flood_risk: 'סכנת שיטפונות', heavy_rain_streams: 'גשם כבד', rain: 'צפוי גשם',
  extreme_heat_hard_hike: 'חום כבד', extreme_heat_exposed: 'חום כבד בלי צל', heat: 'יום חם',
  strong_wind: 'רוח חזקה', no_forecast: 'אין עדיין תחזית',
};

const DROP_LABEL: Record<string, string> = {
  no_daylight: 'לא נשאר אור יום', day_full: 'לא נכנס עד החשכה', too_many_stops: 'יותר מדי עצירות',
  second_hard_hike: 'מסלול מאתגר שני', hiking_limit: 'יותר מדי שעות הליכה',
  too_far: 'רחוק מדי מהעצירה הקודמת', past_end_time: 'לא נכנס עד שעת הסיום',
};

/** "Tweak the plan" buttons: the same request again with one change. Each counts as a plan. */
const TWEAKS: { id: PlanTweak; label: string; icon: typeof Feather }[] = [
  { id: 'less_driving', label: 'פחות נסיעה', icon: RouteIcon },
  { id: 'easier', label: 'קל יותר', icon: Feather },
  { id: 'more_water', label: 'יותר מים', icon: Droplets },
  { id: 'shorter', label: 'יום קצר יותר', icon: Hourglass },
];

const ALT_NOTE: Record<AgentAlternative['kind'], string> = { spare: '', dropped: 'לא נכנס ליום', rejected: 'מזג האוויר' };

const C = { ink: '#0f172a', muted: '#64748b', line: '#e2e8f0', accent: '#0d9e6e', accentSoft: '#f0fdf8', warn: '#b45309', warnSoft: '#fffbeb', danger: '#b91c1c' };
const card: React.CSSProperties = { background: '#fff', borderRadius: 18, boxShadow: '0 4px 20px rgba(15,23,42,0.06)', padding: '18px 18px', direction: 'rtl' };

function formatDate(iso: string): string {
  const d = new Date(`${iso}T12:00:00`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'long' });
}

/** Minimal POI objects for RouteGenerator (it reads id, name, coordinates, category, image). */
function stopsToPois(stops: AgentPlanStop[]): POI[] {
  return stops.map((s) => ({
    id: String(s.id), name: s.name, description: '', category: s.category, region: s.region ?? '',
    latitude: s.lat, longitude: s.lng, images: s.image ? [s.image] : [], main_image: s.image ?? '', thumbnail: s.image ?? '',
    difficulty: s.difficulty ?? '', has_water: s.hasWater, has_shade: s.hasShade, accessible: s.accessible,
    average_rating: 0, duration_minutes: s.visitMinutes,
  }));
}

export default function AgentPlanner() {
  const navigate = useNavigate();
  const { isLoggedIn, isLoading } = useAuth();

  const [query, setQuery] = useState('');
  const [running, setRunning] = useState(false);
  const agents = useAgentRun(FREE_TEXT_AGENTS);
  const [plan, setPlan] = useState<AgentPlan | null>(null);
  const [debug, setDebug] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activeStop, setActiveStop] = useState<number | null>(null);
  // The user's edits to the plan (swapped / added stops); null = the agents' plan as is.
  const [edited, setEdited] = useState<AgentPlanStop[] | null>(null);
  const [swapFor, setSwapFor] = useState<number | null>(null);
  const [confirmAdd, setConfirmAdd] = useState<number | null>(null);
  const [tweakRunning, setTweakRunning] = useState<PlanTweak | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const resultRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isLoading && !isLoggedIn) navigate('/Login', { state: { from: { pathname: '/AgentPlanner' } } });
  }, [isLoading, isLoggedIn, navigate]);

  useEffect(() => {
    if (plan) resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [plan]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const stops = edited ?? plan?.stops ?? [];
  const dayStart = plan?.stops[0]?.arrival ?? '08:00';
  const alternatives = plan?.alternatives ?? [];
  const altById = new Map(alternatives.map((a) => [a.id, a]));
  const inDay = new Set(stops.map((s) => s.id));

  function swap(stopId: number, alt: AgentAlternative) {
    setEdited(swapStop(stops, stopId, alt, dayStart));
    setSwapFor(null);
    setActiveStop(alt.id);
  }

  function addAnyway(id: number) {
    const alt = altById.get(id);
    if (!alt) return;
    setEdited(includeStop(stops, alt, dayStart));
    setConfirmAdd(null);
    setActiveStop(id);
  }

  async function run(tweak?: PlanTweak) {
    const q = query.trim();
    if (q.length < 3 || running) return;
    const near = tweak === 'less_driving' ? centroid(stops) : null;
    setTweakRunning(tweak ?? null);
    setEdited(null); setSwapFor(null); setConfirmAdd(null);
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    setRunning(true); setPlan(null); setDebug(null); setError(null); setActiveStop(null);
    agents.reset();
    try {
      const last = await streamTripAgents(q, (ev: AgentEvent) => {
        if (ev.type === 'step') agents.onStep(ev);
      }, ac.signal, tweak ? { tweak, near } : undefined);
      if (last.type === 'result') { setPlan(last.data.plan); setDebug(last.data.debug ?? null); }
      else if (last.type === 'error') setError(last.message);
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
      if (e instanceof ApiError && e.code === 'DAILY_QUOTA') setError(e.message);
      else if (e instanceof ApiError && e.status === 429) setError(`יותר מדי בקשות. נסו שוב בעוד ${e.retryAfterSec ?? 60} שניות.`);
      else if (e instanceof ApiError && e.status === 401) setError('צריך להתחבר כדי לתכנן מסלול.');
      else setError('לא הצלחנו להתחבר לשרת. בדקו את החיבור ונסו שוב.');
    } finally {
      agents.stop();
      setRunning(false);
      setTweakRunning(null);
    }
  }

  function cancel() {
    abortRef.current?.abort();
    setRunning(false);
    setError('הבקשה בוטלה.');
  }

  function openOnMap(openPublish = false) {
    if (!plan) return;
    // Same hand-off as Smart Build: the stops plus the agents' plan (times, reasons, tips) for saving.
    // openPublish: the builder opens its publish dialog straight away.
    navigate('/RouteGenerator', {
      state: {
        bucketPois: stopsToPois(stops),
        alreadyOrdered: true,
        openPublish,
        routeMeta: {
          mode: 'agents',
          total_distance_km: edited ? dayTotals(stops).km : plan.totalDistanceKm,
          smart_plan: {
            route_title: plan.title,
            route_description: [plan.overview, plan.why].filter(Boolean).join(' '),
            overview: plan.overview,
            why: plan.why,
            sunset: plan.sunset,
            total_drive_minutes: edited ? dayTotals(stops).driveMinutes : plan.totalDriveMinutes,
            stops: stops.map((s) => ({
              location_id: String(s.id), poi_name: s.name, arrival_time: s.arrival, departure_time: s.departure,
              duration_minutes: s.visitMinutes, smart_insight: s.tip ?? '', visit_type: SLOT_LABEL[s.slot], reason: s.reason,
              drive_minutes_from_prev: s.driveMinutesFromPrev, distance_from_prev_km: s.distanceFromPrevKm,
            })),
          },
          warnings: [
            // Places added back anyway are in the day now: no "left out" line for them.
            ...plan.rejected.filter((r) => !inDay.has(r.id)).map((r) => `${r.name} לא נכלל: ${r.codes.map((c) => CONDITION_LABEL[c] ?? c).join(', ')}`),
            ...plan.dropped.filter((d) => !inDay.has(d.id)).map((d) => `${d.name} לא נכנס ליום: ${DROP_LABEL[d.reason] ?? d.reason}`),
            ...stops.filter((s) => altById.get(s.id)?.kind === 'rejected').map((s) => `${s.name} נוסף למרות מזג האוויר: ${s.conditions.map((c) => CONDITION_LABEL[c] ?? c).join(', ')}`),
          ],
          safety_footer: plan.safetyFooter,
        },
      },
    });
  }

  if (isLoading || !isLoggedIn) return null;

  const showProgress = running;

  return (
    <div style={{ minHeight: '100vh', background: '#f1f5f4', paddingBottom: 80 }}>
      <div style={{ background: 'linear-gradient(135deg, #0d9e6e, #0b7a57)', padding: '28px 16px 44px', direction: 'rtl' }}>
        <div style={{ maxWidth: 680, margin: '0 auto' }}>
          <button type="button" onClick={() => navigate(-1)} style={{ background: 'rgba(255,255,255,0.18)', border: 'none', color: '#fff', borderRadius: 10, padding: '6px 12px', fontSize: 13, cursor: 'pointer', marginBottom: 14 }}>חזרה</button>
          <h1 style={{ color: '#fff', fontSize: 24, fontWeight: 800, margin: 0 }}>תכנון יום עם סוכנים</h1>
          <p style={{ color: 'rgba(255,255,255,0.85)', fontSize: 14, margin: '6px 0 0' }}>
            כתבו מה בא לכם, והסוכנים יחפשו מקומות, יבדקו את התחזית, יתכננו סדר ושעות ויסבירו את הבחירה.
          </p>
        </div>
      </div>

      <div style={{ maxWidth: 680, margin: '-24px auto 0', padding: '0 16px', display: 'grid', gap: 14 }}>
        <div style={card}>
          <label htmlFor="agentQuery" style={{ fontSize: 13, fontWeight: 700, color: C.ink }}>מה מתכננים?</label>
          <textarea
            id="agentQuery" value={query} onChange={(e) => setQuery(e.target.value.slice(0, 500))} rows={3} disabled={running}
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void run(); }}
            placeholder="לדוגמה: טיול קל עם ילדים בגליל עם מים, מחר מ-9 בבוקר"
            style={{ width: '100%', marginTop: 8, border: `1px solid ${C.line}`, borderRadius: 12, padding: 12, fontSize: 15, fontFamily: 'inherit', resize: 'vertical', boxSizing: 'border-box', direction: 'rtl' }}
          />
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
            {EXAMPLES.map((ex) => (
              <button key={ex} type="button" disabled={running} onClick={() => setQuery(ex)}
                style={{ background: C.accentSoft, color: C.accent, border: '1px solid #d1fae5', borderRadius: 999, padding: '4px 10px', fontSize: 12, cursor: 'pointer' }}>{ex}</button>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
            <button type="button" onClick={() => void run()} disabled={running || query.trim().length < 3}
              style={{ flex: 1, background: running || query.trim().length < 3 ? '#94a3b8' : C.accent, color: '#fff', border: 'none', borderRadius: 12, padding: '12px 16px', fontSize: 15, fontWeight: 800, cursor: running ? 'default' : 'pointer' }}>
              {running ? 'הסוכנים עובדים…' : 'בנה יום טיול'}
            </button>
            {running && (
              <button type="button" onClick={cancel} style={{ background: '#fff', color: C.danger, border: `1px solid ${C.line}`, borderRadius: 12, padding: '12px 16px', fontSize: 14, cursor: 'pointer' }}>ביטול</button>
            )}
          </div>
        </div>

        {showProgress && (
          <div style={card}>
            <AgentWorkflow keys={agents.visible} state={agents.state} startedAt={agents.startedAt} />
          </div>
        )}

        {error && (
          <div role="alert" style={{ ...card, background: '#fef2f2', color: C.danger, fontSize: 14 }}>{error}</div>
        )}

        {plan && (
          <>
            {plan.source === 'backup' && (
              <div role="status" style={{ ...card, background: '#eff6ff', color: '#1e40af', fontSize: 14, lineHeight: 1.6 }}>
                הסוכנים לא היו זמינים הפעם, אז בנינו מסלול מהיר מהמקומות המומלצים באזור. אפשר לנסות שוב מאוחר יותר לתכנון מלא.
              </div>
            )}
            <div ref={resultRef} style={card}>
              <div style={{ fontSize: 12, color: C.muted }}>{formatDate(plan.date)} · <bdi dir="ltr">{plan.startTime}–{plan.endTime}</bdi> · שקיעה <bdi dir="ltr">{plan.sunset}</bdi></div>
              <h2 style={{ fontSize: 21, fontWeight: 800, color: C.ink, margin: '6px 0 8px' }}>{plan.title}</h2>
              <p style={{ fontSize: 15, color: '#334155', lineHeight: 1.7, margin: 0 }}>{plan.overview}</p>
              {plan.why && (
                <div style={{ marginTop: 10, background: C.accentSoft, borderRadius: 12, padding: '10px 12px', fontSize: 14, color: '#065f46', lineHeight: 1.7 }}>
                  <strong>למה בניתי ככה: </strong>{plan.why}
                </div>
              )}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, marginTop: 12, fontSize: 13, color: C.muted }}>
                <span>{stops.length} עצירות</span>
                <span>{edited ? `כ-${dayTotals(stops).driveMinutes}` : plan.totalDriveMinutes} דק׳ נסיעה</span>
                <span>{edited ? `כ-${dayTotals(stops).km}` : plan.totalDistanceKm} ק״מ</span>
              </div>
            </div>

            {edited && (
              <div role="status" style={{ ...card, padding: '10px 14px', display: 'flex', alignItems: 'center', gap: 10, fontSize: 13, color: '#334155' }}>
                <span style={{ flex: 1 }}>שינית את המסלול. השעות והנסיעות מחושבות מחדש בהערכה.</span>
                <button type="button" onClick={() => { setEdited(null); setSwapFor(null); }}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 4, background: 'none', border: 'none', color: C.accent, fontWeight: 800, cursor: 'pointer', fontSize: 13, fontFamily: 'inherit' }}>
                  <RotateCcw size={13} aria-hidden="true" /> חזרה לתוכנית המקורית
                </button>
              </div>
            )}

            {(plan.conditionsNote || !plan.forecastAvailable || plan.rejected.length > 0 || plan.dropped.length > 0) && (
              <div style={{ ...card, background: C.warnSoft, color: C.warn, fontSize: 14, display: 'grid', gap: 6 }}>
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
              onSelect={(id) => setActiveStop(Number(id))}
              stops={stops.map((s) => ({ id: s.id, name: s.name, lat: s.lat, lng: s.lng, image: s.image, time: s.arrival }))}
            />

            <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 10 }}>
              {stops.map((s, i) => (
                <li key={s.id} onClick={() => setActiveStop(s.id)} style={{ ...card, display: 'grid', gap: 6, cursor: 'pointer', outline: activeStop === s.id ? `2px solid ${C.accent}` : 'none' }}>
                  {i > 0 && s.driveMinutesFromPrev > 0 && (
                    <div style={{ fontSize: 12, color: C.muted }}><Glyph e="🚗" /> {s.driveMinutesFromPrev} דק׳ נסיעה ({s.distanceFromPrevKm} ק״מ){s.waitMinutes > 0 ? ` · המתנה ${s.waitMinutes} דק׳ לשקיעה` : ''}</div>
                  )}
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
                    <bdi dir="ltr" style={{ unicodeBidi: 'isolate', fontVariantNumeric: 'tabular-nums', fontWeight: 800, color: C.accent, fontSize: 15, minWidth: 92 }}>{s.arrival}–{s.departure}</bdi>
                    <button type="button" onClick={() => navigate(`/POIDetail?id=${s.id}`)}
                      style={{ flex: 1, background: 'none', border: 'none', padding: 0, fontSize: 16, fontWeight: 800, color: C.ink, cursor: 'pointer', textAlign: 'right' }}>{s.name}</button>
                    {alternatives.length > 0 && (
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

            <div style={{ ...card, display: 'grid', gap: 10 }}>
              <div style={{ fontSize: 14, fontWeight: 800, color: C.ink }}>לכוונן את התוכנית</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {TWEAKS.map(({ id, label, icon: Icon }) => (
                  <button key={id} type="button" disabled={running} onClick={() => void run(id)}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: '#fff', border: `1.5px solid ${C.line}`, color: '#334155', borderRadius: 999, padding: '7px 14px', fontSize: 13, fontWeight: 700, cursor: running ? 'default' : 'pointer', fontFamily: 'inherit' }}>
                    <Icon size={14} aria-hidden="true" color={C.accent} /> {tweakRunning === id ? 'מכוונן…' : label}
                  </button>
                ))}
              </div>
              <div style={{ fontSize: 12, color: C.muted }}>כל כיוונון בונה את היום מחדש ונספר כאחד מהתכנונים היומיים שלך.</div>
            </div>

            <div style={{ ...card, fontSize: 13, color: C.muted, lineHeight: 1.6 }}>{plan.safetyFooter}</div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <button type="button" onClick={() => openOnMap()}
                style={{ flex: 1, background: C.accent, color: '#fff', border: 'none', borderRadius: 12, padding: '12px 16px', fontSize: 15, fontWeight: 800, cursor: 'pointer' }}>פתח במפה ושמור</button>
              <button type="button" onClick={() => openOnMap(true)}
                style={{ background: '#faf5ff', color: '#7c3aed', border: '2px solid #7c3aed', borderRadius: 12, padding: '12px 16px', fontSize: 14, fontWeight: 800, cursor: 'pointer' }}>פרסם לכולם</button>
              <button type="button" onClick={() => { setPlan(null); setDebug(null); setEdited(null); setSwapFor(null); setQuery(''); }}
                style={{ background: '#fff', color: C.ink, border: `1px solid ${C.line}`, borderRadius: 12, padding: '12px 16px', fontSize: 14, cursor: 'pointer' }}>תכנון חדש</button>
            </div>

            {debug && (
              <details style={{ ...card, fontSize: 12, color: C.muted }}>
                <summary style={{ cursor: 'pointer', fontWeight: 700 }}>פרטים טכניים (מנהלים)</summary>
                <pre style={{ whiteSpace: 'pre-wrap', direction: 'ltr', textAlign: 'left', margin: '10px 0 0', fontSize: 11, overflowX: 'auto' }}>{JSON.stringify(debug, null, 2)}</pre>
              </details>
            )}
          </>
        )}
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
