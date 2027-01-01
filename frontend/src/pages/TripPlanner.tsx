import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { ApiError, api, toast, type AgentPlanStop, type AiRoute, type AiRouteRequest, type PlanJobDetail, type PlanTweak } from '../api';
import AiLimitNotice, { isAiLimit } from '../components/AiLimitNotice';
import RouteGeneratingOverlay from '../components/RouteGeneratingOverlay';
import AgentPlanView, { type PlanEdits } from '../components/AgentPlanView';
import { useAuth } from '../context/AuthContext';
import PlanJobControls from '../components/planner/PlanJobControls';
import PlanRunningNotice from '../components/planner/PlanRunningNotice';
import { isPlanRunning, usePlannerJob } from '../hooks/usePlannerJob';
import { useKeptOnlyOnBack, useSessionState } from '../hooks/useSessionState';
import { editedConditions, routeToPlan } from '../utils/routePlan';
import { FORM_AGENTS } from '../utils/agents';
import { buildRevision, hasEdits, keepMarks } from '../utils/planRevision';
import { frameToSave, stopsToSave } from '../utils/savedTrip';
import { toMinutes } from '../utils/routeSchedule';
import { defaultTripSchedule, describeReviseError, describeRouteError, isAbortError, saveDraft, takeDraft, type RouteErrorInfo } from '../utils/aiRoutePlanner';
import {
  Baby, Droplets, FerrisWheel, Footprints, Gem, Heart, House, Landmark, MapPin,
  Mountain, PenLine, Save, Sparkles, TriangleAlert, User, Users, Waves, Wine, type LucideIcon,
} from 'lucide-react';
import IconText from '../components/IconText';
import DateField from '../components/DateField';
import TimeField from '../components/TimeField';
import StartPoint from '../components/route-builder/StartPoint';
import { chip } from '../components/route-builder/ui';
import DayWeatherCard from '../components/planner/DayWeatherCard';
import PinnedStops from '../components/planner/PinnedStops';
import StopCount from '../components/planner/StopCount';
import { useDayCheck } from '../hooks/useDayCheck';
import {
  buildRequest, checkRequest, cleanAnswers, dayLongEnough, emptyAnswers, inIsrael, LAST_STEP, readWizard, WIZARD_STEPS, writeWizard, type WizardAnswers,
} from '../utils/tripWizard';
import { REGION_ICONS } from '../utils/regionIcons';
import { askConfirm } from '../utils/confirm';

/** Today in Israel, "YYYY-MM-DD": the earliest trip date the form accepts. */
const todayIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());

// These stay local — UI-only choices not stored in backend
const GROUP_TYPES = [
  { id: 'solo',    name: 'יחיד',           icon: User },
  { id: 'couple',  name: 'זוג',             icon: Heart },
  { id: 'family',  name: 'משפחה',           icon: Baby },
  { id: 'friends', name: 'חברים',           icon: Users },
];

const STYLES: { id: string; name: string; icon: LucideIcon }[] = [
  { id: 'history', name: 'היסטוריה ותרבות', icon: Landmark },
  { id: 'water',   name: 'מים ומעיינות',    icon: Droplets },
  // One chip for both: "צילום ונוף" and "נופים ומצפים" looked the same to users. It sends both
  // styles (photo → lookouts/geology, nature → reserves/forests/springs), see requestStyles.
  { id: 'nature',  name: 'נוף, מצפים וצילום', icon: Mountain },
  { id: 'hiking',  name: 'טיולים ומסלולים', icon: Footprints },
  { id: 'beach',   name: 'חופים וים',       icon: Waves },
  { id: 'geology', name: 'גיאולוגיה',       icon: Gem },
  { id: 'wine',    name: 'יין ואוכל',       icon: Wine },
  { id: 'village', name: 'כפרים ומסורת',    icon: House },
  { id: 'family_activities', name: 'פעילויות לילדים', icon: FerrisWheel },
];

const FALLBACK_CENTER = { lat: 32.0, lng: 34.9 };

const END_TEXTS = {
  title: 'איפה מסיימים?', hint: 'יישוב, כתובת או נקודה', chosen: 'מסיימים ב', note: 'נחשב גם את הנסיעה לשם',
  search: 'חיפוש נקודת סיום', change: 'שנה נקודת סיום',
};
const START_TEXTS = {
  title: 'מאיפה יוצאים?', hint: 'לא חובה', chosen: 'יוצאים מ', note: 'נחשב את הנסיעה מכאן לעצירה הראשונה',
  search: 'חיפוש נקודת יציאה', change: 'שנה נקודת יציאה',
};
const OUTSIDE_ISRAEL = 'הנקודה הזאת מחוץ לישראל. צריך לבחור נקודה בארץ.';

const fieldTitle: React.CSSProperties = { fontSize: 14, fontWeight: 800, color: '#475569', display: 'block', marginBottom: 8, textAlign: 'right' };
const timeBox: React.CSSProperties = { padding: '10px 12px', border: '2px solid #e2e8f0', borderRadius: 12, background: '#f8fafc', color: '#334155' };

