// What happened since the last visit: new routes and reports by people I follow, new followers,
// confirmations of my reports, and credits.

import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Bell, CircleCheck, Coins, Route, Sparkles, TriangleAlert, UserPlus, type LucideIcon } from 'lucide-react';
import { api, type AppNotification, type NotificationType } from '../api';
import LoadError from '../components/LoadError';
import PageSkeleton from '../components/PageSkeleton';
import RouterBadge from '../components/community/RouterBadge';
import { C } from '../components/community/routeFacts';
import { useNotifications, userKeys } from '../hooks/useUserProfile';
import { planLink } from '../utils/planJobs';
import { profilePath } from '../utils/profileLinks';
import { formatReportAge } from '../utils/reportAge';

const ICON: Record<NotificationType, LucideIcon> = {
  new_route: Route, new_report: TriangleAlert, new_follower: UserPlus, report_confirmed: CircleCheck, credits: Coins, ai_budget: TriangleAlert, route_review: Route, plan_ready: Sparkles, plan_failed: TriangleAlert,
};

/** Text after the actor's name, and where the row leads. */
function describe(n: AppNotification): { text: string; to: string | null } {
  const place = n.report_location_id ? `/POIDetail?id=${n.report_location_id}` : '/Reports';
  switch (n.type) {
    case 'new_route': return { text: `פרסום מסלול חדש${n.route_name ? `: ${n.route_name}` : ''}`, to: n.route_id ? `/trips/${n.route_id}` : null };
    case 'new_report': return { text: `דיווח חדש מהשטח${n.report_place ? `: ${n.report_place}` : ''}`, to: place };
    case 'new_follower': return { text: 'במעקב אחריך מעכשיו', to: n.actor_id ? profilePath(n.actor_username, n.actor_id) : null };
    case 'report_confirmed': return { text: `אישור לדיווח שלך${n.report_place ? ` על ${n.report_place}` : ''}`, to: place };
    case 'credits': return { text: n.body ?? 'היתרה שלך התעדכנה', to: '/Profile' };
    case 'route_review': return { text: n.body ?? `עדכון על המסלול${n.route_name ? ` ${n.route_name}` : ''}`, to: n.route_id ? `/trips/${n.route_id}` : '/MyTrips' };
    case 'plan_ready':
    case 'plan_failed': return { text: n.body ?? 'עדכון על תכנון שביקשת', to: n.plan_job_id ? planLink(n.plan_job_id) : '/MyTrips?tab=plans' };
    case 'ai_budget': return { text: n.body ?? 'תקציב ה־AI היומי עומד להיגמר', to: '/Admin' };
  }
}

export default function Notifications() {
  const qc = useQueryClient();
  const { data, isLoading, isError, isFetching, refetch } = useNotifications();
  const unread = data?.unread ?? 0;
  // Seen means read. The rows keep their mark until the next visit.
  useEffect(() => {
    if (!unread) return;
    api.notifications.markRead().then(() => qc.setQueryData(userKeys.unread(), 0)).catch(() => { /* they stay unread */ });
  }, [unread, qc]);

  return (
    <div style={{ background: C.bg, minHeight: '100vh', direction: 'rtl', padding: '24px 16px 96px', fontFamily: 'Heebo, sans-serif' }}>
      <div style={{ maxWidth: 680, margin: '0 auto' }}>
        <h1 style={{ margin: '0 0 16px', fontSize: 24, fontWeight: 800, color: C.ink }}>התראות</h1>
        {isLoading && <PageSkeleton header={false} />}
        {isError && !data && <LoadError message="ההתראות לא נטענו" busy={isFetching} onRetry={() => { void refetch(); }} />}
        {data?.items.length === 0 && (
          <div style={{ background: '#fff', borderRadius: 16, padding: '40px 24px', textAlign: 'center' }}>
            <Bell size={36} color={C.faint} strokeWidth={1.6} aria-hidden="true" />
            <p style={{ margin: '10px 0 16px', fontSize: 15, lineHeight: 1.6, color: C.text }}>אין התראות עדיין. כשתעקבו אחרי מטיילים, המסלולים והדיווחים החדשים שלהם יופיעו כאן.</p>
            <Link to="/trips" style={{ color: '#047857', fontWeight: 800, fontSize: 15 }}>למסלולי הקהילה</Link>
          </div>
        )}
        {!!data?.items.length && (
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, background: '#fff', borderRadius: 16, overflow: 'hidden' }}>
            {data.items.map((n, i) => {
              const Icon = ICON[n.type] ?? Bell;
              const { text, to } = describe(n);
              const row = (
                <>
                  <span aria-hidden="true" style={{ width: 40, height: 40, borderRadius: '50%', flexShrink: 0, overflow: 'hidden', background: C.soft, color: '#047857', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    {n.actor_avatar ? <img src={n.actor_avatar} alt="" loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <Icon size={19} />}
                  </span>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    {n.actor_name && <span style={{ display: 'block', fontSize: 15, fontWeight: 800, color: C.ink }}>{n.actor_name}<RouterBadge badge={n.actor_badge} size={10} /></span>}
                    <span style={{ display: 'block', fontSize: 14, lineHeight: 1.55, color: C.text }}>{text}</span>
                    <time dateTime={n.created_at} style={{ fontSize: 13, color: C.muted }}>{formatReportAge(n.created_at)}</time>
                  </span>
                  {!n.read && <span role="img" aria-label="חדש" style={{ width: 9, height: 9, borderRadius: '50%', background: '#dc2626', flexShrink: 0, marginTop: 6 }} />}
                </>
              );
              const style: React.CSSProperties = { display: 'flex', gap: 12, padding: '14px 16px', alignItems: 'flex-start', textDecoration: 'none', borderTop: i ? `1px solid ${C.line}` : 'none' };
              return <li key={n.id}>{to ? <Link to={to} style={style}>{row}</Link> : <div style={style}>{row}</div>}</li>;
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
