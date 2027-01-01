/**
 * AgentPlanner: planning a day in a conversation. The user says what they want; Router says back what it
 * understood and asks at most one thing at a time; only after "build it" do the agents run (a first
 * draft is shown on the way), on the server: the user may leave and come back. Then the conversation goes on about the plan: each sentence changes only
 * what it asks for. The plan can also be edited by hand, shared and saved from here.
 */
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Save } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  api, toast, ApiError, type AgentPlan, type AgentPlanStop, type PlanJobDetail, type PlannerIssue, type PlannerOption, type PlanTweak, type POI, type Revision, type TextPlanView, type Understanding,
  type UnderstandReply,
} from '../api';
import { SLOT_LABEL } from '../utils/planLabels';
import AgentWorkflow from '../components/AgentWorkflow';
import AgentPlanView, { type PlanEdits } from '../components/AgentPlanView';
import AiLimitNotice, { isAiLimit } from '../components/AiLimitNotice';
import DayActions from '../components/DayActions';
import UnderstandingCard from '../components/planner/UnderstandingCard';
import PlanJobControls from '../components/planner/PlanJobControls';
import PlanRunningNotice from '../components/planner/PlanRunningNotice';
import { isPlanRunning, usePlannerJob } from '../hooks/usePlannerJob';
import { useKeptOnlyOnBack, useSessionState } from '../hooks/useSessionState';
import { FORM_AGENTS, STEPS } from '../utils/agents';
import { describeReviseError, isAbortError } from '../utils/aiRoutePlanner';
import { askConfirm } from '../utils/confirm';
import { planPacking, planToTrip } from '../utils/dayShare';
import { buildChat, dayLimit, withRemoved } from '../utils/planChat';
import { arrivalAfter } from '../utils/planEdit';
import { hasEdits, markPlan, removedPlaces } from '../utils/planRevision';
import { stopsToSave } from '../utils/savedTrip';

const EXAMPLES = [
  'מסלול באזור עין ג\'ונס עם כניסה לעין ג\'ונס, לחזור עד 18:00',
  'טיול קל עם עגלה ליד ירושלים בשבת, 3 עצירות',
  'מים בצפון מחר עם ילדים קטנים, אוכל כשר ועד 200 שקל',
  'יום בגליל המערבי עם תצפית לשקיעה',
];
const MAX_TEXT = 500;
const LOG_LINES = 30;
const GROUP_HE: Record<string, string> = { solo: 'יחיד', couple: 'זוג', family: 'משפחה', friends: 'חברים' };

const C = { ink: '#0f172a', muted: '#64748b', line: '#e2e8f0', accent: '#0d9e6e', accentSoft: '#f0fdf8', danger: '#b91c1c' };
const card: React.CSSProperties = { background: '#fff', borderRadius: 18, boxShadow: '0 4px 20px rgba(15,23,42,0.06)', padding: '18px 18px', direction: 'rtl' };

interface Line { who: 'me' | 'router'; text: string }
/** What an update replaced, for "undo". */
interface Before { plan: AgentPlan; edited: AgentPlanStop[] | null; reply: UnderstandReply; revision: Revision | null }

/** Minimal POI objects for RouteGenerator (it reads id, name, coordinates, category, image). */
function stopsToPois(stops: AgentPlanStop[]): POI[] {
  return stops.map((s) => ({
    id: String(s.id), name: s.name, description: '', category: s.category, region: s.region ?? '',
    latitude: s.lat, longitude: s.lng, images: s.image ? [s.image] : [], main_image: s.image ?? '', thumbnail: s.image ?? '',
    difficulty: s.difficulty ?? '', has_water: s.hasWater, has_shade: s.hasShade, accessible: s.accessible,
    average_rating: 0, duration_minutes: s.visitMinutes,
  }));
}

