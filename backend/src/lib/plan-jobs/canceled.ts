/** The user canceled (or the job was closed as lost): thrown from the progress listener, so the agents stop at the next step. */
export class PlanCanceledError extends Error {
  constructor() { super("the plan was canceled"); this.name = "PlanCanceledError"; }
}
