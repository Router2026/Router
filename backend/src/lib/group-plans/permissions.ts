// Who may do what in a group plan. Pure functions, so every rule is unit-tested.
//
// Roles: the owner (created the plan), co-organizers ('co', promoted by the owner) and members.
// Guests (joined with just a name) are always members. "Organizer" = owner or co.
//
// Stages: 'collecting' — everyone adds places; 'deciding' — organizers mark places in or out
// and only they still add; 'closed' — places and dates are frozen, RSVP and the
// who-brings-what list stay open.

export type Role = "owner" | "co" | "member";
export type Stage = "collecting" | "deciding" | "closed";

export interface Actor { memberId: number; role: Role; userId: number | null; isGuest: boolean }
export interface MemberRef { memberId: number; role: Role; isGuest: boolean }
export interface ItemRef { assigneeId: number | null; createdBy: number | null }
export type ItemChange = "claim" | "unclaim" | "done" | "undone";

export const isOrganizer = (a: Pick<Actor, "role">) => a.role === "owner" || a.role === "co";

export const can = {
  editPlan: (a: Actor) => isOrganizer(a),
  deletePlan: (a: Actor) => a.role === "owner",
  manageInvite: (a: Actor) => isOrganizer(a),

  /** Only the owner promotes or demotes, never themselves, and never a guest. */
  setRole: (a: Actor, target: MemberRef) => a.role === "owner" && target.role !== "owner" && !target.isGuest,

  /** Anyone but the owner may leave; the owner removes anyone else; a co removes members. */
  removeMember: (a: Actor, target: MemberRef) => {
    if (target.role === "owner") return false;
    if (target.memberId === a.memberId) return true;
    return a.role === "owner" || (a.role === "co" && target.role === "member");
  },

  addPlace: (a: Actor, stage: Stage) => stage === "collecting" || (stage === "deciding" && isOrganizer(a)),
  likePlace: (_a: Actor, stage: Stage) => stage !== "closed",
  decidePlace: (a: Actor, stage: Stage) => isOrganizer(a) && stage !== "closed",
  /** Take back your own place while still collecting; organizers remove any until closed. */
  deletePlace: (a: Actor, stage: Stage, addedBy: number | null) =>
    stage !== "closed" && (isOrganizer(a) || (stage === "collecting" && addedBy === a.memberId)),

  manageDates: (a: Actor, stage: Stage) => isOrganizer(a) && stage !== "closed",
  voteDate: (_a: Actor, stage: Stage) => stage !== "closed",

  addItem: () => true,
  editItem: (a: Actor, item: ItemRef, change: ItemChange) => {
    const mine = item.assigneeId === a.memberId;
    switch (change) {
      case "claim": return item.assigneeId === null;
      case "unclaim": return item.assigneeId !== null && (mine || isOrganizer(a));
      default: // done / undone
        return mine || isOrganizer(a) || (item.assigneeId === null && item.createdBy === a.memberId);
    }
  },
  deleteItem: (a: Actor, item: ItemRef) => isOrganizer(a) || item.createdBy === a.memberId,
};

/** Size caps. Checked before inserting (a burst can overshoot by a row or two; that's fine). */
export const LIMITS = {
  members: 50,
  guestJoinsPerHour: 20,
  places: 60,
  placesPerMember: 15,
  dates: 14,
  items: 80,
  itemsPerMember: 20,
} as const;