/** Where the device is, or a Hebrew reason why not. */
function locate(): Promise<{ lat: number; lng: number; label: string }> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) { reject(new Error('המכשיר לא נותן מיקום. אפשר לכתוב מאיפה יוצאים.')); return; }
    navigator.geolocation.getCurrentPosition(
      ({ coords: c }) => {
        // The planner covers Israel only.
        if (c.latitude < 29.3 || c.latitude > 33.5 || c.longitude < 34 || c.longitude > 36) reject(new Error('המיקום שלך מחוץ לישראל. אפשר לכתוב מאיפה יוצאים.'));
        else resolve({ lat: c.latitude, lng: c.longitude, label: 'המיקום הנוכחי' });
      },
      () => reject(new Error('לא קיבלתי את המיקום. אפשר לכתוב מאיפה יוצאים.')), { timeout: 8000, maximumAge: 300_000 },
    );
  });
}

function problemText(e: unknown, otherwise: string): string {
  if (e instanceof ApiError) {
    if (e.status === 401) return 'צריך להתחבר כדי לתכנן מסלול.';
    if (e.status === 429) return e.code === 'HOURLY_QUOTA' ? e.message : `יותר מדי בקשות. אפשר לנסות שוב בעוד ${e.retryAfterSec ?? 60} שניות.`;
    return e.message && !e.message.startsWith('HTTP') ? e.message : otherwise;
  }
  return 'אין חיבור לשרת כרגע. כדאי לבדוק את החיבור ולנסות שוב.';
}

