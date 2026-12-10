// Share sheet for a saved route. Opening it turns the link on (POST /routes/:id/share), so
// friends who aren't members can open it, and gives the share XP once. Used by the route page
// and My Trips.

import { useEffect, useRef, useState } from 'react';
import { api, ApiError, type ShareTripResult } from '../api';
import { tripShareText, tripShareUrl, tripSummaryLine, type ShareTrip } from '../utils/share';
import ShareSheet from './ShareSheet';

type LinkState = 'pending' | 'ready' | 'failed';

export default function TripShareSheet({
  trip, images, open, onClose, signedIn, onShared,
}: Readonly<{
  trip: ShareTrip; images?: readonly string[];
  open: boolean; onClose: () => void;
  /** Only a signed-in owner or member can turn the link on; anyone else shares a link that already works. */
  signedIn: boolean;
  onShared?: (result: ShareTripResult) => void;
}>) {
  const onSharedRef = useRef(onShared);
  useEffect(() => { onSharedRef.current = onShared; });
  const [attempt, setAttempt] = useState(0);
  /** Outcome of the last request, tagged with what it was for; anything older reads as pending. */
  const [outcome, setOutcome] = useState<{ key: string; state: LinkState } | null>(null);
  const requestKey = `${trip.id}:${attempt}`;
  let link: LinkState = 'ready';
  if (signedIn) link = outcome?.key === requestKey ? outcome.state : 'pending';

  useEffect(() => {
    if (!open || !signedIn) return;
    let live = true;
    api.trips.share(trip.id)
      .then(result => {
        if (!live) return;
        setOutcome({ key: requestKey, state: 'ready' });
        onSharedRef.current?.(result);
      })
      .catch(err => {
        if (!live) return;
        // Not a member: they could only open the route because it is already shared.
        const ok = err instanceof ApiError && (err.status === 401 || err.status === 403);
        setOutcome({ key: requestKey, state: ok ? 'ready' : 'failed' });
      });
    return () => { live = false; };
  }, [open, signedIn, trip.id, requestKey]);

  let notice: React.ReactNode = null;
  if (link === 'pending') notice = <span style={{ color: '#94a3b8' }}>מכינים את הקישור…</span>;
  else if (link === 'failed') notice = (
    <span style={{ color: '#b91c1c' }}>
      לא הצלחנו להפעיל את הקישור, אז מי שלא מחובר למסלול עוד לא יוכל לפתוח אותו.{' '}
      <button type="button" onClick={() => setAttempt(a => a + 1)}
        style={{ border: 'none', background: 'none', padding: 0, color: '#0d9e6e', fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit', fontSize: 'inherit', textDecoration: 'underline' }}>
        נסו שוב
      </button>
    </span>
  );

  return (
    <ShareSheet open={open} onClose={onClose} heading="שיתוף המסלול"
      title={trip.name} subtitle={tripSummaryLine(trip) || undefined} images={images}
      text={tripShareText(trip)} url={tripShareUrl(trip.id)} notice={notice} />
  );
}
