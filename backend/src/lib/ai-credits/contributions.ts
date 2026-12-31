// Credits for content other people can use, given only once a person has checked it:
//   a published route an admin approved          2
//   a field report another traveller confirmed   1
//   every two approved photos of places that had none   1
// syncCredits() compares what the content is worth now with what was given for it, and moves the
// difference. So calling it twice gives nothing extra, and rejected or deleted content takes its
// credits back.

import { rawDb } from "@/lib/db/raw-client";
import { notifyUser } from "@/lib/notifications/notification-service";
import { settingSql } from "./settings";
import { CONTRIBUTION_REASONS, moveCredits, type CreditReason } from "./wallet";

export const ROUTE_CREDITS = 2;
export const REPORT_CREDITS = 1;
export const PHOTOS_PER_CREDIT = 2;

const EARNED_TEXT: Partial<Record<CreditReason, string>> = {
  route_approved: "המסלול שפרסמת אושר",
  report_verified: "מטייל אחר אימת את הדיווח שלך",
  photos_approved: "התמונות שהעלית אושרו",
};

/** How many credits to move: up to `target` (within what is left this month), or back down to it. */
export function creditDelta(target: number, given: number, leftThisMonth: number): number {
  return target >= given ? Math.min(target - given, Math.max(0, leftThisMonth)) : target - given;
}

/** Brings the credits given for `ref` to `target`. Never throws. */
async function syncCredits(userId: number, reason: CreditReason, ref: string, target: number): Promise<number> {
  try {
    const client = await rawDb.getClient();
    let moved = 0;
    try {
      await client.query("BEGIN");
      // The row lock makes calls for the same user wait for each other, so the cap and the total hold.
      await client.query(`INSERT INTO credit_wallets (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING`, [userId]);
      await client.query(`SELECT 1 FROM credit_wallets WHERE user_id = $1 FOR UPDATE`, [userId]);
      const { rows } = await client.query(
        `SELECT COALESCE(SUM(amount) FILTER (WHERE reason = $2 AND ref = $3), 0)::int AS given,
                ${settingSql("monthly_contribution_credits")}::int - COALESCE(SUM(amount) FILTER (
                  WHERE amount > 0 AND reason = ANY($4)
                    AND created_at >= date_trunc('month', now() AT TIME ZONE 'Asia/Jerusalem') AT TIME ZONE 'Asia/Jerusalem'), 0)::int AS left_this_month,
                (SELECT u.email_verified FROM users u WHERE u.id = $1) AS verified
         FROM credit_entries WHERE user_id = $1`,
        [userId, reason, ref, [...CONTRIBUTION_REASONS]],
      );
      const { given, left_this_month, verified } = rows[0];
      moved = creditDelta(target, given, verified ? left_this_month : 0);
      if (moved !== 0) await moveCredits(userId, moved, reason, { ref }, client);
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
    if (moved > 0) await notifyUser(userId, "credits", { body: `${EARNED_TEXT[reason]}: ${moved === 1 ? "קיבלת קרדיט אחד" : `קיבלת ${moved} קרדיטים`} לתכנון עם AI.` });
    return moved;
  } catch (err) {
    console.error("[credits] sync failed", { userId, reason, ref }, err);
    return 0;
  }
}

/** After a route is approved, rejected, unpublished or deleted. `ownerId` because a deleted route has no row left. */
export async function syncRouteCredits(routeId: number, ownerId: number | null | undefined): Promise<void> {
  if (!ownerId) return;
  try {
    const { rows } = await rawDb.query(`SELECT 1 FROM routes WHERE id = $1 AND is_public AND review_status = 'approved'`, [routeId]);
    await syncCredits(ownerId, "route_approved", `route:${routeId}`, rows.length ? ROUTE_CREDITS : 0);
  } catch (err) { console.error("[credits] route", err); }
}

/**
 * After a report is confirmed, un-confirmed or deleted. A confirmation counts only from a verified
 * account that isn't the reporter's own second one: not the same mailbox, and no shared device.
 */
export async function syncReportCredits(reportId: number, reporterId: number | null | undefined): Promise<void> {
  if (!reporterId) return;
  try {
    const { rows } = await rawDb.query(
      `SELECT 1 FROM report_confirmations c
       JOIN users u  ON u.id = c.user_id
       JOIN users me ON me.id = $2
       WHERE c.report_id = $1 AND c.user_id <> $2 AND u.email_verified
         AND email_identity(u.email) IS DISTINCT FROM email_identity(me.email)
         AND NOT EXISTS (SELECT 1 FROM account_devices a JOIN account_devices b USING (device_hash) WHERE a.user_id = $2 AND b.user_id = c.user_id)
       LIMIT 1`,
      [reportId, reporterId],
    );
    await syncCredits(reporterId, "report_verified", `report:${reportId}`, rows.length ? REPORT_CREDITS : 0);
  } catch (err) { console.error("[credits] report", err); }
}

/** After a photo is reviewed or deleted. */
export async function syncPhotoCredits(userId: number | null | undefined): Promise<void> {
  if (!userId) return;
  try {
    // One photo per place: three photos of the same spring are one place that now has a picture.
    const { rows } = await rawDb.query<{ n: number }>(
      `SELECT COUNT(DISTINCT location_id)::int AS n FROM location_media
       WHERE user_id = $1 AND media_type = 'image' AND is_approved AND reviewed_at IS NOT NULL AND filled_gap`, [userId]);
    await syncCredits(userId, "photos_approved", "photos", Math.floor((rows[0]?.n ?? 0) / PHOTOS_PER_CREDIT));
  } catch (err) { console.error("[credits] photos", err); }
}
