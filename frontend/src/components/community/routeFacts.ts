// What a community route's card and page say about it, in words. A fact nobody stated is never shown.

import type { PublicTrip, RoutePractical } from '../../api';

export const C = { ink: '#1a2e2a', text: '#334155', muted: '#64748b', faint: '#94a3b8', line: '#e2e8f0', accent: '#0d9e6e', soft: '#f0fdf8', deep: '#065f46', purple: '#7c3aed', bg: '#f4f7f6' } as const;

export const DIFF_COLOR: Record<string, string> = { קל: '#16a34a', בינוני: '#b45309', קשה: '#dc2626', מאתגר: '#7c3aed' };

/** Routes store Hebrew group names; very old rows used English keys. */
const GROUP_LABEL: Record<string, string> = {
  solo: 'יחיד', couple: 'זוג', family: 'משפחה', friends: 'חברים',
  יחיד: 'יחיד', זוג: 'זוג', משפחה: 'משפחה', חברים: 'חברים',
};
export const groupLabel = (g?: string | null): string | undefined => GROUP_LABEL[g ?? ''];

export const SEASONS = ['אביב', 'קיץ', 'סתיו', 'חורף'] as const;
export const seasonsText = (s?: string[] | null): string | null =>
  !s?.length ? null : s.length === SEASONS.length ? 'כל השנה' : s.join(', ');

export const kmText = (km?: number | null): string | null =>
  km != null && Number.isFinite(Number(km)) && Number(km) > 0 ? `${Number(km) < 10 ? Number(Number(km).toFixed(1)) : Math.round(Number(km))} ק״מ` : null;

/** 90 → "שעה וחצי", 45 → "45 דק׳", 150 → "2.5 שעות". */
export function minutesText(min?: number | null): string | null {
  if (!min || min <= 0) return null;
  if (min < 60) return `${Math.round(min)} דק׳`;
  const quarters = Math.round(min / 15) / 4;
  if (quarters === 1) return 'שעה';
  if (quarters === 1.5) return 'שעה וחצי';
  if (quarters === 2) return 'שעתיים';
  return `${quarters} שעות`;
}
export const hoursText = (h?: number | null) => minutesText(h ? Number(h) * 60 : null);

export const costText = (c: RoutePractical['entry_cost']): string | null =>
  c === 'free' ? 'כניסה חופשית' : c === 'paid' ? 'כניסה בתשלום' : null;

export const accessibleText = (a: PublicTrip['accessible']): string | null =>
  a === 'all' ? 'כל העצירות נגישות' : a === 'some' ? 'חלק מהעצירות נגישות' : null;

const DAY_MS = 24 * 60 * 60 * 1000;
export function timeAgo(iso: string, now: number): string {
  const ms = now - new Date(iso).getTime();
  if (!Number.isFinite(ms)) return '';
  const min = Math.floor(ms / 60000);
  if (min < 1) return 'עכשיו';
  if (min < 60) return `לפני ${min} דק׳`;
  const h = Math.floor(min / 60);
  if (h < 24) return h === 1 ? 'לפני שעה' : `לפני ${h} שעות`;
  const d = Math.floor(h / 24);
  if (d === 1) return 'אתמול';
  if (d < 7) return `לפני ${d} ימים`;
  return new Date(iso).toLocaleDateString('he-IL', { day: 'numeric', month: 'short' });
}
export const isNewRoute = (iso: string, now: number) => now - new Date(iso).getTime() < DAY_MS;

export function isOwnerOfTrip(user: unknown, tripUserId: number): boolean {
  const u = user as { id?: unknown; isGuest?: boolean } | null;
  return !!(u?.id && !u.isGuest && Number(u.id) === tripUserId);
}

export const practicalOf = (t: RoutePractical): RoutePractical => ({
  best_seasons: t.best_seasons ?? null, entry_cost: t.entry_cost ?? null, needs_booking: t.needs_booking ?? null, is_circular: t.is_circular ?? null,
});

/** Older AI texts carry markdown bold marks; the pages show plain text. */
export const plainText = (s: string): string => s.replace(/\*\*/g, '');
