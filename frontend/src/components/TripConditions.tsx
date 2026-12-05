// Weather and safety for the trip day, as the trip agents found them when the route was planned.
// Shown on the trip page; routes built by hand have no conditions and render nothing.

import { AlertTriangle, CloudSun, ShieldCheck } from 'lucide-react';
import type { RouteConditions } from '../api';

function formatDay(iso: string): string {
  const d = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'long' });
}

export default function TripConditions({ conditions }: Readonly<{ conditions: RouteConditions }>) {
  const { date, forecast_available, note, warnings, safety } = conditions;
  const calm = forecast_available && !note && warnings.length === 0;

  return (
    <section aria-label="מזג אוויר ותנאים" style={{ background: '#fff', borderRadius: 16, padding: '16px 20px', marginBottom: 16, boxShadow: '0 2px 12px rgba(0,0,0,0.06)', textAlign: 'right' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <CloudSun size={20} color="#0284c7" aria-hidden="true" />
        <div style={{ fontSize: 15, fontWeight: 800, color: '#1a2e2a' }}>מזג אוויר ותנאים</div>
        <div style={{ fontSize: 12, color: '#94a3b8', marginInlineStart: 'auto' }}>{formatDay(date)}</div>
      </div>

      {calm && (
        <p style={{ fontSize: 14, color: '#334155', lineHeight: 1.7, margin: 0 }}>
          בדקנו את התחזית לכל המקומות במסלול, ולא נמצאה בעיה.
        </p>
      )}
      {note && <p style={{ fontSize: 14, color: '#334155', lineHeight: 1.7, margin: 0 }}>{note}</p>}

      {warnings.length > 0 && (
        <ul style={{ listStyle: 'none', padding: 0, margin: note || calm ? '10px 0 0' : 0, display: 'grid', gap: 6 }}>
          {warnings.map((w) => (
            <li key={w} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', background: '#fffbeb', borderRadius: 10, padding: '8px 10px', fontSize: 13, color: '#92400e', lineHeight: 1.6 }}>
              <AlertTriangle size={15} aria-hidden="true" style={{ flexShrink: 0, marginTop: 3 }} />
              <span>{w}</span>
            </li>
          ))}
        </ul>
      )}

      {safety && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', marginTop: 10, fontSize: 12, color: '#64748b', lineHeight: 1.6 }}>
          <ShieldCheck size={14} aria-hidden="true" style={{ flexShrink: 0, marginTop: 3 }} />
          <span>{safety}</span>
        </div>
      )}
    </section>
  );
}
