// What someone really gave the community: numbers, and a badge for each kind of contribution.
// No points, no levels, no progress.

import type { CSSProperties } from 'react';
import { BadgeCheck, Eye, Heart, Route, type LucideIcon } from 'lucide-react';
import type { ContributionBadge } from '../../api';
import IconText from '../IconText';
import { C } from './routeFacts';

const BADGES: Record<ContributionBadge, [LucideIcon, string, string]> = {
  route_maker: [Route, 'בונה מסלולים', 'פרסם או פרסמה מסלול לקהילה'],
  field_eye: [Eye, 'עין בשטח', 'דיווח או דיווחה מהשטח'],
  trusted_reports: [BadgeCheck, 'דיווחים מאומתים', 'מטיילים אחרים אישרו דיווח שלהם'],
  community_loved: [Heart, 'אהובים בקהילה', '10 לייקים או יותר על המסלולים'],
};

export function ContributionBadges({ badges, style }: Readonly<{ badges?: ContributionBadge[]; style?: CSSProperties }>) {
  if (!badges?.length) return null;
  return (
    <ul aria-label="תגי תרומה" style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexWrap: 'wrap', gap: 8, ...style }}>
      {badges.filter(b => BADGES[b]).map(b => {
        const [icon, text, why] = BADGES[b];
        return <li key={b} title={why} style={{ fontSize: 13, fontWeight: 700, color: C.deep, background: C.soft, border: '1px solid #a7f3d0', borderRadius: 999, padding: '5px 12px' }}><IconText icon={icon} size={14}>{text}</IconText></li>;
      })}
    </ul>
  );
}

export default function ProfileStats({ user }: Readonly<{ user: { published_count?: number; reports_count?: number; likes_received?: number; verified_reports?: number } }>) {
  const stats: [string, number | undefined][] = [
    ['מסלולים שפורסמו', user.published_count], ['דיווחי שטח', user.reports_count], ['לייקים שהתקבלו', user.likes_received], ['דיווחים שאומתו', user.verified_reports],
  ];
  return (
    <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 8 }}>
      {stats.map(([label, n]) => (
        <div key={label} style={{ display: 'flex', flexDirection: 'column-reverse', justifyContent: 'flex-end', textAlign: 'center' }}>
          <dt style={{ fontSize: 13, lineHeight: 1.35, color: C.muted }}>{label}</dt>
          <dd style={{ margin: 0, fontSize: 24, fontWeight: 800, color: C.ink, lineHeight: 1.3 }}>{(n ?? 0).toLocaleString('he-IL')}</dd>
        </div>
      ))}
    </dl>
  );
}
