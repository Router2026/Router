// GET  /admin/ai/credits?user=<id, email or username> — a user's balance and movements
// POST /admin/ai/credits { user_id, amount, note } — give credits (or take, below zero). The note is
//      required: it is what the user's history shows.

import { NextRequest, NextResponse } from "next/server";
import { getAllowance } from "@/lib/ai-credits/plans";
import { getBalance, listEntries, moveCredits } from "@/lib/ai-credits/wallet";
import { successResponse, errorResponse } from "@/lib/api/response";
import { getUserFromRequest } from "@/lib/auth/tokens";
import { rawDb } from "@/lib/db/raw-client";
import { notifyUser } from "@/lib/notifications/notification-service";

const MAX_AMOUNT = 1000;
const denied = () => NextResponse.json(errorResponse("Unauthorized", "UNAUTHORIZED"), { status: 401 });

export async function GET(req: NextRequest) {
  try {
    const admin = await getUserFromRequest(req);
    if (!admin?.is_admin) return denied();
    const who = (req.nextUrl.searchParams.get("user") ?? "").trim().slice(0, 200);
    if (!who) return NextResponse.json(errorResponse("user is required", "VALIDATION_ERROR"), { status: 400 });
    const { rows } = await rawDb.query<{ id: number; name: string; email: string }>(
      `SELECT id, COALESCE(full_name, username) AS name, email FROM users
       WHERE id::text = $1 OR lower(email) = lower($1) OR lower(username) = lower($1) ORDER BY id LIMIT 1`, [who]);
    if (!rows.length) return NextResponse.json(errorResponse("User not found", "NOT_FOUND"), { status: 404 });
    const [allowance, entries] = await Promise.all([getAllowance(rows[0].id), listEntries(rows[0].id)]);
    return NextResponse.json(successResponse({ user: rows[0], ...allowance, entries }));
  } catch (err) {
    console.error("[GET /api/admin/ai/credits]", err);
    return NextResponse.json(errorResponse("Failed", "DB_ERROR"), { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const admin = await getUserFromRequest(req);
    if (!admin?.is_admin) return denied();
    const body = await req.json().catch(() => null);
    const { user_id, amount } = body ?? {};
    const note = typeof body?.note === "string" ? body.note.trim() : "";
    if (!Number.isInteger(user_id) || !Number.isInteger(amount) || amount === 0 || Math.abs(amount) > MAX_AMOUNT || note.length < 2) {
      return NextResponse.json(errorResponse("צריך משתמש, כמות (עד 1000, לא 0) וסיבה", "VALIDATION_ERROR"), { status: 400 });
    }
    const { rows } = await rawDb.query(`SELECT 1 FROM users WHERE id = $1`, [user_id]);
    if (!rows.length) return NextResponse.json(errorResponse("User not found", "NOT_FOUND"), { status: 404 });
    if (amount < 0 && (await getBalance(user_id)) + amount < 0) {
      return NextResponse.json(errorResponse("אין למשתמש מספיק קרדיטים", "NOT_ENOUGH"), { status: 409 });
    }
    const balance = await moveCredits(user_id, amount, "admin", { note, adminId: admin.id });
    await notifyUser(user_id, "credits", { body: `${amount > 0 ? "קיבלת" : "נמשכו"} ${Math.abs(amount)} קרדיטים: ${note}` });
    return NextResponse.json(successResponse({ balance }));
  } catch (err) {
    console.error("[POST /api/admin/ai/credits]", err);
    return NextResponse.json(errorResponse("Failed", "DB_ERROR"), { status: 500 });
  }
}

export { OPTIONS } from "@/lib/api/cors";
