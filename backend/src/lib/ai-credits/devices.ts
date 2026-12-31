// A random id the browser keeps (header X-Device-Id), stored hashed. It shows which accounts share a
// device: such a pair can't confirm each other's reports for credits, and admins see them in the AI page.
// Sharing a device never blocks anyone: families do.

import { createHash } from "node:crypto";
import { rawDb } from "@/lib/db/raw-client";

export async function rememberDevice(req: Request, userId: number): Promise<void> {
  const id = req.headers.get("x-device-id");
  if (!id || !/^[\w-]{16,64}$/.test(id)) return;
  try {
    await rawDb.query(
      `INSERT INTO account_devices (user_id, device_hash) VALUES ($1, $2)
       ON CONFLICT (user_id, device_hash) DO UPDATE SET last_seen = now()`,
      [userId, createHash("sha256").update(id).digest("hex")],
    );
  } catch (err) {
    console.warn("[devices]", err);
  }
}
