import type { CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { Bell } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useUnreadCount } from '../hooks/useUserProfile';

/** Signed-in people only; a guest has nobody to follow. */
export default function NotificationBell({ color = '#1a2e2a', style }: Readonly<{ color?: string; style?: CSSProperties }>) {
  const { user, isGuest } = useAuth();
  const signedIn = !!user && !isGuest;
  const { data: unread = 0 } = useUnreadCount(signedIn);
  if (!signedIn) return null;
  return (
    <Link to="/notifications" aria-label={unread ? `התראות, ${unread} חדשות` : 'התראות'}
      style={{ position: 'relative', width: 44, height: 44, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color, borderRadius: 12, ...style }}>
      <Bell size={22} aria-hidden="true" />
      {unread > 0 && <span aria-hidden="true" style={{ position: 'absolute', top: 4, insetInlineStart: 4, minWidth: 18, height: 18, padding: '0 5px', boxSizing: 'border-box', borderRadius: 999, background: '#dc2626', color: '#fff', fontSize: 11, fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{unread > 99 ? '99+' : unread}</span>}
    </Link>
  );
}
