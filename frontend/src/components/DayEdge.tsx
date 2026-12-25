// Where the day starts or ends: a slim row before the first stop and after the last.

import type { LucideIcon } from 'lucide-react';
import Glyph from './Glyph';

export default function DayEdge({ icon: Icon, time, text, drive, flat }: Readonly<{
  icon: LucideIcon; time: string; text: string; drive?: string;
  /** Inside another card: no card of its own. */
  flat?: boolean;
}>) {
  const box: React.CSSProperties = flat ? { padding: '4px 0 14px' } : { background: '#fff', borderRadius: 18, boxShadow: '0 4px 20px rgba(15,23,42,0.06)', padding: '12px 18px' };
  return (
    <div style={{ ...box, direction: 'rtl', display: 'grid', gap: 4 }}>
      {drive && <div style={{ fontSize: 12, color: '#64748b' }}><Glyph e="🚗" /> {drive}</div>}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <bdi dir="ltr" style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 800, color: '#2563eb', fontSize: 15, minWidth: 48 }}>{time}</bdi>
        <Icon size={16} color="#2563eb" aria-hidden="true" style={{ flexShrink: 0 }} />
        <span style={{ fontSize: 15, fontWeight: 700, color: '#0f172a' }}>{text}</span>
      </div>
    </div>
  );
}
