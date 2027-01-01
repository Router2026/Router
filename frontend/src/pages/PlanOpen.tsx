// /plan?id= — the link in notifications and emails. Leads to the saved trip, or to the planner with this plan.

import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { ApiError } from '../api';
import LoadError from '../components/LoadError';
import PageSkeleton from '../components/PageSkeleton';
import { usePlanJob } from '../hooks/usePlanJobs';
import { planPath } from '../utils/planJobs';

export default function PlanOpen() {
  const [params] = useSearchParams();
  const id = params.get('id');
  const { data: job, error, isFetching, refetch } = usePlanJob(id);
  if (job) return <Navigate to={planPath(job)} replace />;
  const gone = !id || (error instanceof ApiError && error.status === 404);
  if (!gone && !error) return <PageSkeleton header={false} />;
  return (
    <div style={{ maxWidth: 560, margin: '0 auto', padding: '48px 16px', direction: 'rtl', textAlign: 'center', fontFamily: 'Heebo, sans-serif' }}>
      {gone ? <p style={{ fontSize: 16, lineHeight: 1.6, color: '#334155' }}>התכנון הזה לא נמצא. אולי הוא נמחק, או ששייך לחשבון אחר.</p>
        : <LoadError message="התכנון לא נטען" busy={isFetching} onRetry={() => { void refetch(); }} />}
      <Link to="/MyTrips?tab=plans" style={{ color: '#047857', fontWeight: 800 }}>לכל התכנונים שלי</Link>
    </div>
  );
}
