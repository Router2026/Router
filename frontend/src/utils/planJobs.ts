// AI plans that run in the background: where each one opens, and how the history names its state.

import type { PlanJob, PlanJobKind } from '../api';

const PLANNER: Record<PlanJobKind, string> = { text: '/AgentPlanner', form: '/TripPlanner' };

/** The link in notifications and emails; it finds out by itself where the plan is now. */
export const planLink = (id: string) => `/plan?id=${id}`;
/** The saved trip once there is one, otherwise the planner with this plan in it. */
export const planPath = (j: Pick<PlanJob, 'id' | 'kind' | 'route_id'>) => (j.route_id ? `/TripDetail?id=${j.route_id}` : `${PLANNER[j.kind]}?job=${j.id}`);
/** The planner with the same request, to change something and send again. */
export const planEditPath = (j: Pick<PlanJob, 'id' | 'kind'>) => `${PLANNER[j.kind]}?edit=${j.id}`;

export type PlanJobLook = 'running' | 'ready' | 'question' | 'failed' | 'canceled';
export const jobLook = (j: Pick<PlanJob, 'status' | 'error'>): PlanJobLook => (j.status === 'failed' && j.error?.code === 'NEEDS_INPUT' ? 'question' : j.status);
export const JOB_LABEL: Record<PlanJobLook, string> = { running: 'בעבודה', ready: 'מוכן', question: 'צריך החלטה שלך', failed: 'נכשל', canceled: 'בוטל' };

/** Plans the user already opened in this tab: the bar at the top has nothing more to say about them. */
const opened = new Set<string>();
export const markOpened = (id: string) => { opened.add(id); };
export const wasOpened = (id: string) => opened.has(id);
