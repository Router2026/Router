import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { api, streamGenerateRoute, toast, type AgentPlanStop, type AiGroupType, type AiRoute, type AiRouteRequest, type PlanTweak } from '../api';
import RouteGeneratingOverlay, { type GeneratingPhase } from '../components/RouteGeneratingOverlay';
import AgentPlanView, { type PlanEdits } from '../components/AgentPlanView';
import { useAgentRun } from '../hooks/useAgentRun';
import { useKeptOnlyOnBack, useSessionState } from '../hooks/useSessionState';
import { editedConditions, routeToPlan } from '../utils/routePlan';
import { FORM_AGENTS } from '../utils/agents';
import { defaultTripSchedule, describeRouteError, isAbortError, saveDraft, takeDraft, type RouteErrorInfo } from '../utils/aiRoutePlanner';
import {
  Baby, Droplets, FerrisWheel, Footprints, Gem, Heart, House, Landmark, MapPin,
  Mountain, PenLine, Save, Search, Sparkles, TriangleAlert, User, Users, Waves, Wine, type LucideIcon,
} from 'lucide-react';
import IconText from '../components/IconText';
import DateField from '../components/DateField';
import TimeField from '../components/TimeField';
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

/** Styles as the server knows them: the merged landscape chip stands for nature + photo. */
const requestStyles = (chosen: string[]) => [...new Set(chosen.flatMap(s => (s === 'nature' || s === 'photo' ? ['nature', 'photo'] : [s])))];

const STOP_COUNTS = ['3', '5', '7'];

/** The form's answers, kept with the result so "back to the questions" finds them after leaving the page. */
interface Answers { region: string; groupType: string; styles: string[]; startTime: string; endTime: string; stops: string; date: string }
const STEPS = ['אזור', 'הרכב', 'סגנון', 'פרטים'];

/**
 * The questions in progress, kept on this device so a refresh or a closed tab doesn't lose them.
 * A day old at most; cleared once the day is planned and saved, or by "start over".
 */
const WIZARD_KEY = 'router:tripPlanner.wizard';
const WIZARD_MAX_AGE_MS = 24 * 60 * 60 * 1000;
type WizardDraft = Answers & { step: number; savedAt: number };

