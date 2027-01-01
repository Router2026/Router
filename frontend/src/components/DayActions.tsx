// What you need to leave the house: the whole route in the navigation app, a WhatsApp summary,
// the calendar, and a short packing list. For a plan before it is saved, and for a saved trip.

import { useState } from 'react';
import { Backpack, MessageCircle, Navigation } from 'lucide-react';
import type { Trip } from '../api';
import { shareText, whatsappUrl, wholeRouteUrl } from '../utils/dayShare';
import TripExportButtons from './TripExportButtons';

const btn: React.CSSProperties = { flex: '1 1 140px', minHeight: 48, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 7, borderRadius: 14, border: '2px solid #e2e8f0', background: '#fff', color: '#334155', fontSize: 14, fontWeight: 800, cursor: 'pointer', fontFamily: 'Heebo, sans-serif', textDecoration: 'none', boxSizing: 'border-box', padding: '8px 12px' };

export default function DayActions({ trip, packing, link, showNavigation = true }: Readonly<{
  trip: Trip; packing: string[];
  /** The trip's page, only when whoever gets it can open it. */
  link?: string | null;
  /** false where the page has its own button for it. */
  showNavigation?: boolean;
}>) {
  const [open, setOpen] = useState(false);
  const maps = showNavigation ? wholeRouteUrl(trip) : null;
  return (
    <div style={{ direction: 'rtl' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
        {maps && <a href={maps} target="_blank" rel="noopener noreferrer" style={btn}><Navigation size={17} aria-hidden="true" /> ניווט בכל המסלול</a>}
        <a href={whatsappUrl(shareText(trip, link))} target="_blank" rel="noopener noreferrer" style={{ ...btn, color: '#047857', borderColor: '#a7f3d0' }}><MessageCircle size={17} aria-hidden="true" /> שליחה בוואטסאפ</a>
        <button type="button" aria-expanded={open} onClick={() => setOpen(v => !v)} style={btn}><Backpack size={17} aria-hidden="true" /> מה לקחת</button>
      </div>
      {open && (
        <fieldset style={{ border: 'none', margin: '8px 0 0', padding: '10px 14px', background: '#f8fafc', borderRadius: 14 }}>
          <legend style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>מה לקחת</legend>
          {packing.map(item => (
            <label key={item} style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 40, fontSize: 14, color: '#334155', cursor: 'pointer' }}>
              <input type="checkbox" style={{ width: 18, height: 18, accentColor: '#0d9e6e' }} /> {item}
            </label>
          ))}
        </fieldset>
      )}
      <TripExportButtons trip={trip} day={trip.conditions?.date && trip.conditions.date >= new Date().toLocaleDateString('sv-SE') ? trip.conditions.date : undefined} />
    </div>
  );
}
