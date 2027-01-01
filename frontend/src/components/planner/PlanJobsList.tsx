// "My trips" → AI plans: every request with its state, the way to its day, and planning it again.

import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CircleCheck, CircleHelp, CircleSlash, LoaderCircle, Pencil, RotateCw, Trash2, TriangleAlert, type LucideIcon } from 'lucide-react';
import { api, ApiError, toast, type PlanJob } from '../../api';
import { useRefreshPlanJobs } from '../../hooks/usePlanJobs';
import { FORM_AGENTS, runState, STEPS } from '../../utils/agents';
import { jobLook, JOB_LABEL, planEditPath, planPath, type PlanJobLook } from '../../utils/planJobs';
import { formatReportAge } from '../../utils/reportAge';

const LOOK: Record<PlanJobLook, { icon: LucideIcon; color: string; background: string }> = {
  running: { icon: LoaderCircle, color: '#1d4ed8', background: '#eff6ff' },
  ready: { icon: CircleCheck, color: '#047857', background: '#ecfdf5' },
  question: { icon: CircleHelp, color: '#92400e', background: '#fffbeb' },
  failed: { icon: TriangleAlert, color: '#b91c1c', background: '#fef2f2' },
  canceled: { icon: CircleSlash, color: '#475569', background: '#f1f5f9' },
};
const btn: React.CSSProperties = {
  display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 44, padding: '0 14px', borderRadius: 10, border: '1.5px solid #e2e8f0',
  background: '#fff', color: '#475569', fontSize: 14, fontWeight: 700, cursor: 'pointer', fontFamily: 'Heebo, sans-serif', textDecoration: 'none', whiteSpace: 'nowrap',
};
const main: React.CSSProperties = { ...btn, background: '#047857', borderColor: '#047857', color: '#fff' };
const OPEN: Partial<Record<PlanJobLook, string>> = { running: 'לצפייה בהתקדמות', ready: 'פתיחת המסלול', question: 'לתת תשובה' };

function nowDoing(job: PlanJob): string {
  const state = runState(FORM_AGENTS, job.steps);
  const step = [...FORM_AGENTS, 'fallback' as const].find((k) => state[k]?.status === 'running');
  return step ? STEPS[step].name : 'מתחילים לעבוד';
}

export default function PlanJobsList({ jobs }: Readonly<{ jobs: PlanJob[] }>) {
  const navigate = useNavigate();
  const refresh = useRefreshPlanJobs();
  const [busy, setBusy] = useState<string | null>(null);

  async function act(id: string, otherwise: string, fn: () => Promise<void>) {
    setBusy(id);
    try { await fn(); } catch (e) {
      toast.error(e instanceof ApiError && e.code && e.code !== 'SERVER_ERROR' ? e.message : otherwise);
    } finally { setBusy(null); void refresh(); }
  }
  const again = (j: PlanJob) => act(j.id, 'לא הצלחנו להתחיל את התכנון. אפשר לנסות שוב.', async () => {
    const id = await api.planJobs.retry(j.id);
    navigate(planPath({ id, kind: j.kind, route_id: null }));
  });

  if (!jobs.length) {
    return <div style={{ background: '#fff', borderRadius: 14, padding: '32px 20px', textAlign: 'center', fontSize: 15, lineHeight: 1.6, color: '#475569' }}>עוד לא ביקשת תכנון מהסוכנים. כל בקשה שתשלחו תופיע כאן, גם אם יצאתם באמצע.
      <div style={{ marginTop: 14 }}><Link to="/AgentPlanner" style={main}>לתכנן יום</Link></div></div>;
  }
  return (
    <ul aria-label="תכנונים" style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 12 }}>
      {jobs.map((j) => {
        const look = jobLook(j);
        const { icon: Icon, color, background } = LOOK[look];
        const over = look === 'failed' || look === 'canceled';
        return (
          <li key={j.id} style={{ background: '#fff', borderRadius: 14, border: '1px solid #eef2f1', boxShadow: '0 4px 16px rgba(0,0,0,0.06)', padding: 16, display: 'grid', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, borderRadius: 999, padding: '4px 10px', fontSize: 13, fontWeight: 800, color, background }}><Icon size={14} aria-hidden="true" />{JOB_LABEL[look]}</span>
              <time dateTime={j.created_at} style={{ fontSize: 13, color: '#64748b' }}>{formatReportAge(j.created_at)}</time>
            </div>
            <div style={{ minWidth: 0 }}>
              <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: '#1a2e2a', overflowWrap: 'anywhere' }}>{j.title}</h2>
              {j.asked !== j.title && <p style={{ margin: '4px 0 0', fontSize: 14, lineHeight: 1.55, color: '#64748b', overflowWrap: 'anywhere' }}>{j.asked}</p>}
            </div>
            {look === 'running' && <p role="status" style={{ margin: 0, fontSize: 14, fontWeight: 700, color }}>{nowDoing(j)}…</p>}
            {(look === 'failed' || look === 'question') && j.error && <p style={{ margin: 0, fontSize: 14, lineHeight: 1.55, color }}>{j.error.message}</p>}
            {look === 'failed' && <p style={{ margin: 0, fontSize: 13, color: '#64748b' }}>לא חויבת על התכנון הזה.</p>}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {OPEN[look] && <Link to={planPath(j)} style={main}>{OPEN[look]}</Link>}
              {look === 'running' && <button type="button" disabled={busy === j.id} onClick={() => void act(j.id, 'הביטול לא הצליח. אפשר לנסות שוב.', async () => { await api.planJobs.cancel(j.id); })} style={{ ...btn, color: '#b91c1c' }}>ביטול</button>}
              {(over || look === 'ready') && <button type="button" disabled={busy !== null} onClick={() => void again(j)} style={over ? main : btn}><RotateCw size={15} aria-hidden="true" />{over ? 'ניסיון חוזר' : 'לתכנן שוב'}</button>}
              {look !== 'running' && <Link to={planEditPath(j)} style={btn}><Pencil size={15} aria-hidden="true" />עריכת הבקשה</Link>}
              {look !== 'running' && <button type="button" disabled={busy === j.id} aria-label={`מחיקת התכנון ${j.title}`} title="מחיקה מההיסטוריה" onClick={() => void act(j.id, 'המחיקה לא הצליחה. אפשר לנסות שוב.', () => api.planJobs.remove(j.id))} style={{ ...btn, width: 44, padding: 0, marginInlineStart: 'auto' }}><Trash2 size={16} aria-hidden="true" /></button>}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
