// Group plans (migration 0017): create, read the whole state, and every change members make.
// Callers resolve the actor first (http.ts authorizePlan); every query here is also scoped by
// plan_id, so an id from another plan never matches.

import { rawDb } from "@/lib/db/raw-client";
import { userImageSql } from "@/lib/users/user-image";
import { assert, fail, PLAN_COLUMNS, type PlanRow } from "./http";
import { can, LIMITS, type Actor, type ItemChange, type Role, type Stage } from "./permissions";
import { hashGuestToken, inviteToken, invitePlanId, newGuestToken, verifyInvite } from "./tokens";
import { planRouteSummary, type PlanRouteSummary } from "./build-route";

const USER_NAME = `COALESCE(NULLIF(u.display_name, ''), NULLIF(u.username, ''), NULLIF(u.full_name, ''), 'מטייל')`;
const memberName = (m: string, u: string) =>
  `CASE WHEN ${m}.user_id IS NULL THEN ${m}.guest_name ELSE ${USER_NAME.replaceAll("u.", `${u}.`)} END`;

export const KINDS = ["trip", "birthday", "team", "camping", "other"] as const;
export const STAGES = ["collecting", "deciding", "closed"] as const;
const GROUP_TYPES = ["solo", "couple", "family", "friends"] as const;
type Kind = (typeof KINDS)[number];

/** Starting "who brings what" list per kind of plan. */
export const TEMPLATE_ITEMS: Record<Kind, string[]> = {
  trip: ["מים", "כריכים ונשנושים", "קרם הגנה", "כובעים", "ערכת עזרה ראשונה"],
  birthday: ["עוגה", "נרות", "קישוטים", "שתייה", "כלים חד פעמיים"],
  team: ["הסעה", "אוכל", "רמקול", "מצלמה"],
  camping: ["אוהלים", "שקי שינה", "גזייה", "פנסים", "מים (4 ליטר לאדם)", "מנגל ופחמים"],
  other: [],
};

// ── Input cleaning ──────────────────────────────────────────────────────────

/** Trimmed text with control characters removed and inner whitespace collapsed. */
export function cleanText(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const s = v.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  return s ? s.slice(0, max) : null;
}

const oneOf = <T extends string>(list: readonly T[], v: unknown): v is T =>
  typeof v === "string" && (list as readonly string[]).includes(v);

