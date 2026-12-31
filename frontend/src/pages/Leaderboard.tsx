// Who gave the most to the community, by real contributions: published routes, reports, confirmations and likes.

import { Link } from 'react-router-dom';
import LoadError from '../components/LoadError';
import PageSkeleton from '../components/PageSkeleton';
import RouterBadge from '../components/community/RouterBadge';
import { C } from '../components/community/routeFacts';
import { useLeaderboard } from '../hooks/useUserProfile';
import { profilePath } from '../utils/profileLinks';

export default function Leaderboard() {
  const { data, isLoading, isError, isFetching, refetch } = useLeaderboard();
  return (
    <div style={{ background: C.bg, minHeight: '100vh', direction: 'rtl', padding: '24px 16px 96px', fontFamily: 'Heebo, sans-serif' }}>
      <div style={{ maxWidth: 760, margin: '0 auto' }}>
        <h1 style={{ margin: 0, fontSize: 24, fontWeight: 800, color: C.ink }}>התורמים לקהילה</h1>
        <p style={{ margin: '4px 0 18px', fontSize: 15, color: C.muted }}>לפי מסלולים שפורסמו, דיווחי שטח, דיווחים שאומתו ולייקים</p>
        {isLoading && <PageSkeleton header={false} />}
        {isError && !data && <LoadError message="הרשימה לא נטענה" busy={isFetching} onRetry={() => { void refetch(); }} />}
        {data?.length === 0 && <p style={{ background: '#fff', borderRadius: 16, padding: 24, fontSize: 15, color: C.muted }}>עוד אין תרומות לקהילה.</p>}
        {!!data?.length && (
          <ol style={{ listStyle: 'none', margin: 0, padding: 0, background: '#fff', borderRadius: 16, overflow: 'hidden' }}>
            {data.map((u, i) => (
              <li key={u.id} style={{ borderTop: i ? `1px solid ${C.line}` : 'none' }}>
                <Link to={profilePath(u.username, u.id)} style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '14px 16px', textDecoration: 'none', color: C.ink }}>
                  <span style={{ width: 28, fontSize: 17, fontWeight: 800, color: i < 3 ? '#047857' : C.muted, textAlign: 'center' }}>{i + 1}</span>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ display: 'block', fontSize: 16, fontWeight: 800, overflowWrap: 'anywhere' }}>{u.name}<RouterBadge badge={u.badge_type} size={10} /></span>
                    <span style={{ display: 'flex', flexWrap: 'wrap', gap: '2px 14px', fontSize: 13, color: C.muted }}>
                      <span>מסלולים: {u.published_count}</span><span>דיווחים: {u.reports_count}</span><span>אומתו: {u.verified_reports}</span><span>לייקים: {u.likes_received}</span>
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