export default function AgentPlanner() {
  const navigate = useNavigate();
  const { isLoggedIn, isLoading } = useAuth();

  useKeptOnlyOnBack('agentPlanner.');
  // Kept for this tab: a refresh, or opening a place and pressing back, brings everything back.
  const [text, setText] = useSessionState('agentPlanner.query', '');
  const [log, setLog] = useSessionState<Line[] | null>('agentPlanner.log', null);
  const [reply, setReply] = useSessionState<UnderstandReply | null>('agentPlanner.reply', null);
  const [plan, setPlan] = useSessionState<AgentPlan | null>('agentPlanner.plan', null);
  const [debug, setDebug] = useSessionState<Record<string, unknown> | null>('agentPlanner.debug', null);
  // The user's edits to the plan; null = the plan as is.
  const [edited, setEdited] = useSessionState<AgentPlanStop[] | null>('agentPlanner.edited', null);
  const [revision, setRevision] = useSessionState<Revision | null>('agentPlanner.revision', null);
  const [before, setBefore] = useSessionState<Before | null>('agentPlanner.before', null);
  const [thinking, setThinking] = useState(false);
  const [revising, setRevising] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reviseError, setReviseError] = useState<string | null>(null);
  const [limit, setLimit] = useState<ApiError | null>(null);
  const [otherRunning, setOtherRunning] = useState(false);
  const [tweakRunning, setTweakRunning] = useState<PlanTweak | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const resultRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  const background = usePlannerJob({ kind: 'text', keys: FORM_AGENTS, enabled: isLoggedIn, onEnd: showOutcome, onEdit: editRequest });
  const { running } = background;
  const draft = background.job?.draft?.plan ?? null;

  useEffect(() => {
    if (!isLoading && !isLoggedIn) navigate('/Login', { state: { from: { pathname: '/AgentPlanner' } } });
  }, [isLoading, isLoggedIn, navigate]);

  useEffect(() => {
    if (plan) resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [plan]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const say = (...lines: Line[]) => setLog((cur) => [...(cur ?? []), ...lines].slice(-LOG_LINES));
  function start(): AbortController {
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    setError(null); setLimit(null); setOtherRunning(false);
    return ac;
  }

  /** One turn before the plan: a sentence or a button. */
  async function turn(body: { message: string } | { answer: { value: string; label: string; point?: PlannerOption['point'] } }) {
    const ac = start();
    setThinking(true);
    try {
      const next = await api.ai.understand({ current: reply?.understanding ?? null, ...body }, ac.signal);
      if (ac.signal.aborted) return;
      say({ who: 'me', text: 'message' in body ? body.message : body.answer.label });
      setReply(next);
      if ('message' in body) setText('');
    } catch (e) {
      if (isAbortError(e) || ac.signal.aborted) return;
      if (isAiLimit(e)) setLimit(e);
      else setError(problemText(e, 'לא הצלחתי לקרוא את הבקשה כרגע. אפשר לנסות שוב.'));
    } finally {
      if (abortRef.current === ac) setThinking(false);
    }
  }

  function send() {
    const message = text.trim();
    if (message.length >= 2 && !thinking && !running) void turn({ message });
  }

  async function answer(o: PlannerOption) {
    if (!o.locate) { await turn({ answer: { value: o.value, label: o.label, ...(o.point ? { point: o.point } : {}) } }); return; }
    setThinking(true);
    setError(null);
    try {
      const point = await locate();
      await turn({ answer: { value: o.value, label: o.label, point } });
    } catch (e) {
      setError((e as Error).message);
      setThinking(false);
      inputRef.current?.focus();
    }
  }

  /** A plan that ended, now or while the user was away: its day, or why there is none. */
  function showOutcome(job: PlanJobDetail) {
    const view = job.view as TextPlanView | null;
    const asked = (job.request as { understanding?: Understanding } | undefined)?.understanding;
    // The same conversation as on screen (a change to its day), or another one from the history.
    const same = !!reply && (!asked || asked.id === reply.understanding.id);
    const current = same ? plan : null;
    const before = view?.reply ?? (same ? reply : null);
    const base = before && asked ? { ...before, understanding: asked } : before;
    if (!same || !log) setLog(view?.log ?? null);
    setError(null);
    if (job.status === 'ready') {
      const out = job.result as { plan: AgentPlan; debug?: Record<string, unknown> };
      setReply(base);
      setEdited(null); setRevision(null); setBefore(null); setReviseError(null);
      setPlan(out.plan); setDebug(out.debug ?? null);
      return;
    }
    if (!same) { setPlan(null); setDebug(null); setEdited(null); setRevision(null); setBefore(null); }
    if (!current) setReply(base);
    if (!base) setText(job.asked.slice(0, MAX_TEXT));
    if (job.error?.code === 'NEEDS_INPUT' && base) {
      const { reply: again, issue } = (job.result ?? {}) as { reply?: UnderstandReply; issue?: PlannerIssue };
      const ask = again ?? { ...base, ready: false, question: null, issues: issue ? [issue] : [] };
      // With a plan on screen the conversation card is hidden: say it there.
      if (current) setError(issue?.message ?? ask.recap);
      else setReply(ask);
      return;
    }
    setError(`${job.error?.message ?? 'לא הצלחתי לבנות מסלול כרגע.'} לא חויבת על הניסיון הזה.`);
  }

  /** An old request, back in the conversation to be changed and sent again. */
  function editRequest(job: PlanJobDetail) {
    const view = job.view as TextPlanView | null;
    const asked = (job.request as { understanding?: Understanding } | undefined)?.understanding;
    setPlan(null); setDebug(null); setEdited(null); setRevision(null); setBefore(null); setError(null);
    setLog(view?.log ?? null);
    setReply(view?.reply ? { ...view.reply, ...(asked ? { understanding: asked } : {}) } : null);
    if (!view?.reply) setText(job.asked.slice(0, MAX_TEXT));
  }

  /** Sends what was approved to the agents. The plan on screen comes back if no new one is made. */
  async function build(tweak?: PlanTweak, near: { lat: number; lng: number } | null = null) {
    if (!reply || running) return;
    const understanding = plan ? withRemoved(reply.understanding, removedPlaces(plan, edited ?? plan.stops)) : reply.understanding;
    start();
    setTweakRunning(tweak ?? null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    try {
      await background.start({
        request: { understanding, ...(tweak ? { tweak, near } : {}) },
        view: { reply: { ...reply, understanding }, log } satisfies TextPlanView,
      });
    } catch (e) {
      if (isPlanRunning(e)) setOtherRunning(true);
      else if (isAiLimit(e)) setLimit(e);
      else setError(problemText(e, 'לא הצלחתי לבנות מסלול כרגע. אפשר לנסות שוב בעוד רגע.'));
    }
  }

  /** Stops reading a sentence. A plan has its own cancel. */
  function cancel() {
    abortRef.current?.abort();
    setThinking(false);
  }

  async function tweakPlan(tweak: PlanTweak, near: { lat: number; lng: number } | null) {
    if (plan && (edited || revision || hasEdits(plan, plan.stops)) && !(await askConfirm({
      title: 'לבנות את היום מחדש?', message: 'הכיוונון מתכנן את היום מההתחלה, והשינויים שעשית במסלול יימחקו. כדי לשמור אותם אפשר לבקש את השינוי במשפט.', confirmText: 'לבנות מחדש',
    }))) return;
    await build(tweak, near);
  }

  /** A sentence about the plan: the day changes when a good answer is back, or not at all. */
  async function revise(stops: AgentPlanStop[], instruction: string): Promise<boolean> {
    if (!plan || !reply) return false;
    const home = arrivalAfter(stops, plan.arrivalHome);
    const body = buildChat(reply.understanding, plan, stops, instruction, edited ? home?.time ?? stops.at(-1)?.departure ?? plan.endTime : plan.endTime);
    const ac = start();
    setRevising(true);
    setReviseError(null);
    try {
      const out = await api.ai.chatPlan(body, ac.signal);
      if (ac.signal.aborted) return false;
      setBefore({ plan, edited, reply, revision });
      say({ who: 'me', text: instruction.trim() || 'עדכון אחרי עריכה' }, { who: 'router', text: out.revision.note });
      setReply({ ...reply, understanding: out.understanding });
      setPlan({ ...markPlan(out.plan, body.day), ai_run_id: plan.ai_run_id });
      setRevision(out.revision);
      setEdited(null);
      return true;
    } catch (e) {
      if (isAbortError(e) || ac.signal.aborted) return false;
      setReviseError(isAiLimit(e) ? e.message : describeReviseError(e));
      return false;
    } finally {
      if (abortRef.current === ac) abortRef.current = null;
      setRevising(false);
    }
  }

  function undo() {
    if (!before) return;
    setPlan(before.plan); setEdited(before.edited); setReply(before.reply); setRevision(before.revision); setBefore(null);
    say({ who: 'router', text: 'ביטלתי את העדכון האחרון.' });
  }

  function restart() {
    cancel();
    background.leave();
    setPlan(null); setDebug(null); setEdited(null); setRevision(null); setBefore(null); setReply(null); setLog(null); setText('');
    setError(null); setLimit(null); setOtherRunning(false); setReviseError(null);
    window.scrollTo({ top: 0 });
  }

  const reading = reply?.understanding.reading;
  const toTrip = (p: AgentPlan, edits: PlanEdits) => planToTrip(p, edits, reading?.group ? GROUP_HE[reading.group] : undefined);

  async function save(edits: PlanEdits) {
    if (!plan || saving) return;
    setSaving(true);
    try {
      const { id: _id, ...trip } = toTrip(plan, edits);
      const saved = await api.trips.create({ ...trip, stops: stopsToSave(edits.stops), ai_run_id: plan.ai_run_id });
      // So the history and the notification open the saved trip.
      if (background.shown) void api.planJobs.patch(background.shown, { route_id: Number(saved.id) }).catch(() => undefined);
      restart();
      toast.success('המסלול נשמר ב"הטיולים שלי"');
      navigate(`/TripDetail?id=${saved.id}`);
    } catch (e) {
      console.error('Saving the trip failed:', e);
      toast.error('לא הצלחנו לשמור את המסלול. אפשר לנסות שוב.');
    } finally {
      setSaving(false);
    }
  }

  function openOnMap({ stops, warnings, driveMinutes, distanceKm }: PlanEdits, openPublish = false) {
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
          total_distance_km: distanceKm,
          smart_plan: {
            route_title: plan.title,
            route_description: [plan.overview, plan.why].filter(Boolean).join(' '),
            overview: plan.overview,
            why: plan.why,
            sunset: plan.sunset,
            ai_run_id: plan.ai_run_id,
            total_drive_minutes: driveMinutes,
            stops: stops.map((s) => ({
              location_id: String(s.id), poi_name: s.name, arrival_time: s.arrival, departure_time: s.departure,
              duration_minutes: s.visitMinutes, smart_insight: s.tip ?? '', visit_type: SLOT_LABEL[s.slot], reason: s.reason,
              drive_minutes_from_prev: s.driveMinutesFromPrev, distance_from_prev_km: s.distanceFromPrevKm,
            })),
          },
          warnings,
          safety_footer: plan.safetyFooter,
        },
      },
    });
  }

  if (isLoading || !isLoggedIn) return null;

  const busy = thinking || running;
  const canSend = !busy && text.trim().length >= 2;
  const smallBtn: React.CSSProperties = { minHeight: 48, borderRadius: 14, padding: '10px 16px', fontSize: 14, fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit' };

  return (
    <div style={{ minHeight: '100vh', background: '#f1f5f4', paddingBottom: 80 }}>
      <div style={{ background: 'linear-gradient(135deg, #0d9e6e, #0b7a57)', padding: '28px 16px 44px', direction: 'rtl' }}>
        <div className={plan ? 'wide-on-desktop' : 'mid-on-desktop'} style={{ maxWidth: 680, margin: '0 auto' }}>
          <button type="button" onClick={() => navigate(-1)} style={{ background: 'rgba(255,255,255,0.18)', border: 'none', color: '#fff', borderRadius: 10, padding: '6px 12px', fontSize: 13, cursor: 'pointer', marginBottom: 14, fontFamily: 'inherit' }}>חזרה</button>
          <h1 style={{ color: '#fff', fontSize: 24, fontWeight: 800, margin: 0 }}>מתכננים יום ביחד</h1>
          {!reply && <p style={{ color: 'rgba(255,255,255,0.9)', fontSize: 15, margin: '6px 0 0', lineHeight: 1.6 }}>כותבים במילים שלכם: לאן, עם מי, ועד מתי. לפני שאני בונה, אגיד מה הבנתי.</p>}
        </div>
      </div>

      <div className={plan ? 'wide-on-desktop desk-split spaced' : 'mid-on-desktop'} style={{ maxWidth: 680, margin: '-24px auto 0', padding: '0 16px', display: 'grid', gridTemplateColumns: plan ? undefined : 'minmax(0, 1fr)', gap: 14 }}>
        {!!log?.length && (
          <div role="log" aria-label="השיחה" style={{ ...card, display: 'grid', gap: 8 }}>
            {log.slice(-6).map((l, i) => (
              <div key={`${i}${l.text}`} style={{ justifySelf: l.who === 'me' ? 'start' : 'end', maxWidth: '88%', borderRadius: 14, padding: '8px 14px', fontSize: 14, lineHeight: 1.55, overflowWrap: 'anywhere', background: l.who === 'me' ? C.accent : '#f1f5f9', color: l.who === 'me' ? '#fff' : C.ink }}>{l.text}</div>
            ))}
            {plan && <button type="button" onClick={restart} style={{ justifySelf: 'start', background: 'none', border: 'none', padding: '4px 0', color: '#047857', fontSize: 13, fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit' }}>תכנון חדש</button>}
          </div>
        )}

        {reply && !plan && !running && <UnderstandingCard reply={reply} busy={thinking} onAnswer={(o) => void answer(o)} onApprove={() => void build()} />}

        {running && (
          <div style={card}>
            <AgentWorkflow keys={background.visible} state={background.state} startedAt={background.startedAt} title="בונה לך את היום" defs={STEPS} estimate />
            {background.offline && <p role="status" style={{ margin: '12px 0 0', fontSize: 14, color: C.danger }}>אין חיבור כרגע. התכנון ממשיך בשרת, ונתעדכן כשהחיבור יחזור.</p>}
            {draft && (
              <div role="status" style={{ marginTop: 14, borderTop: `1px solid ${C.line}`, paddingTop: 12 }}>
                <div style={{ fontSize: 14, fontWeight: 800, color: C.ink, marginBottom: 6 }}>טיוטה ראשונה, עדיין בבדיקה</div>
                <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 6 }}>
                  {draft.stops.map((s) => (
                    <li key={s.id} style={{ display: 'flex', gap: 10, fontSize: 14, color: '#334155' }}>
                      <bdi dir="ltr" style={{ fontWeight: 800, color: C.accent, fontVariantNumeric: 'tabular-nums' }}>{s.arrival}</bdi> {s.name}
                    </li>
                  ))}
                </ol>
              </div>
            )}
            <PlanJobControls job={background.job} onCancel={() => void background.cancel()} canceling={background.canceling} />
          </div>
        )}

        {limit && <AiLimitNotice error={limit} />}
        {otherRunning && <PlanRunningNotice />}
        {error && <div role="alert" style={{ ...card, background: '#fef2f2', color: C.danger, fontSize: 14, lineHeight: 1.6 }}>{error}</div>}

        {!plan && !running && (
          <div style={card}>
            <label htmlFor="agentQuery" style={{ fontSize: 14, fontWeight: 800, color: C.ink }}>{reply ? 'משהו לא מדויק? מתקנים במשפט' : 'מה בא לך?'}</label>
            <textarea
              id="agentQuery" ref={inputRef} value={text} onChange={(e) => setText(e.target.value.slice(0, MAX_TEXT))} rows={reply ? 2 : 3} disabled={busy}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }}
              placeholder={reply ? 'לדוגמה: בעצם נחזור עד 17:00, ובלי תצפיות' : 'לדוגמה: טיול קל עם ילדים בגליל עם מים, מחר מ-9 בבוקר'}
              style={{ width: '100%', marginTop: 8, border: `1px solid ${C.line}`, borderRadius: 12, padding: 12, fontSize: 16, fontFamily: 'inherit', resize: 'vertical', boxSizing: 'border-box', direction: 'rtl' }}
            />
            {!reply && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                {EXAMPLES.map((ex) => (
                  <button key={ex} type="button" disabled={busy} onClick={() => setText(ex)}
                    style={{ minHeight: 36, background: C.accentSoft, color: '#047857', border: '1px solid #a7f3d0', borderRadius: 999, padding: '4px 12px', fontSize: 13, cursor: 'pointer', fontFamily: 'inherit', textAlign: 'right' }}>{ex}</button>
                ))}
              </div>
            )}
            <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
              <button type="button" onClick={send} disabled={!canSend}
                style={{ ...smallBtn, flex: 1, border: 'none', fontSize: 15, background: canSend ? (reply ? '#334155' : C.accent) : '#94a3b8', color: '#fff', cursor: canSend ? 'pointer' : 'default' }}>
                {thinking ? 'רגע, קורא…' : reply ? 'שליחת התיקון' : 'שליחה'}
              </button>
              {(thinking || reply) && (
                <button type="button" onClick={thinking ? cancel : restart} style={{ ...smallBtn, background: '#fff', color: C.muted, border: `1px solid ${C.line}` }}>{thinking ? 'ביטול' : 'מההתחלה'}</button>
              )}
            </div>
          </div>
        )}

        {plan && reply && !running && (
          <>
            <AgentPlanView plan={plan} edited={edited} onEdited={setEdited} running={running} tweakRunning={running ? tweakRunning : null}
              onTweak={(tweak, near) => void tweakPlan(tweak, near)} resultRef={resultRef}
              editor={{
                chat: true, dayEnd: dayLimit(reply.understanding, plan), minStops: reading?.min_stops ?? 1, onRevise: revise, onCancelRevise: () => abortRef.current?.abort(),
                revising, error: reviseError, revision: revision ?? undefined, onUndo: before ? undo : undefined,
              }}>
              {(edits) => (
                <div style={card}>
                  {edits.blocked && <div role="status" style={{ fontSize: 13, color: C.muted, marginBottom: 8 }}>{edits.blocked}</div>}
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    <button type="button" onClick={() => void save(edits)} disabled={saving || revising || edits.blocked !== null}
                      style={{ ...smallBtn, flex: '2 1 200px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8, background: edits.blocked || saving || revising ? '#94a3b8' : C.accent, color: '#fff', border: 'none', fontSize: 16 }}>
                      <Save size={18} aria-hidden="true" /> {saving ? 'שומר…' : 'שמירת המסלול'}
                    </button>
                    {/* The route builder and the community know only the site's own places. */}
                    {edits.stops.every((s) => s.id > 0) && (
                      <button type="button" onClick={() => openOnMap(edits, true)} disabled={saving || revising || edits.blocked !== null}
                        style={{ ...smallBtn, flex: '1 1 130px', background: '#faf5ff', color: '#7c3aed', border: '2px solid #7c3aed' }}>פרסום לכולם</button>
                    )}
                  </div>
                  <DayActions trip={toTrip(plan, edits)} packing={planPacking(plan, edits.stops, edits.endTime, { kids: reading?.small_kids, stroller: reading?.stroller, dog: reading?.dog })} />
                </div>
              )}
            </AgentPlanView>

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
