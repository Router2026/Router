// Shared look and wording for the group plan screens (/plans, /plans/:id, /join/:token).

import type React from 'react';
import { toast } from 'sonner';
import { ApiError, type PlanKind, type PlanMember, type PlanStage } from '../../api';

export const C = {
  ink: '#1a2e2a', muted: '#64748b', faint: '#94a3b8', line: '#e2e8f0', bg: '#f8fafc',
  accent: '#0d9e6e', soft: '#f0fdf8', deep: '#065f46', purple: '#7c3aed', purpleSoft: '#f5f3ff',
  amber: '#b45309', amberSoft: '#fffbeb', red: '#dc2626',
};
const font = 'Heebo, sans-serif';

export const card: React.CSSProperties = {
  background: '#fff', borderRadius: 20, padding: '16px 18px', marginBottom: 14,
  boxShadow: '0 2px 12px rgba(0,0,0,0.06)', textAlign: 'right', direction: 'rtl',
};
export const btn: React.CSSProperties = {
  minHeight: 38, padding: '7px 14px', borderRadius: 12, border: `1.5px solid ${C.line}`, background: '#fff',
  fontSize: 13, fontWeight: 800, cursor: 'pointer', fontFamily: font, color: '#334155',
  display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6,
};
export const primaryBtn: React.CSSProperties = { ...btn, background: C.accent, borderColor: C.accent, color: '#fff' };
export const linkBtn: React.CSSProperties = {
  background: 'none', border: 'none', color: C.muted, fontSize: 12, cursor: 'pointer', padding: 0, fontFamily: font,
};
export const input: React.CSSProperties = {
  width: '100%', boxSizing: 'border-box', minHeight: 42, borderRadius: 12, border: `1.5px solid ${C.line}`,
  padding: '0 12px', fontSize: 14, fontFamily: font, direction: 'rtl', background: '#fff', color: C.ink,
};
export const label: React.CSSProperties = { fontSize: 13, fontWeight: 800, color: '#334155', display: 'block', marginBottom: 6 };
export const chip = (active: boolean, color = C.accent): React.CSSProperties => ({
  ...btn, minHeight: 34, padding: '5px 12px', borderRadius: 999,
  ...(active ? { background: color, borderColor: color, color: '#fff' } : {}),
});

export const KINDS: { kind: PlanKind; emoji: string; label: string; hint: string }[] = [
  { kind: 'trip', emoji: '🥾', label: 'טיול', hint: 'יום בטבע עם חברים או משפחה' },
  { kind: 'camping', emoji: '⛺', label: 'קמפינג', hint: 'לילה בשטח, אוהלים ומנגל' },
  { kind: 'birthday', emoji: '🎂', label: 'יום הולדת', hint: 'מסיבה, עוגה ומי מביא מה' },
  { kind: 'team', emoji: '🤝', label: 'גיבוש', hint: 'יום כיף לצוות או לכיתה' },
  { kind: 'other', emoji: '✨', label: 'משהו אחר', hint: 'כל דבר שמתכננים ביחד' },
];
export const kindMeta = (k: PlanKind) => KINDS.find(x => x.kind === k) ?? KINDS[KINDS.length - 1];

export const STAGES: { stage: PlanStage; label: string; hint: string }[] = [
  { stage: 'collecting', label: 'אוספים רעיונות', hint: 'כולם מוסיפים מקומות ועושים לייק' },
  { stage: 'deciding', label: 'מחליטים', hint: 'המארגנים בוחרים מה נכנס' },
  { stage: 'closed', label: 'סגור', hint: 'התוכנית נקבעה' },
];
export const stageLabel = (s: PlanStage) => STAGES.find(x => x.stage === s)?.label ?? s;

export const GROUP_TYPES = [
  { value: 'friends', label: 'חברים' }, { value: 'family', label: 'משפחה' },
  { value: 'couple', label: 'זוג' }, { value: 'solo', label: 'לבד' },
] as const;

/** "יום ו׳, 11 בדצמ׳" from YYYY-MM-DD, read as a calendar day (no timezone shift). */
export function formatDay(day: string, withYear = false): string {
  const [y, m, d] = day.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return date.toLocaleDateString('he-IL', { weekday: 'short', day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}) });
}

const ERRORS: Record<string, string> = {
  ALREADY_ADDED: 'זה כבר ברשימה',
  ALREADY_CLAIMED: 'מישהו כבר לקח את זה',
  LIMIT_REACHED: 'הגעתם למגבלה. נסו למחוק משהו או לנסות מאוחר יותר',
  FORBIDDEN: 'אין הרשאה לפעולה הזו',
  NOT_FOUND: 'לא נמצא. ייתכן שמישהו מחק את זה',
  VALIDATION_ERROR: 'משהו בפרטים לא תקין',
  AUTH_ERROR: 'צריך להתחבר או להצטרף דרך קישור',
};
export function showError(err: unknown) {
  const code = err instanceof ApiError ? err.code : undefined;
  toast.error((code && ERRORS[code]) || 'הפעולה נכשלה. נסו שוב.');
}

export const roleLabel = (m: Pick<PlanMember, 'role' | 'is_guest'>) =>
  m.role === 'owner' ? 'מארגן/ת' : m.role === 'co' ? 'מארגן/ת שותף/ה' : m.is_guest ? 'אורח/ת' : '';