export default function TripPlanner() {
  const navigate = useNavigate();
  const location = useLocation();
  const [step, setStep] = useState(0);
  // Opens on a time that hasn't passed: later today, or tomorrow when it's too late (e.g. 20:09).
  const [initialSchedule] = useState(() => defaultTripSchedule());
  const [form, setForm] = useState<WizardAnswers>(() => emptyAnswers(initialSchedule));
  const set = (change: Partial<WizardAnswers>) => setForm(f => ({ ...f, ...change }));
  const { region, groupType, styles, startTime, endTime, date, start, end, pins } = form;
  const { isLoggedIn } = useAuth();
  const [limit, setLimit] = useState<ApiError | null>(null);
  const [otherRunning, setOtherRunning] = useState(false);
  const [genError, setGenError] = useState<RouteErrorInfo | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  useKeptOnlyOnBack('tripPlanner.');
  // The planned day, shown before saving (swap a stop, add one anyway, tweak). Kept for this tab, so
  // opening a place from it and pressing back brings it back, with the user's edits.
  const [result, setResult] = useSessionState<AiRoute | null>('tripPlanner.result', null);
  const [edited, setEdited] = useSessionState<AgentPlanStop[] | null>('tripPlanner.edited', null);
  /** The day before the last update by the agent, for "undo". */
  const [beforeUpdate, setBeforeUpdate] = useSessionState<{ result: AiRoute; edited: AgentPlanStop[] | null } | null>('tripPlanner.beforeUpdate', null);
  const [revising, setRevising] = useState(false);
  const [reviseError, setReviseError] = useState<string | null>(null);
  const [lastRequest, setLastRequest] = useSessionState<AiRouteRequest | null>('tripPlanner.request', null);
  const [answers, setAnswers] = useSessionState<WizardAnswers | null>('tripPlanner.answers', null);
  const [tweakRunning, setTweakRunning] = useState<PlanTweak | null>(null);
  const [savingTrip, setSavingTrip] = useState(false);

  const background = usePlannerJob({ kind: 'form', keys: FORM_AGENTS, enabled: isLoggedIn, onEnd: showOutcome, onEdit: (job) => { restoreAnswers(job); backToQuestions(); } });
  const { running } = background;

  /** True when the questions came back from a saved draft (shows "continuing where you left off"). */
  const [restored, setRestored] = useState(false);

  // Restore the wizard: after the login page, the answers behind a kept result, or the draft kept
  // on this device (a refresh or a closed tab used to send the user back to question 1, empty).
  useEffect(() => {
    const kept = readWizard();
    const back = answers && cleanAnswers(answers);
    const draft = takeDraft() ?? (back ? { ...back, step: LAST_STEP } : null) ?? kept;
    if (!draft) return;
    if (draft === kept && (kept.region || kept.groupType || kept.styles.length)) setRestored(true);
    const { step: keptStep, ...keptForm } = draft;
    setStep(keptStep);
    setForm(f => ({ ...keptForm, date: keptForm.date || f.date }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival
  }, []);

  // Keep the questions on every change (skipped while nothing is chosen yet).
  useEffect(() => {
    if (result) return;
    if (!region && !groupType && !start && step === 0) return;
    writeWizard({ ...form, step });
  }, [step, form, region, groupType, start, result]);

  const startOver = () => {
    writeWizard(null);
    setRestored(false);
    setStep(0);
    setForm(emptyAnswers(initialSchedule));
  };

  /** Header back: one question back; on the first question, leave (asking first if answers would be dropped). */
  const handleBack = async () => {
    if (result) { navigate(-1); return; }
    if (step > 0) { setStep(step - 1); return; }
    if (region) {
      const leave = await askConfirm({
        title: 'לצאת מהתכנון?',
        message: 'הבחירות שלך נשמרות במכשיר הזה ליום אחד, ואפשר להמשיך מאיפה שעצרת.',
        confirmText: 'יציאה',
        cancelText: 'להישאר',
      });
      if (!leave) return;
    }
    navigate(-1);
  };

  // An update of the day on screen stops when the user leaves the page; a new plan goes on without it.
  useEffect(() => () => abortRef.current?.abort(), []);
  const [locating, setLocating] = useState(false);
  const [startError, setStartError] = useState('');
  const [endError, setEndError] = useState('');
  /** "Another place" was chosen and the place isn't yet. */
  const [endOther, setEndOther] = useState(false);
  const [pinOpen, setPinOpen] = useState(false);
  const [apiRegions, setApiRegions] = useState<Array<{ id: string; name: string; icon: LucideIcon; center?: { lat: number; lng: number } }>>([]);

  const pickStart = (point: { lat: number; lng: number }, label: string) => {
    if (!inIsrael(point)) { setStartError(OUTSIDE_ISRAEL); return; }
    setStartError('');
    set({ start: { lat: point.lat, lng: point.lng, label } });
  };
  const pickEnd = (point: { lat: number; lng: number }, label: string) => {
    if (!inIsrael(point)) { setEndError(OUTSIDE_ISRAEL); return; }
    setEndError('');
    setEndOther(false);
    set({ end: { lat: point.lat, lng: point.lng, label } });
  };
  /** Only when asked: the place the user leaves from isn't always where they are now. */
  const locate = () => {
    setStartError('');
    if (!navigator.geolocation) { setStartError('הדפדפן לא מאפשר איתור מיקום. אפשר לחפש יישוב או כתובת.'); return; }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => { setLocating(false); pickStart({ lat: pos.coords.latitude, lng: pos.coords.longitude }, 'המיקום הנוכחי'); },
      () => { setLocating(false); setStartError('לא הצלחנו לאתר את המיקום. אפשר לחפש יישוב או כתובת.'); },
      { timeout: 8000 },
    );
  };

  useEffect(() => {
    api.regions.list().then(regions => {
      setApiRegions(regions.map(r => ({ id: r.slug || String(r.id), name: r.name, icon: REGION_ICONS[r.name] || MapPin, center: { lat: Number(r.center_lat), lng: Number(r.center_lng) } })));
    }).catch(() => {
      // Fallback if regions fail to load
      setApiRegions([
        { id: 'golan', name: 'גולן' }, { id: 'galil_u', name: 'גליל עליון' },
        { id: 'galil_t', name: 'גליל תחתון' }, { id: 'carmel', name: 'כרמל' },
        { id: 'mercaz', name: 'מרכז' }, { id: 'jeru', name: 'ירושלים' },
        { id: 'darom', name: 'דרום' }, { id: 'eilat', name: 'אילת' },
      ].map(r => ({ ...r, icon: REGION_ICONS[r.name] || MapPin })));
    });
  }, []);

  const REGIONS = apiRegions;
  const chosenRegion = REGIONS.find(r => r.id === region);
  // The forecast and the pinned stops are checked as the answers change; nothing is planned yet.
  const check = useDayCheck(result ? null : checkRequest(form, chosenRegion?.name ?? ''));
  const hoursOk = dayLongEnough(startTime, endTime);

  const toggleStyle = (id: string) => {
    set({ styles: styles.includes(id) ? styles.filter(s => s !== id) : [...styles, id] });
  };

  const goToLogin = () => {
    // Keep the user's choices so they land back on the last step after login.
    saveDraft({ ...form, step });
    navigate('/Login', { state: { from: location } });
  };

  /** The answers behind a plan, from the plan itself: they are right on any device. */
  function restoreAnswers(job: PlanJobDetail): WizardAnswers | null {
    const kept = cleanAnswers((job.view as { answers?: unknown } | null)?.answers);
    if (kept) setForm(f => ({ ...kept, date: kept.date || f.date }));
    return kept;
  }

  /** A plan that ended, now or while the user was away: its day, or why there is none. */
  function showOutcome(job: PlanJobDetail) {
    const { tweak, near: _near, ...base } = job.request as AiRouteRequest;
    if (job.status === 'ready') {
      const route = job.result as AiRoute;
      setAnswers(restoreAnswers(job) ?? answers);
      setResult(route);
      setEdited(null);
      setBeforeUpdate(null);
      setReviseError(null);
      setGenError(null);
      setLastRequest(base);
      if (route.notice) toast.info(route.notice);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    // A change to the day on screen leaves it there; anything else goes back to its own questions.
    if (!result || !tweak || lastRequest?.date !== base.date || lastRequest?.region !== base.region) {
      setResult(null);
      setEdited(null);
      setBeforeUpdate(null);
      restoreAnswers(job);
      setStep(LAST_STEP);
    }
    const info = describeRouteError(new ApiError(job.error?.message ?? '', job.error?.code, 500));
    setGenError({ ...info, message: `${info.message}. לא חויבת על הניסיון הזה.`, canRetry: info.canRetry && !tweak });
  }

  /** Plans the day from the answers, or (tweak) runs the last request again with one change. */
  const handleGenerate = async (tweak?: PlanTweak, near: { lat: number; lng: number } | null = null) => {
    const base = tweak && lastRequest ? lastRequest : buildRequest(form, chosenRegion?.name || region);
    setGenError(null);
    setLimit(null);
    setOtherRunning(false);
    setTweakRunning(tweak ?? null);
    try {
      await background.start({ request: tweak ? { ...base, tweak, near } : base, view: { answers: tweak ? answers ?? form : form } });
    } catch (e) {
      console.error('Trip generation failed:', e);
      if (isPlanRunning(e)) setOtherRunning(true);
      else if (isAiLimit(e)) { setLimit(e); if (tweak) toast.error(e.message); }
      else setGenError(describeRouteError(e));
    }
  };

  /** "Tweak the plan" plans the day again, so the user's edits would go: ask first. */
  const tweakPlan = async (tweak: PlanTweak, near: { lat: number; lng: number } | null) => {
    const plan = result && routeToPlan(result);
    if (plan && (edited || hasEdits(plan, plan.stops))) {
      const go = await askConfirm({
        title: 'לבנות את היום מחדש?',
        message: 'הכיוונון מתכנן את היום מההתחלה, והשינויים שעשית במסלול יימחקו. כדי לשמור אותם אפשר לבקש "עדכון המסלול".',
        confirmText: 'לבנות מחדש',
      });
      if (!go) return;
    }
    await handleGenerate(tweak, near);
  };

  /** Sends only the update; the day on screen changes when a good answer is back, or not at all. */
  const reviseDay = async (stops: AgentPlanStop[], instruction: string): Promise<boolean> => {
    if (!result || !lastRequest) return false;
    const body = buildRevision(lastRequest, routeToPlan(result), stops, instruction);
    const controller = new AbortController();
    abortRef.current = controller;
    setRevising(true);
    setReviseError(null);
    try {
      const updated = await api.ai.reviseRoute(body, controller.signal);
      if (controller.signal.aborted) return false;
      setBeforeUpdate({ result, edited });
      setResult({ ...keepMarks(updated, body.day), ai_run_id: updated.ai_run_id ?? result.ai_run_id });
      setEdited(null);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return true;
    } catch (e) {
      if (isAbortError(e) || controller.signal.aborted) return false;
      console.error('Updating the route failed:', e);
      setReviseError(isAiLimit(e) ? e.message : describeReviseError(e));
      return false;
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setRevising(false);
    }
  };

  const undoUpdate = () => {
    if (!beforeUpdate) return;
    setResult(beforeUpdate.result);
    setEdited(beforeUpdate.edited);
    setBeforeUpdate(null);
  };

  /** Back to the questions: the result is dropped, the answers stay. */
  function backToQuestions() {
    background.leave();
    setResult(null);
    setEdited(null);
    setBeforeUpdate(null);
    setReviseError(null);
    setGenError(null);
    setStep(LAST_STEP);
  }

  /** Saves the day as shown (with the user's edits) and opens it. */
  const saveTrip = async (route: AiRoute, plan: ReturnType<typeof routeToPlan>, { stops: dayStops, edited: wasEdited, distanceKm, endTime: dayEnds, home }: PlanEdits) => {
    setSavingTrip(true);
    try {
      const saved = await api.trips.create({
        name: route.name,
        ai_run_id: route.ai_run_id,
        description: route.description,
        why: route.why ?? null,
        conditions: wasEdited ? editedConditions(route.conditions, plan, dayStops) : route.conditions ?? null,
        region: route.region,
        region_id: route.region_id,
        group_type: GROUP_TYPES.find(g => g.id === route.group_type)?.name ?? route.group_type,
        style: route.style,
        day_frame: frameToSave(plan.departure, home),
        total_duration_hours: wasEdited
          ? Math.round(Math.max(0, toMinutes(dayEnds) - toMinutes(plan.departure?.time ?? plan.startTime)) / 6) / 10
          : route.total_duration_hours,
        total_distance_km: wasEdited ? distanceKm : route.total_distance_km,
        stops: stopsToSave(dayStops),
      });
      // So the history and the notification open the saved trip.
      if (background.shown) void api.planJobs.patch(background.shown, { route_id: Number(saved.id) }).catch(() => undefined);
      background.leave();
      setResult(null);
      setEdited(null);
      setBeforeUpdate(null);
      setLastRequest(null);
      setAnswers(null);
      writeWizard(null);
      toast.success('המסלול נשמר ב"הטיולים שלי"');
      navigate(`/TripDetail?id=${saved.id}`);
    } catch (e) {
      console.error('Saving the trip failed:', e);
      toast.error('לא הצלחנו לשמור את המסלול. נסו שוב.');
    } finally {
      setSavingTrip(false);
    }
  };

  /** Without a start point there is nowhere to return to. */
  const endsAtLast = end === 'last' || (end === 'start' && !start);

  const canNext = [
    !!region,
    hoursOk && !endOther,
    !!groupType,
    styles.length > 0,
  ][step] ?? false;
  /** Known problems with the pinned stops are fixed by the user before planning. */
  const canPlan = hoursOk && check.conflicts.length === 0 && !pinOpen;

  return (
    <div style={{ minHeight: '100vh', background: '#f8fafc', display: 'flex', flexDirection: 'column', width: '100%' }}>

      {/* ── Header (Full Width) ── */}
      <div style={{
        background: 'linear-gradient(160deg, #0d9e6e 0%, #0bba7e 100%)',
        width: '100%',
      }}>
        {/* Header Content (Centered) */}
        <div className={result ? 'wide-on-desktop' : 'mid-on-desktop'} style={{
          maxWidth: 600, margin: '0 auto', position: 'relative',
          paddingTop: 48, paddingBottom: 64, paddingLeft: 20, paddingRight: 20, textAlign: 'center'
        }}>
          {/* Back button: one question back (see handleBack) */}
          <button type="button" onClick={() => void handleBack()} aria-label={step > 0 && !result ? 'לשאלה הקודמת' : 'יציאה מהתכנון'} style={{
            position: 'absolute', top: 16, right: 16,
            background: 'rgba(255,255,255,0.2)', border: 'none',
            borderRadius: 12, padding: '8px 12px', cursor: 'pointer', color: '#fff',
          }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="9 18 15 12 9 6" />
            </svg>
          </button>

          <div style={{
            display: 'inline-flex', alignItems: 'center', gap: 6,
            background: 'rgba(255,255,255,0.2)', borderRadius: 16,
            padding: '5px 14px', marginBottom: 12, fontSize: 12, fontWeight: 600, color: '#fff',
          }}>
            <Sparkles size={13} aria-hidden="true" /> מתכנן מסלול חכם
          </div>
          <h1 style={{ fontSize: 26, fontWeight: 800, color: '#fff', marginBottom: 6 }}>בוא ניצור לך מסלול</h1>
          <p style={{ fontSize: 14, color: 'rgba(255,255,255,0.85)', fontWeight: 500 }}>
            ענה על כמה שאלות ונבנה לך יום מושלם
          </p>
        </div>
      </div>

      {/* ── Main Content Container (Centered) ── */}
      <div className={result ? 'wide-on-desktop' : 'mid-on-desktop'} style={{ maxWidth: 600, margin: '0 auto', width: '100%', padding: '0 16px', position: 'relative', zIndex: 10, marginTop: -32, paddingBottom: 60 }}>

        {result ? (() => {
          const plan = routeToPlan(result);
          return (
            <div className="desk-split spaced" style={{ display: 'grid', gap: 14, marginBottom: 14 }}>
              <AgentPlanView plan={plan} edited={edited} onEdited={setEdited} running={running} tweakRunning={running ? tweakRunning : null}
                onTweak={(tweak, near) => void tweakPlan(tweak, near)}
                editor={lastRequest ? {
                  dayEnd: lastRequest.endTime, minStops: lastRequest.stopsRange?.min ?? 1, revising, error: reviseError,
                  onRevise: reviseDay, onCancelRevise: () => abortRef.current?.abort(),
                  revision: result.revision, onUndo: beforeUpdate ? undoUpdate : undefined,
                } : undefined}>
                {(edits) => (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                    {edits.blocked && <div role="status" style={{ flexBasis: '100%', fontSize: 13, color: '#64748b', textAlign: 'center' }}>{edits.blocked}</div>}
                    <button type="button" onClick={() => void saveTrip(result, plan, edits)} disabled={savingTrip || running || revising || edits.blocked !== null}
                      style={{ flex: 2, padding: '16px', border: 'none', borderRadius: 16, background: edits.blocked ? '#cbd5e1' : '#0d9e6e', color: '#fff', fontSize: 16, fontWeight: 800, cursor: savingTrip ? 'wait' : 'pointer', fontFamily: 'Heebo, sans-serif' }}>
                      <IconText icon={Save} size={18} gap={8}>{savingTrip ? 'שומר…' : 'שמור את המסלול'}</IconText>
                    </button>
                    <button type="button" onClick={backToQuestions} disabled={savingTrip || running || revising}
                      style={{ flex: 1, padding: '16px', border: '2px solid #cbd5e1', borderRadius: 16, background: '#fff', color: '#475569', fontSize: 15, fontWeight: 800, cursor: 'pointer', fontFamily: 'Heebo, sans-serif' }}>
                      חזרה לשאלות
                    </button>
                  </div>
                )}
              </AgentPlanView>
            </div>
          );
        })() : (
          <>
          {/* Stepper */}
          <div style={{
            background: '#fff', borderRadius: 16,
            boxShadow: '0 8px 32px rgba(0,0,0,0.08)', padding: '20px 16px',
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            marginBottom: 24,
          }}>
            {WIZARD_STEPS.map((label, i) => {
              const done = i < step;
              const active = i === step;
              const stepBg = done || active ? '#0d9e6e' : '#f1f5f9';
              const stepBorder = done || active ? '2px solid #0d9e6e' : '2px solid #e2e8f0';
              return (
                <React.Fragment key={label}>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
                    <div style={{
                      width: 32, height: 32, borderRadius: '50%',
                      background: stepBg,
                      color: done || active ? '#fff' : '#94a3b8',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      fontSize: 13, fontWeight: 800, border: stepBorder,
                    }}>
                      {done ? (
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>
                      ) : (i + 1)}
                    </div>
                    <span style={{ fontSize: 11, fontWeight: 700, color: active ? '#0d9e6e' : '#94a3b8' }}>{label}</span>
                  </div>
                  {i < WIZARD_STEPS.length - 1 && (
                    <div style={{ flex: 1, height: 3, background: i < step ? '#0d9e6e' : '#e2e8f0', marginBottom: 16, borderRadius: 3, margin: '0 4px' }} />
                  )}
                </React.Fragment>
              );
            })}
          </div>

          {restored && (
            <div role="status" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, background: '#ecfdf5', border: '1px solid #a7f3d0', borderRadius: 12, padding: '10px 14px', marginBottom: 14, direction: 'rtl', fontSize: 14, color: '#065f46', fontWeight: 600 }}>
              <span>ממשיכים מאיפה שעצרת</span>
              <button type="button" onClick={startOver} style={{ background: 'none', border: 'none', color: '#047857', fontWeight: 800, cursor: 'pointer', fontFamily: 'Heebo, sans-serif', textDecoration: 'underline' }}>
                התחלה מחדש
              </button>
            </div>
          )}

          {/* Free-text alternative: the same agents, from a sentence */}
          {step === 0 && (
            <button
              type="button"
              onClick={() => navigate('/AgentPlanner')}
              style={{
                width: '100%', display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14, padding: '12px 16px',
                background: '#f0fdf8', border: '1.5px dashed #6ee7b7', borderRadius: 14, cursor: 'pointer',
                fontFamily: 'Heebo, sans-serif', direction: 'rtl', textAlign: 'right',
              }}
            >
              <PenLine size={22} color="#0d9e6e" aria-hidden="true" style={{ flexShrink: 0 }} />
              <span style={{ flex: 1 }}>
                <span style={{ display: 'block', fontSize: 14, fontWeight: 800, color: '#065f46' }}>מעדיפים לכתוב במילים שלכם?</span>
                <span style={{ display: 'block', fontSize: 12, color: '#047857' }}>למשל "טיול קל עם ילדים בגליל עם מים, מחר מ-9" — והסוכנים יבנו את היום</span>
              </span>
              <span aria-hidden="true" style={{ color: '#0d9e6e', fontWeight: 800 }}>←</span>
            </button>
          )}

          {/* Step Content */}
          <div style={{
            background: '#fff', borderRadius: 16,
            boxShadow: '0 4px 20px rgba(0,0,0,0.05)',
            padding: '32px 20px',
            marginBottom: 24,
          }}>
            {/* STEP 0: Region */}
            {step === 0 && (
              <>
                <h2 style={{ fontSize: 22, fontWeight: 800, color: '#0f172a', marginBottom: 4, textAlign: 'center' }}>לאן נוסעים?</h2>
                <p style={{ fontSize: 14, color: '#64748b', marginBottom: 24, textAlign: 'center' }}>בחרו את האזור לטיול</p>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 16 }} aria-busy={REGIONS.length === 0}>
                  {/* Placeholders while the regions load, so the question never shows with no answers. */}
                  {REGIONS.length === 0 && Array.from({ length: 8 }, (_, i) => (
                    <div key={i} aria-hidden="true" style={{ height: 106, borderRadius: 16, background: 'linear-gradient(90deg, #f1f5f9 25%, #e2e8f0 50%, #f1f5f9 75%)', backgroundSize: '200% 100%', animation: 'shimmer 1.4s infinite' }} />
                  ))}
                  {REGIONS.map(r => (
                    <button key={r.id} type="button" aria-pressed={region === r.id} onClick={() => set({ region: r.id })} style={{
                      border: `2px solid ${region === r.id ? '#0d9e6e' : '#f1f5f9'}`,
                      borderRadius: 16, padding: '20px 12px', background: region === r.id ? '#f0fdf8' : '#fff',
                      cursor: 'pointer', display: 'flex', flexDirection: 'column',
                      alignItems: 'center', gap: 12, transition: 'all 0.2s ease',
                      boxShadow: region === r.id ? '0 4px 12px rgba(13, 158, 110, 0.15)' : 'none'
                    }}>
                      <IconText icon={r.icon} size={30} color={region === r.id ? '#0d9e6e' : '#64748b'} />
                      <span style={{ fontSize: 15, fontWeight: 800, color: region === r.id ? '#0d9e6e' : '#334155' }}>{r.name}</span>
                    </button>
                  ))}
                </div>
                <div style={{ marginTop: 28 }}>
                  <label htmlFor="tp-date" style={fieldTitle}>מתי?</label>
                  <DateField id="tp-date" value={date} min={todayIso()} onChange={d => set({ date: d })} placeholder="היום" style={{
                    width: '100%', padding: '14px 16px', border: '2px solid #e2e8f0', boxSizing: 'border-box',
                    borderRadius: 14, fontSize: 15, marginBottom: 12, fontFamily: 'Heebo, sans-serif',
                    background: '#f8fafc', color: '#334155',
                  }} />
                  {chosenRegion && <DayWeatherCard check={check} regionName={chosenRegion.name} />}
                </div>
              </>
            )}

            {/* STEP 1: Where from, when, and where the day ends */}
            {step === 1 && (
              <div style={{ maxWidth: 460, margin: '0 auto', direction: 'rtl' }}>
                <h2 style={{ fontSize: 22, fontWeight: 800, color: '#0f172a', marginBottom: 4, textAlign: 'center' }}>מאיפה ומתי יוצאים?</h2>
                <p style={{ fontSize: 14, color: '#64748b', marginBottom: 24, textAlign: 'center' }}>נחשב את הנסיעה לעצירה הראשונה ובחזרה</p>

                <StartPoint start={start} label={start?.label ?? ''} geoLoading={locating} geoError={startError}
                  onLocate={locate} onPick={pickStart} onClear={() => { set({ start: null }); setStartError(''); }} texts={START_TEXTS} />

                <div style={{ display: 'flex', gap: 12, margin: '24px 0 8px', alignItems: 'center' }}>
                  {/* RTL row: start on the right, end on the left */}
                  <div style={{ flex: 1 }}>
                    <div style={{ ...fieldTitle, textAlign: 'center' }}>שעת יציאה</div>
                    <TimeField label="שעת יציאה" idPrefix="tp-start" value={startTime} onChange={t => set({ startTime: t })} style={timeBox} />
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ ...fieldTitle, textAlign: 'center' }}>שעת סיום</div>
                    <TimeField label="שעת סיום" idPrefix="tp-end" value={endTime} onChange={t => set({ endTime: t })} style={timeBox} />
                  </div>
                </div>
                {!hoursOk && <div role="alert" style={{ fontSize: 13, color: '#dc2626', textAlign: 'right' }}>שעת הסיום צריכה להיות לפחות שעה אחרי היציאה.</div>}

                <div style={{ ...fieldTitle, marginTop: 24 }}>איך מסיימים את היום?</div>
                <div role="group" aria-label="איך מסיימים את היום" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
                  {start && <button type="button" aria-pressed={end === 'start' && !endOther} onClick={() => { setEndOther(false); set({ end: 'start' }); }} style={chip(end === 'start' && !endOther)}>חזרה לנקודת היציאה</button>}
                  <button type="button" aria-pressed={endsAtLast && !endOther} onClick={() => { setEndOther(false); set({ end: 'last' }); }} style={chip(endsAtLast && !endOther)}>בעצירה האחרונה</button>
                  <button type="button" aria-pressed={typeof end === 'object' || endOther} onClick={() => { if (typeof end !== 'object') setEndOther(true); }} style={chip(typeof end === 'object' || endOther)}>במקום אחר</button>
                </div>
                {(endOther || typeof end === 'object') && (
                  <StartPoint start={typeof end === 'object' ? end : null} label={typeof end === 'object' ? end.label : ''} geoLoading={false} geoError={endError}
                    onPick={pickEnd} onClear={() => { set({ end: start ? 'start' : 'last' }); setEndOther(true); }} texts={END_TEXTS} />
                )}
                {!endsAtLast && !endOther && <div style={{ fontSize: 12, color: '#64748b', marginTop: 8, textAlign: 'right' }}>שעת הסיום היא שעת ההגעה, כולל הנסיעה.</div>}
              </div>
            )}

            {/* STEP 2: Group type */}
            {step === 2 && (
              <>
                <h2 style={{ fontSize: 22, fontWeight: 800, color: '#0f172a', marginBottom: 4, textAlign: 'center' }}>עם מי הטיול?</h2>
                <p style={{ fontSize: 14, color: '#64748b', marginBottom: 24, textAlign: 'center' }}>זה יעזור לנו להתאים את המסלול</p>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 16 }}>
                  {GROUP_TYPES.map(g => (
                    <button key={g.id} type="button" aria-pressed={groupType === g.id} onClick={() => set({ groupType: g.id })} style={{
                      border: `2px solid ${groupType === g.id ? '#0d9e6e' : '#f1f5f9'}`,
                      borderRadius: 16, padding: '28px 12px', background: groupType === g.id ? '#f0fdf8' : '#fff',
                      cursor: 'pointer', display: 'flex', flexDirection: 'column',
                      alignItems: 'center', gap: 12, transition: 'all 0.2s ease',
                      boxShadow: groupType === g.id ? '0 4px 12px rgba(13, 158, 110, 0.15)' : 'none'
                    }}>
                      <IconText icon={g.icon} size={34} color={groupType === g.id ? '#0d9e6e' : '#64748b'} />
                      <span style={{ fontSize: 16, fontWeight: 800, color: groupType === g.id ? '#0d9e6e' : '#334155' }}>{g.name}</span>
                    </button>
                  ))}
                </div>
              </>
            )}

            {/* STEP 3: Styles */}
            {step === 3 && (
              <>
                <h2 style={{ fontSize: 22, fontWeight: 800, color: '#0f172a', marginBottom: 4, textAlign: 'center' }}>מה מעניין אותך?</h2>
                <p style={{ fontSize: 14, color: '#64748b', marginBottom: 24, textAlign: 'center' }}>אפשר לבחור כמה אפשרויות</p>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 16 }}>
                  {STYLES.map(st => {
                    const active = styles.includes(st.id);
                    return (
                      <button key={st.id} type="button" aria-pressed={styles.includes(st.id)} onClick={() => toggleStyle(st.id)} style={{
                        border: `2px solid ${active ? '#0d9e6e' : '#f1f5f9'}`,
                        borderRadius: 16, padding: '24px 12px', background: active ? '#f0fdf8' : '#fff',
                        cursor: 'pointer', display: 'flex', flexDirection: 'column',
                        alignItems: 'center', gap: 12, transition: 'all 0.2s ease',
                        boxShadow: active ? '0 4px 12px rgba(13, 158, 110, 0.15)' : 'none'
                      }}>
                        <IconText icon={st.icon} size={30} color={active ? '#0d9e6e' : '#64748b'} />
                        <span style={{ fontSize: 14, fontWeight: 800, color: active ? '#0d9e6e' : '#334155', textAlign: 'center' }}>{st.name}</span>
                      </button>
                    );
                  })}
                </div>
              </>
            )}

            {/* STEP 4: How many stops, and the ones the user fixes */}
            {step === LAST_STEP && (
              <div style={{ maxWidth: 460, margin: '0 auto', direction: 'rtl' }}>
                <h2 style={{ fontSize: 22, fontWeight: 800, color: '#0f172a', marginBottom: 4, textAlign: 'center' }}>העצירות שלך</h2>
                <p style={{ fontSize: 14, color: '#64748b', marginBottom: 24, textAlign: 'center' }}>כמה עצירות, ומה כבר קבוע?</p>

                <div style={fieldTitle}>כמה עצירות ביום?</div>
                <StopCount min={form.stopsMin} max={form.stopsMax} onChange={(stopsMin, stopsMax) => set({ stopsMin, stopsMax })} />
                {pins.length > 0 && <div style={{ fontSize: 12, color: '#64748b', marginTop: 8, textAlign: 'right' }}>כולל העצירות שקבעת.</div>}

                <div style={{ ...fieldTitle, marginTop: 28, marginBottom: 2 }}>יש לך עצירה קבועה?</div>
                <div style={{ fontSize: 13, color: '#64748b', marginBottom: 12, textAlign: 'right' }}>הזמנה ליקב, מסעדה או כל מקום בשעה מסוימת. נבנה את שאר היום סביבה ולא נזיז אותה.</div>
                <PinnedStops pins={pins} onChange={next => set({ pins: next })} conflicts={check.conflicts} risks={check.risks}
                  center={chosenRegion?.center ?? FALLBACK_CENTER} defaultStart="12:00" onEditing={setPinOpen} />

                {chosenRegion && <div style={{ marginTop: 24 }}><DayWeatherCard check={check} regionName={chosenRegion.name} /></div>}
              </div>
            )}
          </div>

          {!canPlan && step === LAST_STEP && (
            <div role="status" style={{ fontSize: 13, color: '#64748b', textAlign: 'center', marginBottom: 10 }}>
              {pinOpen ? 'צריך לשמור או לבטל את העצירה שבעריכה לפני שיוצרים מסלול.' : !hoursOk ? 'שעת הסיום צריכה להיות לפחות שעה אחרי היציאה.' : 'צריך לסדר את העצירות הקבועות לפני שיוצרים מסלול.'}
            </div>
          )}

          {/* Bottom Buttons */}
          <div style={{ display: 'flex', gap: 16 }}>
            {step > 0 && (
              <button onClick={() => setStep(s => s - 1)} style={{
                flex: 1, padding: '18px', border: '2px solid #cbd5e1',
                borderRadius: 16, background: '#fff', fontSize: 16, fontWeight: 800,
                cursor: 'pointer', color: '#475569', fontFamily: 'Heebo, sans-serif',
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
                transition: 'all 0.2s ease'
              }}>
                חזרה
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="9 18 15 12 9 6" />
                </svg>
              </button>
            )}

            {step < LAST_STEP ? (
              <button
                onClick={() => setStep(s => s + 1)}
                disabled={!canNext}
                style={{
                  flex: 2, padding: '18px', border: 'none',
                  borderRadius: 16,
                  background: canNext ? '#6ee7b7' : '#e2e8f0',
                  color: canNext ? '#064e3b' : '#94a3b8',
                  fontSize: 16, fontWeight: 800, cursor: canNext ? 'pointer' : 'not-allowed',
                  fontFamily: 'Heebo, sans-serif',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
                  transition: 'all 0.2s ease'
                }}
              >
                המשך
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="15 18 9 12 15 6" />
                </svg>
              </button>
            ) : (
              <button
                onClick={() => void handleGenerate()}
                disabled={running || !canPlan}
                style={{
                  flex: 2, padding: '18px', border: 'none',
                  borderRadius: 16,
                  background: canPlan ? '#6ee7b7' : '#e2e8f0',
                  color: canPlan ? '#064e3b' : '#94a3b8', fontSize: 16, fontWeight: 800,
                  cursor: running ? 'wait' : canPlan ? 'pointer' : 'not-allowed',
                  fontFamily: 'Heebo, sans-serif',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
                  transition: 'all 0.2s ease'
                }}
              >
                <IconText icon={Sparkles} size={18} gap={8}>צרו מסלול</IconText>
              </button>
            )}
          </div>
          </>
        )}

        {otherRunning && <div style={{ margin: '12px 0' }}><PlanRunningNotice /></div>}
        {limit && <div style={{ margin: '12px 0' }}><AiLimitNotice error={limit} /></div>}
        {genError && (
          <div role="alert" style={{ margin: '12px 0', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 12, padding: '12px 16px', color: '#dc2626', fontSize: 13, fontWeight: 600, textAlign: 'center', direction: 'rtl' }}>
            <IconText icon={TriangleAlert} size={15} gap={6}>{genError.message}</IconText>
            {(genError.canRetry || genError.kind === 'auth') && (
              <div style={{ marginTop: 10 }}>
                <button
                  type="button"
                  onClick={genError.kind === 'auth' ? goToLogin : () => void handleGenerate()}
                  style={{ background: '#dc2626', color: '#fff', border: 'none', borderRadius: 10, padding: '8px 18px', fontSize: 13, fontWeight: 800, cursor: 'pointer', fontFamily: 'Heebo, sans-serif' }}
                >
                  {genError.kind === 'auth' ? 'התחברות' : 'נסו שוב'}
                </button>
              </div>
            )}
          </div>
        )}

        {running && (
          <RouteGeneratingOverlay phase="planning" keys={background.visible} state={background.state} startedAt={background.startedAt} estimate>
            {background.offline && <p role="status" style={{ margin: '12px 0 0', fontSize: 14, color: '#b91c1c' }}>אין חיבור כרגע. התכנון ממשיך בשרת, ונתעדכן כשהחיבור יחזור.</p>}
            <PlanJobControls job={background.job} onCancel={() => void background.cancel()} canceling={background.canceling} />
          </RouteGeneratingOverlay>
        )}

      </div>
    </div>
  );
}