// Share sheet for a community route (published, so the link works for anyone): the message
// credits who published it. Used by the community feed cards and the community route page.

import type { PublicTrip } from '../api';
import { communityShareTrip, routeCoverImages, tripShareText, tripShareUrl, tripSummaryLine } from '../utils/share';
import ShareSheet from './ShareSheet';

/** Like the link preview: the stops' photos, else the published cover. */
function coverImages(trip: PublicTrip): string[] {
  const stops = routeCoverImages(trip.locations);
  return stops.length ? stops : trip.image_url ? [trip.image_url] : [];
}

export default function CommunityTripShareSheet({ trip, open, onClose }: Readonly<{
  trip: PublicTrip; open: boolean; onClose: () => void;
}>) {
  if (!open) return null;
  const st = communityShareTrip(trip);
  return (
    <ShareSheet open onClose={onClose} heading="שיתוף המסלול"
      title={trip.title} subtitle={tripSummaryLine(st) || undefined}
      images={coverImages(trip)}
      text={tripShareText(st)} url={tripShareUrl(trip.id)} />
  );
}
