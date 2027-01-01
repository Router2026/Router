// The trip agents as the UI presents them (components/AgentWorkflow.tsx), and which run where.

import type { AgentStep, PlanJobStep } from '../api';

export interface AgentDef { name: string; role: string; icon: string }

export const AGENTS: Record<AgentStep, AgentDef> = {
  intent:     { icon: '🧠', name: 'סוכן ההבנה',   role: 'מבין מה ביקשת: אזור, תאריך, סגנון וקצב' },
  search:     { icon: '🔎', name: 'סוכן החיפוש',  role: 'מחפש במאגר מקומות שמתאימים לבקשה' },
  conditions: { icon: '🌤️', name: 'סוכן התנאים',  role: 'בודק תחזית, חום, שיטפונות ושעת שקיעה' },
  planner:    { icon: '🗺️', name: 'סוכן התכנון',  role: 'קובע סדר, שעות וזמני נסיעה' },
  review:     { icon: '🧐', name: 'סוכן הביקורת', role: 'בודק שהתוכנית באמת עונה לבקשה' },
  summary:    { icon: '✍️', name: 'סוכן ההסבר',   role: 'כותב למה בנה ככה, וטיפים לכל עצירה' },
  fallback:   { icon: '🛟', name: 'תכנון גיבוי',  role: 'בונה מסלול מהיר מהמקומות המומלצים באזור' },
};

/** The same steps in everyday words, for the conversation page. */
export const STEPS: Record<AgentStep, AgentDef> = {
  intent:     { icon: '🧠', name: 'קורא את הבקשה',     role: 'אזור, שעות ומי בא' },
  search:     { icon: '🔎', name: 'מחפש מקומות',        role: 'מקומות שמתאימים למה שביקשת' },
  conditions: { icon: '🌤️', name: 'בודק מזג אוויר',     role: 'תחזית, חום, שיטפונות ושעת שקיעה' },
  planner:    { icon: '🗺️', name: 'מסדר את היום',       role: 'סדר העצירות, שעות ונסיעות' },
  review:     { icon: '🧐', name: 'עובר על הכול שוב',   role: 'בודק שהיום באמת עונה למה שביקשת' },
  summary:    { icon: '✍️', name: 'כותב את ההסברים',    role: 'למה כל עצירה כאן, וטיפים' },
  fallback:   { icon: '🛟', name: 'מסיים בדרך מהירה',   role: 'בונה את היום מהמקומות המומלצים באזור' },
};

/** The form planner skips intent (the form already says what you want). */
export const FORM_AGENTS: AgentStep[] = ['search', 'conditions', 'planner', 'review', 'summary'];
export const FREE_TEXT_AGENTS: AgentStep[] = ['intent', ...FORM_AGENTS];
/** Smart Build: the user picked the places, so no search or review. */
export const SMART_BUILD_AGENTS: AgentStep[] = ['conditions', 'planner', 'summary'];

export type AgentStatus = 'pending' | 'running' | 'done' | 'skipped';
export interface AgentRowState { status: AgentStatus; detail?: string; startedAt?: number; ms?: number }
export type AgentRunState = Partial<Record<AgentStep, AgentRowState>>;

/** One progress line, applied to what is on screen. */
export function applyStep(state: AgentRunState, e: { step: AgentStep; phase: 'start' | 'done'; detail?: string }, keys: AgentStep[], at: number): AgentRunState {
  const next = { ...state };
  if (e.step === 'fallback' && e.phase === 'start') {
    // The agents gave up: whatever didn't finish is skipped, the backup planner takes over.
    for (const k of keys) if (next[k]?.status !== 'done') next[k] = { status: 'skipped' };
  }
  const startedAt = state[e.step]?.startedAt;
  next[e.step] = e.phase === 'start' ? { status: 'running', startedAt: at } : { status: 'done', detail: e.detail, ms: startedAt ? at - startedAt : undefined };
  return next;
}

/** The same state from all the lines so far: how a plan in the background is shown after coming back. */
export const runState = (keys: AgentStep[], steps: PlanJobStep[]): AgentRunState => steps.reduce<AgentRunState>((s, e) => applyStep(s, e, keys, e.at), {});

/** Usual seconds per step, from real runs; the last three overlap a little. */
const USUAL_S: Record<AgentStep, number> = { intent: 8, search: 15, conditions: 2, planner: 1, review: 18, summary: 8, fallback: 4 };

/** About how many seconds are left, in fives. 0: longer than usual, so there is nothing to promise. */
export function secondsLeft(keys: AgentStep[], state: AgentRunState, now: number): number {
  let left = 0;
  for (const k of keys) {
    const s = state[k];
    if (s?.status === 'done' || s?.status === 'skipped') continue;
    left += s?.startedAt ? Math.max(0, USUAL_S[k] - (now - s.startedAt) / 1000) : USUAL_S[k];
  }
  return Math.ceil(left / 5) * 5;
}
