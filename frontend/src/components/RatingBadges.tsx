// Ratings shown apart, never blended: Google's rating (always labelled "Google", as Google's terms
// ask for attribution) and Router users' own rating. average_rating is a ranking score only and is
// not shown. Nothing renders when a place has neither rating (no made-up "4.0").
import { useState, type CSSProperties } from 'react';
import { Clock, ExternalLink, Globe, Phone, Star } from 'lucide-react';
import { hasGoogle, hasUsers, type RatingSource } from '../utils/ratings';

/** Only http(s) links from Google go into an href. */
const safeHttp = (u?: string) => (u && /^https?:\/\//i.test(u) ? u : undefined);

const compact = new Intl.NumberFormat('he-IL', { notation: 'compact', maximumFractionDigits: 1 });

/**
 * Inline badges for cards, popups and lists.
 * - light (default): small text badges on a white background
 * - dark: a single chip for photos (Google first, else users)
 */
export default function RatingBadges({ place, tone = 'light', size = 12, style }: Readonly<{
  place: RatingSource; tone?: 'light' | 'dark'; size?: number; style?: CSSProperties;
}>) {
  const google = hasGoogle(place);
  const users = hasUsers(place);
  if (!google && !users) return null;

  if (tone === 'dark') {
    const value = google ? place.google_rating! : place.user_rating!;
    return (
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, background: 'rgba(0,0,0,0.62)', borderRadius: 6, padding: '2px 6px', fontSize: size - 1, color: '#fff', fontWeight: 600, ...style }}
        aria-label={google ? `דירוג Google ${place.google_rating!.toFixed(1)}` : `דירוג משתמשי Router ${place.user_rating!.toFixed(1)}`}
        title={google ? `דירוג Google · ${place.google_rating_count ?? 0} מדרגים` : `דירוג משתמשי Router · ${place.user_rating_count} מדרגים`}>
        <Star size={size - 1} fill="#fbbf24" color="#fbbf24" aria-hidden="true" />
        {value.toFixed(1)}
        <span style={{ fontWeight: 600 }}>{google ? 'Google' : 'Router'}</span>
      </span>
    );
  }

  const badge: CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: size, fontWeight: 700, whiteSpace: 'nowrap' };
  const label: CSSProperties = { fontWeight: 500, color: '#64748b' };
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', direction: 'rtl', ...style }}>
      {google && (
        <span style={{ ...badge, color: '#b45309' }} title={`דירוג Google · ${place.google_rating_count ?? 0} מדרגים`}>
          <Star size={size} fill="#fbbf24" color="#fbbf24" aria-hidden="true" />
          {place.google_rating!.toFixed(1)}
          <span style={label}>Google{place.google_rating_count ? ` (${compact.format(place.google_rating_count)})` : ''}</span>
        </span>
      )}
      {users && (
        <span style={{ ...badge, color: '#0d9e6e' }} title={`דירוג משתמשי Router · ${place.user_rating_count} מדרגים`}>
          <Star size={size} fill="#34d399" color="#34d399" aria-hidden="true" />
          {place.user_rating!.toFixed(1)}
          <span style={label}>Router ({place.user_rating_count})</span>
        </span>
      )}
    </span>
  );
}

/** Google's rating as a block for the place page, with the attribution link to Google Maps. */
export function GoogleRatingBlock({ place }: Readonly<{ place: RatingSource }>) {
  if (!hasGoogle(place)) return null;
  const r = place.google_rating!;
  return (
    <div style={{ direction: 'rtl' }}>
      <div style={{ fontSize: 11, color: '#64748b', fontWeight: 700, marginBottom: 2 }}>דירוג Google</div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <span style={{ fontWeight: 800, color: '#1a2e2a', fontSize: 18 }}>{r.toFixed(1)}</span>
        <span style={{ display: 'inline-flex', gap: 1 }} aria-label={`${r.toFixed(1)} מתוך 5`}>
          {[1, 2, 3, 4, 5].map(i => (
            <Star key={i} size={14} aria-hidden="true" color="#fbbf24" fill={i <= Math.round(r) ? '#fbbf24' : 'none'} />
          ))}
        </span>
        {place.google_rating_count ? <span style={{ fontSize: 12, color: '#64748b' }}>({place.google_rating_count.toLocaleString('he-IL')})</span> : null}
      </div>
      {safeHttp(place.google_maps_uri) && (
        <a href={safeHttp(place.google_maps_uri)} target="_blank" rel="noopener noreferrer"
          style={{ fontSize: 11, color: '#64748b', display: 'inline-flex', alignItems: 'center', gap: 3, marginTop: 2 }}>
          ב-Google Maps <ExternalLink size={11} aria-hidden="true" />
        </a>
      )}
    </div>
  );
}

/** Opening hours / website / phone from Google, for the place page. */
export function GooglePlaceInfo({ place }: Readonly<{
  place: { google_opening_hours?: string[]; google_website?: string; google_phone?: string };
}>) {
  const [open, setOpen] = useState(false);
  const hours = place.google_opening_hours ?? [];
  if (!hours.length && !safeHttp(place.google_website) && !place.google_phone) return null;

  // Match today by name: the order of Google's weekdayDescriptions depends on the language
  // (in Hebrew it starts on Sunday), so the index is not reliable
  const todayName = new Date().toLocaleDateString('he-IL', { weekday: 'long' }); // "יום שבת"
  const today = hours.find(h => h.startsWith(`${todayName}:`) || h.startsWith(todayName));
  const row: CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, color: '#334155' };
  const websiteUrl = safeHttp(place.google_website);
  let website = websiteUrl;
  try { if (website) website = new URL(website).hostname.replace(/^www\./, ''); } catch { /* keep as is */ }

  return (
    <div style={{ direction: 'rtl', display: 'flex', flexDirection: 'column', gap: 10, background: '#f8fafc', borderRadius: 12, padding: '12px 14px', marginBottom: 16 }}>
      {hours.length > 0 && (
        <div>
          <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open}
            style={{ ...row, background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontFamily: 'inherit', textAlign: 'right' }}>
            <Clock size={16} color="#0d9e6e" aria-hidden="true" />
            <span>{today ?? 'שעות פתיחה'}</span>
            <span style={{ fontSize: 12, color: '#64748b' }}>{open ? 'הסתר' : 'כל השבוע'}</span>
          </button>
          {open && (
            <ul style={{ listStyle: 'none', margin: '6px 24px 0 0', padding: 0, fontSize: 13, color: '#475569', lineHeight: 1.8 }}>
              {hours.map(h => <li key={h} style={{ fontWeight: h === today ? 700 : 400 }}>{h}</li>)}
            </ul>
          )}
        </div>
      )}
      {place.google_phone && (
        <a href={`tel:${place.google_phone.replace(/[^\d+]/g, '')}`} style={{ ...row, textDecoration: 'none' }}>
          <Phone size={16} color="#0d9e6e" aria-hidden="true" /><bdi dir="ltr">{place.google_phone}</bdi>
        </a>
      )}
      {websiteUrl && (
        <a href={websiteUrl} target="_blank" rel="noopener noreferrer" style={{ ...row, textDecoration: 'none' }}>
          <Globe size={16} color="#0d9e6e" aria-hidden="true" /><bdi dir="ltr">{website}</bdi>
        </a>
      )}
      <div style={{ fontSize: 11, color: '#64748b' }}>מידע מ-Google</div>
    </div>
  );
}
