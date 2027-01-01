// What changed at the trip's stops since it was planned: danger and closure reports, closed places, and
// weather that got worse. Renders nothing when all is well or the check didn't answer.

import { useEffect, useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import { api, type TripDayCheck } from '../api';

export default function TripDayAlerts({ tripId, date, shareKey, closed = [], style }: Readonly<{
  tripId: string; date: string; shareKey?: string | null;
  /** Keys of stops already behind us (utils/liveTrip.ts). */
  closed?: string[];
  style: React.CSSProperties;
}>) {
  const [check, setCheck] = useState<TripDayCheck | null>(null);
  useEffect(() => {
    let live = true;
    const load = () => api.trips.dayCheck(tripId, date, shareKey).then(c => { if (live) setCheck(c); }).catch(() => { /* offline or busy: the trip still works */ });
    void load();
    // The day is long and things change: again every half hour.
    const timer = setInterval(() => void load(), 30 * 60_000);
    return () => { live = false; clearInterval(timer); };
  }, [tripId, date, shareKey]);

  const alerts = (check?.alerts ?? []).filter(a => a.locationId === null || !closed.includes(String(a.locationId)));
  if (!alerts.length) return null;
  return (
    <section role="alert" style={{ ...style, background: '#fef2f2', color: '#991b1b', fontSize: 14, lineHeight: 1.6 }}>
      <h2 style={{ display: 'flex', alignItems: 'center', gap: 7, margin: '0 0 6px', fontSize: 15, fontWeight: 800 }}><TriangleAlert size={17} aria-hidden="true" /> השתנה מאז שתכננתם</h2>
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 6 }}>{alerts.map(a => <li key={a.kind + a.message}>{a.message}</li>)}</ul>
    </section>
  );
}
