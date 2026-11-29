import { describe, it, expect } from "vitest";
import { can, type Actor } from "./permissions";

const owner: Actor = { memberId: 1, role: "owner", userId: 10, isGuest: false };
const co: Actor = { memberId: 2, role: "co", userId: 20, isGuest: false };
const member: Actor = { memberId: 3, role: "member", userId: 30, isGuest: false };
const guest: Actor = { memberId: 4, role: "member", userId: null, isGuest: true };
const ref = (a: Actor) => ({ memberId: a.memberId, role: a.role, isGuest: a.isGuest });

describe("plan settings", () => {
  it("organizers edit and manage the link; only the owner deletes", () => {
    expect([owner, co, member, guest].map(can.editPlan)).toEqual([true, true, false, false]);
    expect([owner, co, member, guest].map(can.manageInvite)).toEqual([true, true, false, false]);
    expect([owner, co, member, guest].map(can.deletePlan)).toEqual([true, false, false, false]);
  });
});

describe("members", () => {
  it("only the owner changes roles, and never for a guest or the owner", () => {
    expect(can.setRole(owner, ref(member))).toBe(true);
    expect(can.setRole(owner, ref(co))).toBe(true);
    expect(can.setRole(owner, ref(guest))).toBe(false);
    expect(can.setRole(owner, ref(owner))).toBe(false);
    expect(can.setRole(co, ref(member))).toBe(false);
  });

  it("anyone but the owner can leave", () => {
    expect(can.removeMember(member, ref(member))).toBe(true);
    expect(can.removeMember(guest, ref(guest))).toBe(true);
    expect(can.removeMember(co, ref(co))).toBe(true);
    expect(can.removeMember(owner, ref(owner))).toBe(false);
  });

  it("the owner removes anyone else; a co removes members only; members remove no one", () => {
    expect(can.removeMember(owner, ref(co))).toBe(true);
    expect(can.removeMember(owner, ref(guest))).toBe(true);
    expect(can.removeMember(co, ref(member))).toBe(true);
    expect(can.removeMember(co, ref(guest))).toBe(true);
    expect(can.removeMember(co, { ...ref(co), memberId: 99 })).toBe(false);
    expect(can.removeMember(co, ref(owner))).toBe(false);
    expect(can.removeMember(member, ref(guest))).toBe(false);
  });
});

describe("shared list of places", () => {
  it("everyone adds while collecting; only organizers while deciding; no one once closed", () => {
    expect(can.addPlace(guest, "collecting")).toBe(true);
    expect(can.addPlace(member, "deciding")).toBe(false);
    expect(can.addPlace(co, "deciding")).toBe(true);
    expect(can.addPlace(owner, "closed")).toBe(false);
  });

  it("likes stay open until closed", () => {
    expect(can.likePlace(guest, "deciding")).toBe(true);
    expect(can.likePlace(guest, "closed")).toBe(false);
  });

  it("organizers decide, until closed", () => {
    expect(can.decidePlace(co, "collecting")).toBe(true);
    expect(can.decidePlace(member, "deciding")).toBe(false);
    expect(can.decidePlace(owner, "closed")).toBe(false);
  });

  it("you take back your own place while collecting; organizers remove any until closed", () => {
    expect(can.deletePlace(member, "collecting", member.memberId)).toBe(true);
    expect(can.deletePlace(member, "deciding", member.memberId)).toBe(false);
    expect(can.deletePlace(member, "collecting", guest.memberId)).toBe(false);
    expect(can.deletePlace(co, "deciding", guest.memberId)).toBe(true);
    expect(can.deletePlace(owner, "closed", null)).toBe(false);
  });
});

describe("dates", () => {
  it("organizers offer days; everyone answers until closed", () => {
    expect(can.manageDates(co, "collecting")).toBe(true);
    expect(can.manageDates(member, "collecting")).toBe(false);
    expect(can.manageDates(owner, "closed")).toBe(false);
    expect(can.voteDate(guest, "deciding")).toBe(true);
    expect(can.voteDate(guest, "closed")).toBe(false);
  });
});

describe("who brings what", () => {
  const free = { assigneeId: null, createdBy: guest.memberId };
  const mine = { assigneeId: member.memberId, createdBy: owner.memberId };

  it("anyone claims a free item, nobody claims a taken one", () => {
    expect(can.editItem(guest, free, "claim")).toBe(true);
    expect(can.editItem(owner, mine, "claim")).toBe(false);
  });

  it("the assignee or an organizer unclaims", () => {
    expect(can.editItem(member, mine, "unclaim")).toBe(true);
    expect(can.editItem(co, mine, "unclaim")).toBe(true);
    expect(can.editItem(guest, mine, "unclaim")).toBe(false);
    expect(can.editItem(member, free, "unclaim")).toBe(false);
  });

  it("the assignee, an organizer, or the creator of a free item marks it done", () => {
    expect(can.editItem(member, mine, "done")).toBe(true);
    expect(can.editItem(owner, mine, "undone")).toBe(true);
    expect(can.editItem(guest, free, "done")).toBe(true);
    expect(can.editItem(guest, mine, "done")).toBe(false);
  });

  it("the creator or an organizer deletes", () => {
    expect(can.deleteItem(guest, free)).toBe(true);
    expect(can.deleteItem(co, free)).toBe(true);
    expect(can.deleteItem(member, free)).toBe(false);
    expect(can.addItem()).toBe(true);
  });
});
