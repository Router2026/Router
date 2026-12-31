// "Describe the day you want": the AI picks from the community's own routes and says why. It never
// writes a new route, and it isn't an AI plan, so it takes nothing from the free quota.

import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { Sparkles, X } from 'lucide-react';
import { api, ApiError } from '../../api';
import { useAuth } from '../../context/AuthContext';
import TripCard, { CardSkeleton } from './TripCard';
import { C } from './routeFacts';

export default function AiRouteSearch({ initial, now, onClose }: Readonly<{ initial: string; now: number; onClose: () => void }>) {
  const { user } = useAuth();
  const isAuth = !!user && !(user as { isGuest?: boolean }).isGuest;
  const [text, setText] = useState(initial);
  const search = useMutation({ mutationFn: (q: string) => api.publicTrips.aiSearch(q) });
  const ready = text.trim().length >= 3 && !search.isPending;
  const matches = search.data?.matches;

  return (
    <section aria-label="חיפוש חכם" style={{ background: '#fff', border: `1.5px solid ${C.accent}`, borderRadius: 16, padding: 16, marginBottom: 20 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
        <Sparkles size={18} color={C.accent} aria-hidden="true" />
        <h2 style={{ margin: 0, fontSize: 17, fontWeight: 800, color: C.ink, flex: 1 }}>חיפוש חכם במסלולי הקהילה</h2>
        <button type="button" onClick={onClose} aria-label="סגירת החיפוש החכם" style={{ border: 'none', background: 'none', padding: 8, margin: -8, cursor: 'pointer', color: C.muted, display: 'flex' }}><X size={18} aria-hidden="true" /></button>
      </div>
      <p style={{ margin: '0 0 12px', fontSize: 13, lineHeight: 1.6, color: C.muted }}>כתבו במילים שלכם איזה יום אתם רוצים, ונחפש מסלולים מתאימים מבין אלה שכבר פורסמו.</p>
      {isAuth ? (
        <form onSubmit={e => { e.preventDefault(); if (ready) search.mutate(text.trim()); }} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <input value={text} onChange={e => setText(e.target.value)} maxLength={300} aria-label="איזה יום מחפשים" placeholder="יום רגוע לזוג עם מים וצל, לא יותר מחצי יום"
            style={{ flex: '1 1 240px', minWidth: 0, minHeight: 44, padding: '0 14px', borderRadius: 12, border: `1.5px solid ${C.line}`, fontSize: 16, fontFamily: 'Heebo, sans-serif', color: C.ink, boxSizing: 'border-box' }} />
          <button type="submit" disabled={!ready}
            style={{ minHeight: 44, padding: '0 20px', borderRadius: 12, border: 'none', background: ready ? '#047857' : '#cbd5e1', color: '#fff', fontWeight: 800, fontSize: 14, cursor: ready ? 'pointer' : 'default', fontFamily: 'Heebo, sans-serif' }}>
            {search.isPending ? 'מחפש…' : 'מצאו לי מסלול'}
          </button>
        </form>
      ) : (
        <Link to="/Login" style={{ display: 'inline-flex', alignItems: 'center', minHeight: 44, padding: '0 20px', borderRadius: 12, background: '#047857', color: '#fff', fontWeight: 800, fontSize: 14, textDecoration: 'none' }}>כניסה לחשבון כדי לחפש</Link>
      )}

      <div aria-live="polite">
        {search.isPending && <div className="pt-grid" style={{ marginTop: 16 }}><CardSkeleton /><CardSkeleton /></div>}
        {search.isError && <p role="alert" style={{ margin: '12px 0 0', fontSize: 14, color: '#b91c1c' }}>{search.error instanceof ApiError ? search.error.message : 'החיפוש לא הצליח. אפשר לנסות שוב.'}</p>}
        {matches && !search.isPending && (matches.length ? (
          <>
            <p style={{ margin: '14px 0 10px', fontSize: 13, color: C.muted }}>
              {matches.length === 1 ? 'מסלול אחד מתאים' : `${matches.length} מסלולים מתאימים`}
              {!search.data?.used_ai && '. החיפוש החכם לא זמין כרגע, אלה תוצאות החיפוש הרגיל'}
            </p>
            <div className="pt-grid">{matches.map(m => <TripCard key={m.trip.id} trip={m.trip} now={now} reason={m.reason} />)}</div>
          </>
        ) : <p style={{ margin: '14px 0 0', fontSize: 14, color: C.text }}>לא מצאנו בקהילה מסלול שמתאים לתיאור הזה. אפשר לנסח אחרת, או לבנות מסלול משלכם.</p>)}
      </div>
    </section>
  );
}
