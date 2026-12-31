/**
 * AgentPlanner — free-text request → a full day plan by the six trip agents (any signed-in user).
 * Streams progress from POST /api/ai/trip-agents, then shows the plan and hands the stops to
 * RouteGenerator (same state shape the Trip Bucket uses) for the map and saving.
 */
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { streamTripAgents, ApiError, type AgentEvent, type AgentPlan, type AgentPlanStop, type PlanTweak, type POI } from '../api';
import { SLOT_LABEL } from '../utils/planLabels';
import AgentWorkflow from '../components/AgentWorkflow';
import AgentPlanView, { type PlanEdits } from '../components/AgentPlanView';
import AiLimitNotice, { isAiLimit } from '../components/AiLimitNotice';
import { useAgentRun } from '../hooks/useAgentRun';
import { useKeptOnlyOnBack, useSessionState } from '../hooks/useSessionState';
import { FREE_TEXT_AGENTS } from '../utils/agents';

const EXAMPLES = [
  'בא לי מסלול מים בצפון',
  'טיול קל עם עגלה ליד ירושלים בשבת, 3 עצירות',
  'מסלול מאתגר במדבר ליד מצפה רמון מחר ב-6 בבוקר',
  'יום בגליל המערבי עם תצפית לשקיעה',
];

const C = { ink: '#0f172a', muted: '#64748b', line: '#e2e8f0', accent: '#0d9e6e', accentSoft: '#f0fdf8', danger: '#b91c1c' };
const card: React.CSSProperties = { background: '#fff', borderRadius: 18, boxShadow: '0 4px 20px rgba(15,23,42,0.06)', padding: '18px 18px', direction: 'rtl' };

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

  useKeptOnlyOnBack('agentPlanner.');
  // Kept for this tab: opening a place from the plan and pressing back brings the plan back.
  const [query, setQuery] = useSessionState('agentPlanner.query', '');
  const [running, setRunning] = useState(false);
  const agents = useAgentRun(FREE_TEXT_AGENTS);
  const [plan, setPlan] = useSessionState<AgentPlan | null>('agentPlanner.plan', null);
  const [debug, setDebug] = useSessionState<Record<string, unknown> | null>('agentPlanner.debug', null);
  const [error, setError] = useState<string | null>(null);
  const [limit, setLimit] = useState<ApiError | null>(null);
  // The user's edits to the plan (swapped / added stops); null = the agents' plan as is.
  const [edited, setEdited] = useSessionState<AgentPlanStop[] | null>('agentPlanner.edited', null);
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

  async function run(tweak?: PlanTweak, near: { lat: number; lng: number } | null = null) {
    const q = query.trim();
    if (q.length < 3 || running) return;
    setTweakRunning(tweak ?? null);
    setEdited(null);
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    setRunning(true); setPlan(null); setDebug(null); setError(null); setLimit(null);
    agents.reset();
    try {
      const last = await streamTripAgents(q, (ev: AgentEvent) => {
        if (ev.type === 'step') agents.onStep(ev);
      }, ac.signal, tweak ? { tweak, near } : undefined);
      if (last.type === 'result') { setPlan(last.data.plan); setDebug(last.data.debug ?? null); }
      else if (last.type === 'error') setError(last.message);
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
      if (isAiLimit(e)) setLimit(e);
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

  const showProgress = running;

  return (
    <div style={{ minHeight: '100vh', background: '#f1f5f4', paddingBottom: 80 }}>
      <div style={{ background: 'linear-gradient(135deg, #0d9e6e, #0b7a57)', padding: '28px 16px 44px', direction: 'rtl' }}>
        <div className={plan ? 'wide-on-desktop' : 'mid-on-desktop'} style={{ maxWidth: 680, margin: '0 auto' }}>
          <button type="button" onClick={() => navigate(-1)} style={{ background: 'rgba(255,255,255,0.18)', border: 'none', color: '#fff', borderRadius: 10, padding: '6px 12px', fontSize: 13, cursor: 'pointer', marginBottom: 14 }}>חזרה</button>
          <h1 style={{ color: '#fff', fontSize: 24, fontWeight: 800, margin: 0 }}>תכנון יום עם סוכנים</h1>
          <p style={{ color: 'rgba(255,255,255,0.85)', fontSize: 14, margin: '6px 0 0' }}>
            כתבו מה בא לכם, והסוכנים יחפשו מקומות, יבדקו את התחזית, יתכננו סדר ושעות ויסבירו את הבחירה.
          </p>
        </div>
      </div>

      <div className={plan ? 'wide-on-desktop desk-split spaced' : 'mid-on-desktop'} style={{ maxWidth: 680, margin: '-24px auto 0', padding: '0 16px', display: 'grid', gap: 14 }}>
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

        {limit && <AiLimitNotice error={limit} />}
        {error && (
          <div role="alert" style={{ ...card, background: '#fef2f2', color: C.danger, fontSize: 14 }}>{error}</div>
        )}

        {plan && (
          <>
            <AgentPlanView plan={plan} edited={edited} onEdited={setEdited} running={running} tweakRunning={tweakRunning}
              onTweak={(tweak, near) => void run(tweak, near)} resultRef={resultRef}>
              {(edits) => (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  <button type="button" onClick={() => openOnMap(edits)}
                    style={{ flex: 1, background: C.accent, color: '#fff', border: 'none', borderRadius: 12, padding: '12px 16px', fontSize: 15, fontWeight: 800, cursor: 'pointer' }}>פתח במפה ושמור</button>
                  <button type="button" onClick={() => openOnMap(edits, true)}
                    style={{ background: '#faf5ff', color: '#7c3aed', border: '2px solid #7c3aed', borderRadius: 12, padding: '12px 16px', fontSize: 14, fontWeight: 800, cursor: 'pointer' }}>פרסם לכולם</button>
                  <button type="button" onClick={() => { setPlan(null); setDebug(null); setEdited(null); setQuery(''); }}
                    style={{ background: '#fff', color: C.ink, border: `1px solid ${C.line}`, borderRadius: 12, padding: '12px 16px', fontSize: 14, cursor: 'pointer' }}>תכנון חדש</button>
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

