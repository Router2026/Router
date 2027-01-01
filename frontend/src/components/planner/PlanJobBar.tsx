// A line at the top of every page while an AI plan runs in the background, and when it has just ended.

import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { CircleCheck, Sparkles, TriangleAlert, X } from 'lucide-react';
import { usePlanJobs, useRefreshPlanJobs } from '../../hooks/usePlanJobs';
import { jobLook, planPath, wasOpened } from '../../utils/planJobs';

const TEXT = { running: 'מתכננים לך יום ברקע', ready: 'המסלול שלך מוכן', question: 'התכנון מחכה להחלטה שלך', failed: 'התכנון לא הצליח, ולא חויבת', canceled: '' };

export default function PlanJobBar({ enabled }: Readonly<{ enabled: boolean }>) {
  const { pathname, search } = useLocation();
  const { data: jobs } = usePlanJobs(enabled);
  const refresh = useRefreshPlanJobs();
  // The plan this tab saw running: only its end is news here, older ones are in the history.
  const [followed, setFollowed] = useState<string | null>(null);
  const [closed, setClosed] = useState<string | null>(null);
  const running = jobs?.find((j) => j.status === 'running');
  if (running && running.id !== followed) setFollowed(running.id);
  const job = running ?? jobs?.find((j) => j.id === followed);
  const ended = job && job.status !== 'running' ? job.id : null;
  useEffect(() => { if (ended) void refresh(); }, [ended, refresh]);

  if (!enabled || !job || job.status === 'canceled' || closed === job.id || wasOpened(job.id)) return null;
  // The page of this plan shows it all.
  if (search.includes(job.id) || (running && planPath(job).toLowerCase().startsWith(`${pathname.toLowerCase()}?`))) return null;
  const look = jobLook(job);
  const Icon = look === 'ready' ? CircleCheck : look === 'running' ? Sparkles : TriangleAlert;
  const color = look === 'running' || look === 'ready' ? '#065f46' : '#92400e';
  return (
    <div role="status" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, minHeight: 44, padding: '0 12px', direction: 'rtl', fontFamily: 'Heebo, sans-serif', fontSize: 14, fontWeight: 700, color, background: color === '#065f46' ? '#d1fae5' : '#fef3c7' }}>
      <Icon size={17} aria-hidden="true" style={{ flexShrink: 0 }} />
      <span>{TEXT[look]}</span>
      <Link to={planPath(job)} style={{ minHeight: 44, display: 'inline-flex', alignItems: 'center', color, fontWeight: 800, textDecoration: 'underline' }}>{look === 'running' ? 'לצפייה' : 'לפתיחה'}</Link>
      {look !== 'running' && <button type="button" aria-label="סגירה" onClick={() => setClosed(job.id)} style={{ width: 44, height: 44, border: 'none', background: 'none', color, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><X size={17} aria-hidden="true" /></button>}
    </div>
  );
}
