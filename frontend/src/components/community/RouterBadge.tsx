import { BadgeCheck } from 'lucide-react';

/** The official-account badge, right after the name. Nothing for everyone else. */
export default function RouterBadge({ badge, size = 11 }: Readonly<{ badge?: string | null; size?: number }>) {
  if (badge !== 'router') return null;
  return (
    <span title="חשבון רשמי של Router" dir="ltr"
      style={{ display: 'inline-flex', alignItems: 'center', gap: 3, verticalAlign: 'middle', marginRight: 6, padding: '2px 7px', borderRadius: 999, background: '#0d9e6e', color: '#fff', fontSize: size, fontWeight: 800, lineHeight: 1.3, whiteSpace: 'nowrap', flexShrink: 0 }}>
      <BadgeCheck size={size + 2} aria-hidden="true" strokeWidth={2.4} />Router
      <span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clipPath: 'inset(50%)' }}> חשבון רשמי</span>
    </span>
  );
}
