// Share a link: the phone's share sheet where there is one, otherwise copy the link.
//
// Call it straight from the click handler, before any `await`. Safari opens the share sheet
// (and lets the page write to the clipboard) only during the tap itself; after a network
// call it refuses with NotAllowedError, and the button looked like it did nothing.
import { toast } from 'sonner';

export interface ShareInput {
  title: string;
  url: string;
}

/** A trip's share link. Without the key it opens only for the trip's people. */
export function tripShareUrl(tripId: string | number, key?: string | null): string {
  const base = `${globalThis.location.origin}/TripDetail?id=${encodeURIComponent(String(tripId))}`;
  return key ? `${base}&s=${encodeURIComponent(key)}` : base;
}

export type ShareOutcome = 'shared' | 'copied' | 'cancelled' | 'failed';

async function copy(url: string): Promise<ShareOutcome> {
  try {
    await navigator.clipboard.writeText(url);
    toast.success('הקישור הועתק');
    return 'copied';
  } catch {
    toast.error('לא הצלחנו לשתף. אפשר להעתיק את הקישור משורת הכתובת.');
    return 'failed';
  }
}

export function shareLink({ title, url }: ShareInput): Promise<ShareOutcome> {
  if (typeof navigator.share !== 'function') return copy(url);
  // navigator.share is called synchronously here, inside the tap.
  return navigator.share({ title, url }).then(
    () => 'shared' as const,
    (err: unknown) => {
      // The person closed the share sheet: nothing to report.
      if (err instanceof DOMException && err.name === 'AbortError') return 'cancelled' as const;
      return copy(url);
    },
  );
}