function readWizard(): WizardDraft | null {
  try {
    const raw = localStorage.getItem(WIZARD_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as Partial<WizardDraft>;
    if (typeof d.savedAt !== 'number' || Date.now() - d.savedAt > WIZARD_MAX_AGE_MS) return null;
    if (typeof d.region !== 'string' || typeof d.groupType !== 'string' || !Array.isArray(d.styles)) return null;
    return d as WizardDraft;
  } catch { return null; }
}
function writeWizard(d: WizardDraft | null) {
  try {
    if (d) localStorage.setItem(WIZARD_KEY, JSON.stringify(d));
    else localStorage.removeItem(WIZARD_KEY);
  } catch { /* not kept; the wizard still works */ }
}


export default function TripPlanner() {
  const navigate = useNavigate();
  const location = useLocation();
  const [step, setStep] = useState(0);
  const [region, setRegion] = useState('');
  const [groupType, setGroupType] = useState('');
  const [styles, setStyles] = useState<string[]>([]);
  // Opens on a time that hasn't passed: later today, or tomorrow when it's too late (e.g. 20:09).
  const [initialSchedule] = useState(() => defaultTripSchedule());
  const [startTime, setStartTime] = useState(initialSchedule.startTime);
  const [endTime, setEndTime] = useState(initialSchedule.endTime);
  const [stops, setStops] = useState('5');
  const [date, setDate] = useState(initialSchedule.date);
  const [phase, setPhase] = useState<GeneratingPhase | null>(null);
  const [genError, setGenError] = useState<RouteErrorInfo | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const agents = useAgentRun(FORM_AGENTS);
  useKeptOnlyOnBack('tripPlanner.');
  // The planned day, shown before saving (swap a stop, add one anyway, tweak). Kept for this tab, so
  // opening a place from it and pressing back brings it back, with the user's edits.
  const [result, setResult] = useSessionState<AiRoute | null>('tripPlanner.result', null);
  const [edited, setEdited] = useSessionState<AgentPlanStop[] | null>('tripPlanner.edited', null);
  const [lastRequest, setLastRequest] = useSessionState<AiRouteRequest | null>('tripPlanner.request', null);
  const [answers, setAnswers] = useSessionState<Answers | null>('tripPlanner.answers', null);
  const [tweakRunning, setTweakRunning] = useState<PlanTweak | null>(null);
  const [savingTrip, setSavingTrip] = useState(false);

  /** True when the questions came back from a saved draft (shows "continuing where you left off"). */
  const [restored, setRestored] = useState(false);

  // Restore the wizard: after the login page, the answers behind a kept result, or the draft kept
  // on this device (a refresh or a closed tab used to send the user back to question 1, empty).
  useEffect(() => {
    const kept = readWizard();
    const draft = takeDraft() ?? (answers ? { ...answers, step: STEPS.length - 1 } : null) ?? kept;
    if (!draft) return;
    if (draft === kept && (kept.region || kept.groupType || kept.styles.length)) setRestored(true);
    setStep(draft.step);
    setRegion(draft.region);
    setGroupType(draft.groupType);
    setStyles([...new Set(draft.styles.map(s => (s === 'photo' ? 'nature' : s)))]);
    setStartTime(draft.startTime);
    setEndTime(draft.endTime);
    setStops(draft.stops);
    if (draft.date) setDate(draft.date);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival
  }, []);

  // Keep the questions on every change (skipped while nothing is chosen yet).
  useEffect(() => {
    if (result) return;
    if (!region && !groupType && styles.length === 0 && step === 0) return;
    writeWizard({ step, region, groupType, styles, startTime, endTime, stops, date, savedAt: Date.now() });
  }, [step, region, groupType, styles, startTime, endTime, stops, date, result]);

  const startOver = () => {
    writeWizard(null);
    setRestored(false);
    setStep(0); setRegion(''); setGroupType(''); setStyles([]); setStops('5');
    setStartTime(initialSchedule.startTime); setEndTime(initialSchedule.endTime); setDate(initialSchedule.date);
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

  // Cancel an in-flight request if the user leaves the page.
  useEffect(() => () => abortRef.current?.abort(), []);
  const [userLocation, setUserLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [locationLoading, setLocationLoading] = useState(false);
  const [apiRegions, setApiRegions] = useState<Array<{ id: string; name: string; icon: LucideIcon }>>([]);

  useEffect(() => {
    if (navigator.geolocation) {
      setLocationLoading(true);
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setUserLocation({ lat: pos.coords.latitude, lng: pos.coords.longitude });
          setLocationLoading(false);
        },
        () => setLocationLoading(false),
        { timeout: 8000 }
      );
    }
  }, []);

  useEffect(() => {
    api.regions.list().then(regions => {
      setApiRegions(regions.map(r => ({ id: r.slug || String(r.id), name: r.name, icon: REGION_ICONS[r.name] || MapPin })));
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

  const toggleStyle = (id: string) => {
    setStyles(prev => prev.includes(id) ? prev.filter(s => s !== id) : [...prev, id]);
  };

  const goToLogin = () => {
    // Keep the user's choices so they land back on the last step after login.
    saveDraft({ step, region, groupType, styles, startTime, endTime, stops, date });
    navigate('/Login', { state: { from: location } });
  };

  const cancelGenerate = () => {
    abortRef.current?.abort();
  };

  /** Plans the day from the answers, or (tweak) runs the last request again with one change. */
  const handleGenerate = async (tweak?: PlanTweak, near: { lat: number; lng: number } | null = null) => {
    const selectedRegionName = REGIONS.find(r => r.id === region)?.name || region;
    const base: AiRouteRequest = tweak && lastRequest ? lastRequest : {
      region: selectedRegionName,
      groupType: groupType as AiGroupType,
      styles: requestStyles(styles),
      startTime,
      endTime,
      maxStops: Number.parseInt(stops, 10) || undefined,
      userLocation,
      date: date || null,
    };
    const controller = new AbortController();
    abortRef.current = controller;
    setPhase('planning');
    setGenError(null);
    setTweakRunning(tweak ?? null);
    agents.reset();
    try {
      // Streams each agent's progress into the overlay, then resolves with the route.
      const route = await streamGenerateRoute(tweak ? { ...base, tweak, near } : base, agents.onStep, controller.signal);
      if (controller.signal.aborted) return;
      setResult(route);
      setEdited(null);
      setLastRequest(base);
      if (!tweak) setAnswers({ region, groupType, styles, startTime, endTime, stops, date });
      if (route.notice) toast.info(route.notice);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) {
      if (isAbortError(e)) return;
      console.error('Trip generation failed:', e);
      setGenError(describeRouteError(e));
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      agents.stop();
      setPhase(null);
      setTweakRunning(null);
    }
  };

  /** Back to the questions: the result is dropped, the answers stay. */
  const backToQuestions = () => {
    setResult(null);
    setEdited(null);
    setGenError(null);
    setStep(STEPS.length - 1);
  };

  /** Saves the day as shown (with the user's edits) and opens it. */
  const saveTrip = async (route: AiRoute, plan: ReturnType<typeof routeToPlan>, { stops: dayStops, edited: wasEdited, distanceKm }: PlanEdits) => {
    setSavingTrip(true);
    try {
      // Stops carry location_id, so the saved route links to real DB locations.
      const saved = await api.trips.create({
        name: route.name,
        description: route.description,
        why: route.why ?? null,
        conditions: wasEdited ? editedConditions(route.conditions, plan, dayStops) : route.conditions ?? null,
        region: route.region,
        region_id: route.region_id,
        group_type: GROUP_TYPES.find(g => g.id === route.group_type)?.name ?? route.group_type,
        style: route.style,
        total_duration_hours: route.total_duration_hours,
        total_distance_km: wasEdited ? distanceKm : route.total_distance_km,
        stops: dayStops.map((s, i) => ({
          location_id: s.id,
          poi_name: s.name,
          arrival_time: s.arrival,
          duration_minutes: s.visitMinutes,
          smart_insight: s.tip ?? '',
          reason: s.reason || null,
          order_index: i,
        })),
      });
      setResult(null);
      setEdited(null);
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

  const canNext = [
    !!region,
    !!groupType,
    styles.length > 0,
    true,
  ][step];

  return (
    <div style={{ minHeight: '100vh', background: '#f8fafc', display: 'flex', flexDirection: 'column', width: '100%' }}>

      {/* ── Header (Full Width) ── */}
      <div style={{
        background: 'linear-gradient(160deg, #0d9e6e 0%, #0bba7e 100%)',
        width: '100%',
      }}>
        {/* Header Content (Centered) */}
        <div style={{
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
      <div style={{ maxWidth: 600, margin: '0 auto', width: '100%', padding: '0 16px', position: 'relative', zIndex: 10, marginTop: -32, paddingBottom: 60 }}>

        {result ? (() => {
          const plan = routeToPlan(result);
          return (
            <div style={{ display: 'grid', gap: 14, marginBottom: 14 }}>
              <AgentPlanView plan={plan} edited={edited} onEdited={setEdited} running={phase !== null} tweakRunning={tweakRunning}
                onTweak={(tweak, near) => void handleGenerate(tweak, near)}>
                {(edits) => (
                  <div style={{ display: 'flex', gap: 10 }}>
                    <button type="button" onClick={() => void saveTrip(result, plan, edits)} disabled={savingTrip || phase !== null}
                      style={{ flex: 2, padding: '16px', border: 'none', borderRadius: 16, background: '#0d9e6e', color: '#fff', fontSize: 16, fontWeight: 800, cursor: savingTrip ? 'wait' : 'pointer', fontFamily: 'Heebo, sans-serif' }}>
                      <IconText icon={Save} size={18} gap={8}>{savingTrip ? 'שומר…' : 'שמור את המסלול'}</IconText>
                    </button>
                    <button type="button" onClick={backToQuestions} disabled={savingTrip || phase !== null}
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
            {STEPS.map((label, i) => {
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
                  {i < STEPS.length - 1 && (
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
                    <button key={r.id} type="button" aria-pressed={region === r.id} onClick={() => setRegion(r.id)} style={{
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
              </>
            )}

            {/* STEP 1: Group type */}
            {step === 1 && (
              <>
                <h2 style={{ fontSize: 22, fontWeight: 800, color: '#0f172a', marginBottom: 4, textAlign: 'center' }}>עם מי הטיול?</h2>
                <p style={{ fontSize: 14, color: '#64748b', marginBottom: 24, textAlign: 'center' }}>זה יעזור לנו להתאים את המסלול</p>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 16 }}>
                  {GROUP_TYPES.map(g => (
                    <button key={g.id} type="button" aria-pressed={groupType === g.id} onClick={() => setGroupType(g.id)} style={{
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

            {/* STEP 2: Styles */}
            {step === 2 && (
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

            {/* STEP 3: Details */}
            {step === 3 && (
              <div style={{ maxWidth: 400, margin: '0 auto' }}>
                <h2 style={{ fontSize: 22, fontWeight: 800, color: '#0f172a', marginBottom: 4, textAlign: 'center' }}>פרטים אחרונים</h2>
                <p style={{ fontSize: 14, color: '#64748b', marginBottom: 24, textAlign: 'center' }}>כמעט סיימנו!</p>

                <label htmlFor="tp-date" style={{ fontSize: 14, fontWeight: 800, color: '#475569', display: 'block', marginBottom: 8, textAlign: 'right' }}>
                  תאריך הטיול (אופציונלי)
                </label>
                <DateField id="tp-date" value={date} min={todayIso()} onChange={setDate} placeholder="היום"
                  ariaDescribedBy="tp-date-hint" style={{
                  width: '100%', padding: '14px 16px', border: '2px solid #e2e8f0', boxSizing: 'border-box',
                  borderRadius: 14, fontSize: 15, marginBottom: 6, fontFamily: 'Heebo, sans-serif',
                  background: '#f8fafc', color: '#334155'
                }} />
                <div id="tp-date-hint" style={{ fontSize: 12, color: '#64748b', marginBottom: 24, textAlign: 'right' }}>
                  לפי התאריך נבדוק את התחזית ונתאים את המסלול למזג האוויר. בלי תאריך נתכנן להיום, מהשעה שבחרת או מעכשיו אם היא כבר עברה.
                </div>

                <div style={{ fontSize: 14, fontWeight: 800, color: '#475569', display: 'block', marginBottom: 10, textAlign: 'right' }}>
                  שעות הטיול
                </div>
                <div style={{ display: 'flex', gap: 12, marginBottom: 24, alignItems: 'center' }}>
                  {/* RTL row: start on the right, end on the left */}
                  {([['התחלה', 'tp-start', startTime, setStartTime], ['סיום', 'tp-end', endTime, setEndTime]] as const).map(([label, idPrefix, value, set], i) => (
                    <React.Fragment key={idPrefix}>
                      {i === 1 && <div aria-hidden="true" style={{ color: '#64748b', fontWeight: 800, paddingTop: 20 }}>—</div>}
                      <div style={{ flex: 1 }}>
                        <div style={{ fontSize: 12, color: '#64748b', fontWeight: 600, textAlign: 'center', marginBottom: 4 }}>{label}</div>
                        <TimeField label={`שעת ${label}`} idPrefix={idPrefix} value={value} onChange={set} style={{
                          padding: '10px 12px', border: '2px solid #e2e8f0', borderRadius: 12,
                          background: '#f8fafc', color: '#334155',
                        }} />
                      </div>
                    </React.Fragment>
                  ))}
                </div>

                {/* Location status */}
                {(() => {
                  let locationStatusText: string;
                  if (locationLoading) {
                    locationStatusText = 'מאתר מיקום...';
                  } else if (userLocation) {
                    locationStatusText = 'מיקום זוהה — יחושב זמן נסיעה';
                  } else {
                    locationStatusText = 'לא זוהה מיקום';
                  }
                  return (
                    <div style={{
                      display: 'flex', alignItems: 'center', gap: 8, justifyContent: 'flex-end',
                      marginBottom: 24, padding: '10px 14px', borderRadius: 12,
                      background: userLocation ? '#f0fdf8' : '#f8fafc',
                      border: `1.5px solid ${userLocation ? '#6ee7b7' : '#e2e8f0'}`,
                    }}>
                      <span style={{ fontSize: 13, color: userLocation ? '#0d9e6e' : '#94a3b8', fontWeight: 700 }}>
                        {locationStatusText}
                      </span>
                      <IconText icon={userLocation ? MapPin : Search} size={17} color={userLocation ? '#0d9e6e' : '#94a3b8'} />
                    </div>
                  );
                })()}

                <div style={{ fontSize: 14, fontWeight: 800, color: '#475569', display: 'block', marginBottom: 10, textAlign: 'right' }}>
                  מספר עצירות מקסימלי
                </div>
                <div style={{ display: 'flex', gap: 10, marginBottom: 32, justifyContent: 'flex-end', flexDirection: 'row-reverse' }}>
                  {STOP_COUNTS.map(c => (
                    <button key={c} onClick={() => setStops(c)} style={{
                      flex: 1, padding: '12px 8px',
                      border: `2px solid ${stops === c ? '#0d9e6e' : '#e2e8f0'}`,
                      borderRadius: 12, background: stops === c ? '#f0fdf8' : '#fff',
                      color: stops === c ? '#0d9e6e' : '#64748b',
                      fontSize: 14, fontWeight: 800, cursor: 'pointer', fontFamily: 'Heebo, sans-serif',
                      transition: 'all 0.2s ease'
                    }}>
                      עצירות {c}
                    </button>
                  ))}
                </div>

              </div>
            )}
          </div>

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

            {step < 3 ? (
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
                disabled={phase !== null}
                style={{
                  flex: 2, padding: '18px', border: 'none',
                  borderRadius: 16,
                  background: '#6ee7b7',
                  color: '#064e3b', fontSize: 16, fontWeight: 800,
                  cursor: phase !== null ? 'wait' : 'pointer',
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

        {phase && (
          <RouteGeneratingOverlay
            phase={phase}
            keys={agents.visible}
            state={agents.state}
            startedAt={agents.startedAt}
            onCancel={cancelGenerate}
          />
        )}

      </div>
    </div>
  );
}