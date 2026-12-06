// src/app/api/reviews/[id]/route.ts
// DELETE /reviews/:id — the author (or an admin) removes a review and the rating it gave.

import { NextRequest, NextResponse } from "next/server";
import { getUserFromRequest } from "@/lib/auth/tokens";
import { successResponse, errorResponse } from "@/lib/api/response";
import { deleteReview } from "@/lib/reviews/review-service";

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const auth = await getUserFromRequest(req);
    if (!auth) return NextResponse.json(errorResponse("Unauthorized", "AUTH_ERROR"), { status: 401 });

    const { id } = await params;
    const reviewId = Number.parseInt(id, 10);
    if (Number.isNaN(reviewId)) return NextResponse.json(errorResponse("Invalid id", "VALIDATION_ERROR"), { status: 400 });

    const deleted = await deleteReview(reviewId, auth.id, auth.is_admin);
    if (!deleted) return NextResponse.json(errorResponse("Review not found", "NOT_FOUND"), { status: 404 });
    return NextResponse.json(successResponse({ deleted: true }));
  } catch (err) {
    console.error("[DELETE /api/reviews/:id]", err);
    return NextResponse.json(errorResponse("Failed to delete review", "DB_ERROR"), { status: 500 });
  }
}

export { OPTIONS } from "@/lib/api/cors";
