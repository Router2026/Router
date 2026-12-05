// Admin Google refresh for locations (rating / details / photos from Google Places).
//
// GET  → counts for the admin page (how many synced, missing photos, ...).
// POST → one batch: { parts, scope?, staleDays?, afterId?, batchSize?, locationId? }
//        returns { results, summary, nextAfterId }. The admin page calls again with
//        afterId = nextAfterId until it is null, so no single request runs long.

import { NextRequest, NextResponse } from "next/server";
import { successResponse, errorResponse } from "@/lib/api/response";
import { isAdminRequest } from "@/lib/admin/auth";
import { isPlacesConfigured, REFRESH_PARTS, type RefreshPart } from "@/lib/google-places/places-service";
import {
  getRefreshStats,
  MAX_BATCH_SIZE,
  REFRESH_SCOPES,
  refreshRows,
  selectBatch,
  type RefreshScope,
} from "@/lib/google-places/refresh";

const unauthorized = () =>
  NextResponse.json(errorResponse("Unauthorized", "UNAUTHORIZED"), { status: 401 });
const invalid = (msg: string) =>
  NextResponse.json(errorResponse(msg, "VALIDATION_ERROR"), { status: 400 });

function intOr(v: unknown, fallback: number, min: number, max: number): number {
  const n = typeof v === "number" ? v : Number.parseInt(String(v ?? ""), 10);
  return Number.isInteger(n) ? Math.min(Math.max(n, min), max) : fallback;
}

export async function GET(req: NextRequest) {
  if (!(await isAdminRequest(req))) return unauthorized();
  try {
    return NextResponse.json(successResponse({ configured: isPlacesConfigured(), stats: await getRefreshStats() }));
  } catch (err) {
    console.error("[GET /api/admin/locations/enrich]", err);
    return NextResponse.json(errorResponse("Failed to load stats", "DB_ERROR"), { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  if (!(await isAdminRequest(req))) return unauthorized();
  if (!isPlacesConfigured()) {
    return NextResponse.json(errorResponse("GOOGLE_PLACES_API_KEY is not set", "NOT_CONFIGURED"), { status: 503 });
  }

  const body = await req.json().catch(() => ({})) as Record<string, unknown>;

  const parts = Array.isArray(body.parts) ? body.parts : [];
  if (!parts.length || !parts.every(p => REFRESH_PARTS.includes(p as RefreshPart))) {
    return invalid(`parts must be a non-empty subset of ${REFRESH_PARTS.join(", ")}`);
  }
  const scope = (body.scope ?? "all") as RefreshScope;
  if (!REFRESH_SCOPES.includes(scope)) return invalid(`scope must be one of ${REFRESH_SCOPES.join(", ")}`);

  const locationId = body.locationId == null ? undefined : intOr(body.locationId, 0, 1, Number.MAX_SAFE_INTEGER);
  if (locationId === 0) return invalid("locationId must be a positive integer");

  const batchSize = intOr(body.batchSize, MAX_BATCH_SIZE, 1, MAX_BATCH_SIZE);
  try {
    const rows = await selectBatch({
      locationId,
      scope,
      staleDays: intOr(body.staleDays, 30, 1, 3650),
      afterId: intOr(body.afterId, 0, 0, Number.MAX_SAFE_INTEGER),
      batchSize,
    });
    if (locationId && !rows.length) {
      return NextResponse.json(errorResponse("Location not found", "NOT_FOUND"), { status: 404 });
    }

    const results = await refreshRows(rows, parts as RefreshPart[]);
    const summary = {
      total: results.length,
      updated: results.filter(r => r.status === "updated").length,
      not_found: results.filter(r => r.status === "not_found").length,
      errors: results.filter(r => r.status === "error").length,
      photos_added: results.reduce((n, r) => n + (r.photosAdded ?? 0), 0),
      place_ids_changed: results.filter(r => r.placeIdChanged).length,
      place_ids_cleared: results.filter(r => r.placeIdCleared).length,
    };
    const nextAfterId = !locationId && rows.length === batchSize ? rows[rows.length - 1].id : null;

    return NextResponse.json(successResponse({ results, summary, nextAfterId }));
  } catch (err) {
    console.error("[POST /api/admin/locations/enrich]", err);
    return NextResponse.json(errorResponse("Refresh failed", "INTERNAL_ERROR"), { status: 500 });
  }
}

export { OPTIONS } from "@/lib/api/cors";
