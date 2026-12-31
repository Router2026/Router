// Shown in the AI planners when a plan can't start: the month's quota is used, the day's AI budget
// is closed, or the account isn't verified. Offers what still works; never something to buy.

import { Link } from 'react-router-dom';
import { ApiError } from '../api';
import { EarnCredits } from './CreditsCard';
import { C } from './community/routeFacts';

const CODES = new Set(['AI_QUOTA', 'AI_PAUSED', 'UNVERIFIED']);
// eslint-disable-next-line react-refresh/only-export-components
export const isAiLimit = (err: unknown): err is ApiError => err instanceof ApiError && CODES.has(err.code ?? '');

export default function AiLimitNotice({ error }: Readonly<{ error: ApiError }>) {
  const link: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', minHeight: 44, padding: '0 16px', borderRadius: 12, border: '1.5px solid #047857', color: '#047857', background: '#fff', fontSize: 14, fontWeight: 700, textDecoration: 'none' };
  return (
    <div role="alert" style={{ background: '#fff', border: `1.5px solid ${C.line}`, borderRadius: 16, padding: 18, direction: 'rtl', textAlign: 'right', fontFamily: 'Heebo, sans-serif' }}>
      <p style={{ margin: '0 0 12px', fontSize: 15, fontWeight: 700, lineHeight: 1.6, color: C.ink }}>{error.message}</p>
      {error.code === 'AI_QUOTA' && <EarnCredits />}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 14 }}>
        <Link to="/RouteGenerator" style={link}>לבנות מסלול ידנית</Link>
        <Link to="/trips" style={link}>לחפש במסלולי הקהילה</Link>
      </div>
    </div>
  );
}