export function parseDay(v: unknown): string | null {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(`${v}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v ? null : v;
}

const positiveInt = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isSafeInteger(n) && n > 0 ? n : null;
};

async function touch(planId: number) {
  await rawDb.query(`UPDATE plans SET updated_at = now() WHERE id = $1`, [planId]);
}

// ── Plans ───────────────────────────────────────────────────────────────────

export interface PlanSummary {
  id: number; title: string; kind: Kind; stage: Stage; chosen_date: string | null;
  my_role: Role; members: number; places: number; updated_at: string;
}

export async function listMyPlans(userId: number): Promise<PlanSummary[]> {
  const { rows } = await rawDb.query<PlanSummary>(
    `SELECT p.id, p.title, p.kind, p.stage, p.chosen_date::text AS chosen_date, me.role AS my_role,
            (SELECT count(*)::int FROM plan_members m WHERE m.plan_id = p.id) AS members,
            (SELECT count(*)::int FROM plan_places pl WHERE pl.plan_id = p.id AND pl.status <> 'dropped') AS places,
            p.updated_at
       FROM plan_members me JOIN plans p ON p.id = me.plan_id
      WHERE me.user_id = $1
      ORDER BY p.updated_at DESC
      LIMIT 100`,
    [userId],
  );
  return rows;
}

interface PlanFields { title?: string; kind?: Kind; description?: string | null; stage?: Stage;
  chosen_date?: string | null; region_id?: number | null; group_type?: string | null }

/** Validates the fields a create or edit may set. Unknown keys are ignored. */
async function parsePlanFields(body: Record<string, unknown>, creating: boolean): Promise<PlanFields> {
  const out: PlanFields = {};
  if (creating || "title" in body) {
    const title = cleanText(body.title, 80);
    assert(title, () => fail.invalid("title is required"));
    out.title = title;
  }
  if ("kind" in body) { assert(oneOf(KINDS, body.kind), () => fail.invalid("unknown kind")); out.kind = body.kind; }
  if ("description" in body) out.description = cleanText(body.description, 500);
  if (!creating && "stage" in body) { assert(oneOf(STAGES, body.stage), () => fail.invalid("unknown stage")); out.stage = body.stage; }
  if ("chosen_date" in body) {
    const day = body.chosen_date === null ? null : parseDay(body.chosen_date);
    assert(body.chosen_date === null || day, () => fail.invalid("chosen_date must be YYYY-MM-DD"));
    out.chosen_date = day;
  }
  if ("group_type" in body) {
    assert(body.group_type === null || oneOf(GROUP_TYPES, body.group_type), () => fail.invalid("unknown group_type"));
    out.group_type = body.group_type as string | null;
  }
  if ("region_id" in body) {
    if (body.region_id === null) out.region_id = null;
    else {
      const id = positiveInt(body.region_id);
      const { rows } = id ? await rawDb.query(`SELECT 1 FROM regions WHERE id = $1`, [id]) : { rows: [] };
      assert(id && rows.length, () => fail.invalid("unknown region"));
      out.region_id = id;
    }
  }
  return out;
}

export async function createPlan(userId: number, body: Record<string, unknown>): Promise<{ id: number }> {
  const f = await parsePlanFields(body, true);
  const kind = f.kind ?? "trip";
  const client = await rawDb.getClient();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query<{ id: number }>(
      `INSERT INTO plans (owner_id, title, kind, description, chosen_date, region_id, group_type)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [userId, f.title, kind, f.description ?? null, f.chosen_date ?? null, f.region_id ?? null, f.group_type ?? null],
    );
    const planId = rows[0].id;
    const { rows: owner } = await client.query<{ id: number }>(
      `INSERT INTO plan_members (plan_id, user_id, role, rsvp) VALUES ($1, $2, 'owner', 'yes') RETURNING id`,
      [planId, userId],
    );
    const items = TEMPLATE_ITEMS[kind];
    if (items.length) {
      await client.query(
        `INSERT INTO plan_items (plan_id, title, created_by) SELECT $1, t, $2 FROM unnest($3::text[]) AS t`,
        [planId, owner[0].id, items],
      );
    }
    await client.query("COMMIT");
    return { id: planId };
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function updatePlan(plan: PlanRow, actor: Actor, body: Record<string, unknown>) {
  assert(can.editPlan(actor), fail.forbidden);
  const f = await parsePlanFields(body, false);
  const keys = Object.keys(f) as (keyof PlanFields)[];
  if (!keys.length) return { updated: false };
  const sets = keys.map((k, i) => `${k} = $${i + 2}`);
  await rawDb.query(`UPDATE plans SET ${sets.join(", ")}, updated_at = now() WHERE id = $1`, [plan.id, ...keys.map(k => f[k])]);
  return { updated: true };
}

export async function deletePlan(plan: PlanRow, actor: Actor) {
  assert(can.deletePlan(actor), fail.forbidden);
  await rawDb.query(`DELETE FROM plans WHERE id = $1`, [plan.id]);
  return { deleted: true };
}

// ── Full state (what the plan page shows) ───────────────────────────────────

export interface PlanMember { id: number; name: string; avatar_url: string | null; role: Role; is_guest: boolean;
  rsvp: "yes" | "maybe" | "no" | null; plus_count: number }
export interface PlanPlace { id: number; location_id: number | null; name: string; main_image: string | null;
  category: string | null; region: string | null; latitude: number | null; longitude: number | null;
  note: string | null; status: "open" | "chosen" | "dropped"; added_by: number | null; likes: number;
  liked_by: number[]; liked: boolean }
export interface PlanDate { id: number; day: string; yes: number[]; maybe: number[]; my_answer: "yes" | "maybe" | null }
export interface PlanItem { id: number; title: string; assignee_id: number | null; done: boolean; created_by: number | null }

export interface PlanState {
  plan: Omit<PlanRow, "invite_version" | "invite_enabled"> & { region: string | null };
  me: { member_id: number; role: Role; is_guest: boolean };
  /** Organizers only: the current invite link token, or null when the link is off. */
  invite_token: string | null;
  members: PlanMember[];
  places: PlanPlace[];
  dates: PlanDate[];
  items: PlanItem[];
  /** People coming: members who said yes, plus who they bring. */
  going: number;
  /** The route built from the plan (build-route.ts), short, so guests see it too. */
  route: PlanRouteSummary | null;
}

export async function getPlanState(plan: PlanRow, actor: Actor): Promise<PlanState> {
  const [members, places, dates, items, region, route] = await Promise.all([
    rawDb.query<PlanMember>(
      `SELECT m.id, ${memberName("m", "u")} AS name, ${userImageSql("avatar")} AS avatar_url, m.role, (m.user_id IS NULL) AS is_guest,
              m.rsvp, m.plus_count
         FROM plan_members m LEFT JOIN users u ON u.id = m.user_id
        WHERE m.plan_id = $1
        ORDER BY (m.role = 'owner') DESC, (m.role = 'co') DESC, m.joined_at`,
      [plan.id],
    ),
    rawDb.query<PlanPlace>(
      `SELECT p.id, p.location_id, COALESCE(l.name, p.custom_name) AS name, l.main_image, l.category,
              reg.name AS region, l.latitude::float AS latitude, l.longitude::float AS longitude,
              p.note, p.status, p.added_by,
              COALESCE(array_agg(k.member_id) FILTER (WHERE k.member_id IS NOT NULL), '{}') AS liked_by
         FROM plan_places p
         LEFT JOIN locations l ON l.id = p.location_id
         LEFT JOIN regions reg ON reg.id = l.region_id
         LEFT JOIN plan_place_likes k ON k.place_id = p.id
        WHERE p.plan_id = $1
        GROUP BY p.id, l.id, reg.name`,
      [plan.id],
    ),
    rawDb.query<{ id: number; day: string; yes: number[]; maybe: number[] }>(
      `SELECT o.id, o.day::text AS day,
              COALESCE(array_agg(v.member_id) FILTER (WHERE v.answer = 'yes'), '{}') AS yes,
              COALESCE(array_agg(v.member_id) FILTER (WHERE v.answer = 'maybe'), '{}') AS maybe
         FROM plan_date_options o LEFT JOIN plan_date_votes v ON v.option_id = o.id
        WHERE o.plan_id = $1
        GROUP BY o.id ORDER BY o.day`,
      [plan.id],
    ),
    rawDb.query<PlanItem>(
      `SELECT id, title, assignee_id, done, created_by FROM plan_items WHERE plan_id = $1 ORDER BY done, created_at, id`,
      [plan.id],
    ),
    plan.region_id
      ? rawDb.query<{ name: string }>(`SELECT name FROM regions WHERE id = $1`, [plan.region_id])
      : Promise.resolve({ rows: [] as { name: string }[] }),
    planRouteSummary(plan.route_id),
  ]);

  const me = actor.memberId;
  const statusOrder = { chosen: 0, open: 1, dropped: 2 } as const;
  const placeRows = places.rows
    .map(p => ({ ...p, likes: p.liked_by.length, liked: p.liked_by.includes(me) }))
    // Chosen first, dropped last; most liked first within each, then oldest.
    .sort((a, b) => statusOrder[a.status] - statusOrder[b.status] || b.likes - a.likes || a.id - b.id);

  const { invite_version, invite_enabled, ...planFields } = plan;
  const organizer = actor.role === "owner" || actor.role === "co";
  return {
    plan: { ...planFields, region: region.rows[0]?.name ?? null },
    me: { member_id: me, role: actor.role, is_guest: actor.isGuest },
    invite_token: organizer && invite_enabled ? inviteToken(plan.id, invite_version) : null,
    members: members.rows,
    places: placeRows,
    dates: dates.rows.map(d => ({
      ...d, my_answer: d.yes.includes(me) ? "yes" : d.maybe.includes(me) ? "maybe" : null,
    })),
    items: items.rows,
    going: members.rows.reduce((n, m) => n + (m.rsvp === "yes" ? 1 + m.plus_count : 0), 0),
    route,
  };
}

// ── Invite link & joining ───────────────────────────────────────────────────

/** 'new' replaces the link (the old one stops working); 'off' turns it off. */
export async function setInvite(plan: PlanRow, actor: Actor, action: "new" | "off") {
  assert(can.manageInvite(actor), fail.forbidden);
  const { rows } = await rawDb.query<{ invite_version: number }>(
    action === "new"
      ? `UPDATE plans SET invite_version = invite_version + 1, invite_enabled = true WHERE id = $1 RETURNING invite_version`
      : `UPDATE plans SET invite_enabled = false WHERE id = $1 RETURNING invite_version`,
    [plan.id],
  );
  return { invite_token: action === "new" ? inviteToken(plan.id, rows[0].invite_version) : null };
}

/** The plan behind a live invite link, or null for a wrong, replaced or disabled one. */
async function planForInvite(token: string): Promise<PlanRow | null> {
  const planId = invitePlanId(token);
  if (!planId) return null;
  const { rows } = await rawDb.query<PlanRow>(`SELECT ${PLAN_COLUMNS} FROM plans p WHERE p.id = $1`, [planId]);
  const plan = rows[0];
  return plan && plan.invite_enabled && verifyInvite(token, plan.id, plan.invite_version) ? plan : null;
}

export interface InvitePreview { plan_id: number; title: string; kind: Kind; owner_name: string;
  members: number; places: number; chosen_date: string | null }

export async function previewInvite(token: string): Promise<InvitePreview | null> {
  const plan = await planForInvite(token);
  if (!plan) return null;
  const { rows } = await rawDb.query<InvitePreview>(
    `SELECT p.id AS plan_id, p.title, p.kind, p.chosen_date::text AS chosen_date, ${USER_NAME} AS owner_name,
            (SELECT count(*)::int FROM plan_members m WHERE m.plan_id = p.id) AS members,
            (SELECT count(*)::int FROM plan_places pl WHERE pl.plan_id = p.id AND pl.status <> 'dropped') AS places
       FROM plans p LEFT JOIN users u ON u.id = p.owner_id WHERE p.id = $1`,
    [plan.id],
  );
  return rows[0] ?? null;
}

async function memberCount(planId: number): Promise<number> {
  const { rows } = await rawDb.query<{ n: number }>(`SELECT count(*)::int AS n FROM plan_members WHERE plan_id = $1`, [planId]);
  return rows[0].n;
}

/** A signed-in user joins (no-op when already in). */
export async function joinAsUser(token: string, userId: number): Promise<{ plan_id: number }> {
  const plan = await planForInvite(token);
  assert(plan, () => fail.notFound("Invite"));
  const { rows } = await rawDb.query(`SELECT 1 FROM plan_members WHERE plan_id = $1 AND user_id = $2`, [plan.id, userId]);
  if (!rows.length) {
    assert((await memberCount(plan.id)) < LIMITS.members, () => fail.limit("The plan is full"));
    await rawDb.query(
      `INSERT INTO plan_members (plan_id, user_id) VALUES ($1, $2) ON CONFLICT (plan_id, user_id) WHERE user_id IS NOT NULL DO NOTHING`,
      [plan.id, userId],
    );
    await touch(plan.id);
  }
  return { plan_id: plan.id };
}

/** A guest joins with just a name. The token is returned once; only its hash is kept. */
export async function joinAsGuest(token: string, rawName: unknown): Promise<{ plan_id: number; guest_token: string; member_id: number }> {
  const plan = await planForInvite(token);
  assert(plan, () => fail.notFound("Invite"));
  const name = cleanText(rawName, 40);
  assert(name && name.length >= 2, () => fail.invalid("guest_name is required (2–40 characters)"));
  assert((await memberCount(plan.id)) < LIMITS.members, () => fail.limit("The plan is full"));
  const { rows: recent } = await rawDb.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM plan_members WHERE plan_id = $1 AND user_id IS NULL AND joined_at > now() - interval '1 hour'`,
    [plan.id],
  );
  assert(recent[0].n < LIMITS.guestJoinsPerHour, () => fail.limit("Too many guests joined in the last hour. Try again later."));

  const guestToken = newGuestToken();
  const { rows } = await rawDb.query<{ id: number }>(
    `INSERT INTO plan_members (plan_id, guest_name, guest_token_hash) VALUES ($1, $2, $3) RETURNING id`,
    [plan.id, name, hashGuestToken(guestToken)],
  );
  await touch(plan.id);
  return { plan_id: plan.id, guest_token: guestToken, member_id: rows[0].id };
}

// ── Members ─────────────────────────────────────────────────────────────────

async function loadMember(planId: number, memberId: number) {
  const { rows } = await rawDb.query<{ id: number; role: Role; is_guest: boolean }>(
    `SELECT id, role, (user_id IS NULL) AS is_guest FROM plan_members WHERE id = $1 AND plan_id = $2`,
    [memberId, planId],
  );
  assert(rows[0], () => fail.notFound("Member"));
  return { memberId: rows[0].id, role: rows[0].role, isGuest: rows[0].is_guest };
}

/** The caller's own RSVP, how many they bring, and (guests) their name. */
export async function updateMe(plan: PlanRow, actor: Actor, body: Record<string, unknown>) {
  const sets: string[] = [];
  const vals: unknown[] = [];
  if ("rsvp" in body) {
    assert(body.rsvp === null || oneOf(["yes", "maybe", "no"] as const, body.rsvp), () => fail.invalid("rsvp must be yes, maybe, no or null"));
    vals.push(body.rsvp); sets.push(`rsvp = $${vals.length + 2}`);
  }
  if ("plus_count" in body) {
    const n = Number(body.plus_count);
    assert(Number.isInteger(n) && n >= 0 && n <= 20, () => fail.invalid("plus_count must be 0–20"));
    vals.push(n); sets.push(`plus_count = $${vals.length + 2}`);
  }
  if ("guest_name" in body && actor.isGuest) {
    const name = cleanText(body.guest_name, 40);
    assert(name && name.length >= 2, () => fail.invalid("guest_name must be 2–40 characters"));
    vals.push(name); sets.push(`guest_name = $${vals.length + 2}`);
  }
  if (!sets.length) return { updated: false };
  await rawDb.query(`UPDATE plan_members SET ${sets.join(", ")} WHERE id = $1 AND plan_id = $2`, [actor.memberId, plan.id, ...vals]);
  await touch(plan.id);
  return { updated: true };
}

export async function removeMember(plan: PlanRow, actor: Actor, memberId: number) {
  const target = await loadMember(plan.id, memberId);
  assert(can.removeMember(actor, target), fail.forbidden);
  await rawDb.query(`DELETE FROM plan_members WHERE id = $1 AND plan_id = $2`, [memberId, plan.id]);
  await touch(plan.id);
  return { removed: true };
}

export async function setRole(plan: PlanRow, actor: Actor, memberId: number, role: unknown) {
  assert(role === "co" || role === "member", () => fail.invalid("role must be co or member"));
  const target = await loadMember(plan.id, memberId);
  assert(can.setRole(actor, target), fail.forbidden);
  await rawDb.query(`UPDATE plan_members SET role = $3 WHERE id = $1 AND plan_id = $2`, [memberId, plan.id, role]);
  await touch(plan.id);
  return { role };
}

// ── The shared list of places ───────────────────────────────────────────────

export async function addPlace(plan: PlanRow, actor: Actor, body: Record<string, unknown>): Promise<{ id: number }> {
  assert(can.addPlace(actor, plan.stage), fail.forbidden);
  const locationId = body.location_id == null ? null : positiveInt(body.location_id);
  const customName = locationId ? null : cleanText(body.custom_name, 80);
  assert(locationId || customName, () => fail.invalid("location_id or custom_name is required"));
  const note = cleanText(body.note, 200);

  const { rows: counts } = await rawDb.query<{ total: number; mine: number }>(
    `SELECT count(*)::int AS total, count(*) FILTER (WHERE added_by = $2)::int AS mine FROM plan_places WHERE plan_id = $1`,
    [plan.id, actor.memberId],
  );
  assert(counts[0].total < LIMITS.places, () => fail.limit("The list is full"));
  assert(counts[0].mine < LIMITS.placesPerMember, () => fail.limit("You've added the most places you can"));

  if (locationId) {
    const { rows } = await rawDb.query(`SELECT 1 FROM locations WHERE id = $1`, [locationId]);
    assert(rows.length, () => fail.notFound("Place"));
  }
  const { rows } = await rawDb.query<{ id: number }>(
    `INSERT INTO plan_places (plan_id, location_id, custom_name, note, added_by) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (plan_id, location_id) WHERE location_id IS NOT NULL DO NOTHING RETURNING id`,
    [plan.id, locationId, customName, note, actor.memberId],
  );
  assert(rows.length, () => fail.conflict("ALREADY_ADDED", "This place is already on the list"));
  // Adding a place counts as liking it.
  await rawDb.query(`INSERT INTO plan_place_likes (place_id, member_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [rows[0].id, actor.memberId]);
  await touch(plan.id);
  return { id: rows[0].id };
}

async function loadPlace(planId: number, placeId: number) {
  const { rows } = await rawDb.query<{ id: number; added_by: number | null }>(
    `SELECT id, added_by FROM plan_places WHERE id = $1 AND plan_id = $2`, [placeId, planId],
  );
  assert(rows[0], () => fail.notFound("Place"));
  return rows[0];
}

/** like (toggle) for everyone; choose / drop / reopen for organizers. */
export async function actOnPlace(plan: PlanRow, actor: Actor, placeId: number, action: unknown) {
  await loadPlace(plan.id, placeId);
  if (action === "like") {
    assert(can.likePlace(actor, plan.stage), fail.forbidden);
    const { rows } = await rawDb.query(
      `DELETE FROM plan_place_likes WHERE place_id = $1 AND member_id = $2 RETURNING 1`, [placeId, actor.memberId],
    );
    if (!rows.length) {
      await rawDb.query(`INSERT INTO plan_place_likes (place_id, member_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [placeId, actor.memberId]);
    }
    await touch(plan.id);
    return { liked: !rows.length };
  }
  const status = ({ choose: "chosen", drop: "dropped", reopen: "open" } as Record<string, string>)[String(action)];
  assert(status, () => fail.invalid("action must be like, choose, drop or reopen"));
  assert(can.decidePlace(actor, plan.stage), fail.forbidden);
  await rawDb.query(`UPDATE plan_places SET status = $3 WHERE id = $1 AND plan_id = $2`, [placeId, plan.id, status]);
  await touch(plan.id);
  return { status };
}

export async function deletePlace(plan: PlanRow, actor: Actor, placeId: number) {
  const place = await loadPlace(plan.id, placeId);
  assert(can.deletePlace(actor, plan.stage, place.added_by), fail.forbidden);
  await rawDb.query(`DELETE FROM plan_places WHERE id = $1 AND plan_id = $2`, [placeId, plan.id]);
  await touch(plan.id);
  return { deleted: true };
}

// ── When: date options ──────────────────────────────────────────────────────

export async function addDate(plan: PlanRow, actor: Actor, rawDay: unknown): Promise<{ id: number }> {
  assert(can.manageDates(actor, plan.stage), fail.forbidden);
  const day = parseDay(rawDay);
  assert(day, () => fail.invalid("day must be YYYY-MM-DD"));
  const { rows: n } = await rawDb.query<{ n: number }>(`SELECT count(*)::int AS n FROM plan_date_options WHERE plan_id = $1`, [plan.id]);
  assert(n[0].n < LIMITS.dates, () => fail.limit("Too many date options"));
  const { rows } = await rawDb.query<{ id: number }>(
    `INSERT INTO plan_date_options (plan_id, day) VALUES ($1, $2) ON CONFLICT (plan_id, day) DO NOTHING RETURNING id`,
    [plan.id, day],
  );
  assert(rows.length, () => fail.conflict("ALREADY_ADDED", "This day is already an option"));
  await touch(plan.id);
  return { id: rows[0].id };
}

export async function deleteDate(plan: PlanRow, actor: Actor, optionId: number) {
  assert(can.manageDates(actor, plan.stage), fail.forbidden);
  const { rows } = await rawDb.query(`DELETE FROM plan_date_options WHERE id = $1 AND plan_id = $2 RETURNING 1`, [optionId, plan.id]);
  assert(rows.length, () => fail.notFound("Date"));
  await touch(plan.id);
  return { deleted: true };
}

/** answer: 'yes' | 'maybe', or null to clear. */
export async function voteDate(plan: PlanRow, actor: Actor, optionId: number, answer: unknown) {
  assert(can.voteDate(actor, plan.stage), fail.forbidden);
  assert(answer === null || answer === "yes" || answer === "maybe", () => fail.invalid("answer must be yes, maybe or null"));
  const { rows } = await rawDb.query(`SELECT 1 FROM plan_date_options WHERE id = $1 AND plan_id = $2`, [optionId, plan.id]);
  assert(rows.length, () => fail.notFound("Date"));
  if (answer === null) {
    await rawDb.query(`DELETE FROM plan_date_votes WHERE option_id = $1 AND member_id = $2`, [optionId, actor.memberId]);
  } else {
    await rawDb.query(
      `INSERT INTO plan_date_votes (option_id, member_id, answer) VALUES ($1, $2, $3)
       ON CONFLICT (option_id, member_id) DO UPDATE SET answer = EXCLUDED.answer`,
      [optionId, actor.memberId, answer],
    );
  }
  await touch(plan.id);
  return { answer };
}

// ── Who brings what ─────────────────────────────────────────────────────────

export async function addItem(plan: PlanRow, actor: Actor, rawTitle: unknown): Promise<{ id: number }> {
  assert(can.addItem(), fail.forbidden);
  const title = cleanText(rawTitle, 80);
  assert(title, () => fail.invalid("title is required"));
  const { rows: c } = await rawDb.query<{ total: number; mine: number }>(
    `SELECT count(*)::int AS total, count(*) FILTER (WHERE created_by = $2)::int AS mine FROM plan_items WHERE plan_id = $1`,
    [plan.id, actor.memberId],
  );
  assert(c[0].total < LIMITS.items, () => fail.limit("The list is full"));
  assert(c[0].mine < LIMITS.itemsPerMember, () => fail.limit("You've added the most items you can"));
  const { rows } = await rawDb.query<{ id: number }>(
    `INSERT INTO plan_items (plan_id, title, created_by) VALUES ($1, $2, $3) RETURNING id`, [plan.id, title, actor.memberId],
  );
  await touch(plan.id);
  return { id: rows[0].id };
}

async function loadItem(planId: number, itemId: number) {
  const { rows } = await rawDb.query<{ assignee_id: number | null; created_by: number | null }>(
    `SELECT assignee_id, created_by FROM plan_items WHERE id = $1 AND plan_id = $2`, [itemId, planId],
  );
  assert(rows[0], () => fail.notFound("Item"));
  return { assigneeId: rows[0].assignee_id, createdBy: rows[0].created_by };
}

const ITEM_CHANGES: readonly ItemChange[] = ["claim", "unclaim", "done", "undone"];

export async function changeItem(plan: PlanRow, actor: Actor, itemId: number, change: unknown) {
  assert(oneOf(ITEM_CHANGES, change), () => fail.invalid("change must be claim, unclaim, done or undone"));
  const item = await loadItem(plan.id, itemId);
  assert(can.editItem(actor, item, change), fail.forbidden);
  const sql = {
    // Conditional on still being free, so two people claiming at once can't both win.
    claim: `UPDATE plan_items SET assignee_id = $3 WHERE id = $1 AND plan_id = $2 AND assignee_id IS NULL RETURNING 1`,
    unclaim: `UPDATE plan_items SET assignee_id = NULL, done = false WHERE id = $1 AND plan_id = $2 RETURNING 1`,
    done: `UPDATE plan_items SET done = true WHERE id = $1 AND plan_id = $2 RETURNING 1`,
    undone: `UPDATE plan_items SET done = false WHERE id = $1 AND plan_id = $2 RETURNING 1`,
  }[change];
  const { rows } = await rawDb.query(sql, change === "claim" ? [itemId, plan.id, actor.memberId] : [itemId, plan.id]);
  assert(rows.length, () => fail.conflict("ALREADY_CLAIMED", "Someone already took this"));
  await touch(plan.id);
  return { change };
}

export async function deleteItem(plan: PlanRow, actor: Actor, itemId: number) {
  const item = await loadItem(plan.id, itemId);
  assert(can.deleteItem(actor, item), fail.forbidden);
  await rawDb.query(`DELETE FROM plan_items WHERE id = $1 AND plan_id = $2`, [itemId, plan.id]);
  await touch(plan.id);
  return { deleted: true };
}
