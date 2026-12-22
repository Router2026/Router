import type { CSSProperties, ReactNode } from 'react';
import { Accessibility, Car, Clock, Droplets, Leaf, Ticket, Timer } from 'lucide-react';
import type { POI } from '../api';

const UNKNOWN = 'לא ידוע';

/**
 * "What to know before you go" for the place page. Every row is always there, and says
 * "לא ידוע" when we have no data: a missing "יש צל" used to read as "no shade".
 * No column exists yet for parking or entrance fee, so they are unknown for every place.
 * has_water / has_shade / accessible default to false in the import, so false is unknown, not "no".
 */
export default function PracticalInfo({ poi }: Readonly<{ poi: POI & { water_seasonal?: boolean } }>) {
  const hours = poi.google_opening_hours ?? [];
  const todayName = new Date().toLocaleDateString('he-IL', { weekday: 'long' });
  const today = hours.find(h => h.startsWith(todayName));

  const rows: { Icon: typeof Car; label: string; value: ReactNode; known: boolean }[] = [
    { Icon: Clock, label: 'שעות פתיחה', value: hours.length ? (today ?? 'יש שעות פתיחה (ראו למעלה)') : UNKNOWN, known: hours.length > 0 },
    { Icon: Ticket, label: 'דמי כניסה', value: UNKNOWN, known: false },
    { Icon: Car, label: 'חניה', value: UNKNOWN, known: false },
    { Icon: Accessibility, label: 'נגישות', value: poi.accessible ? 'נגיש' : UNKNOWN, known: !!poi.accessible },
    { Icon: Droplets, label: 'מים', value: poi.has_water ? 'יש מים' : UNKNOWN, known: !!poi.has_water },
    { Icon: Leaf, label: 'צל', value: poi.has_shade ? 'יש צל' : UNKNOWN, known: !!poi.has_shade },
  ];
  if (poi.duration_minutes) rows.push({ Icon: Timer, label: 'משך ביקור', value: `כ-${poi.duration_minutes} דקות`, known: true });

  const cell: CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', borderRadius: 10, background: '#f8fafc', fontSize: 13, minWidth: 0 };
  return (
    <section aria-labelledby="practical-title" style={{ direction: 'rtl', marginTop: 4 }}>
      <h2 id="practical-title" style={{ fontSize: 15, fontWeight: 800, color: '#1a2e2a', margin: '0 0 8px' }}>מידע מעשי</h2>
      <dl style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 8, margin: 0 }}>
        {rows.map(({ Icon, label, value, known }) => (
          <div key={label} style={cell}>
            <Icon size={16} color={known ? '#0d9e6e' : '#94a3b8'} aria-hidden="true" style={{ flexShrink: 0 }} />
            <div style={{ minWidth: 0 }}>
              <dt style={{ fontSize: 11, color: '#64748b', fontWeight: 700 }}>{label}</dt>
              <dd style={{ margin: 0, fontWeight: 700, color: known ? '#1a2e2a' : '#64748b' }}>{value}</dd>
            </div>
          </div>
        ))}
      </dl>
      <p style={{ fontSize: 12, color: '#64748b', margin: '8px 0 0' }}>
        מידע חסר? כדאי לבדוק מול האתר הרשמי של המקום לפני היציאה.
      </p>
    </section>
  );
}
