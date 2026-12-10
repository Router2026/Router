// GET /api/share/route/:id/image (/r/:id/image on the site) — the route's link-preview thumbnail: the My Trips card's
// photo collage as a JPEG. Only for routes anyone may view; otherwise (or with no usable
// photo) a redirect to the site's default image.

import { NextRequest, NextResponse } from "next/server";
import { getRouteById, canViewRoute } from "@/lib/routes/route-service";
import { PUBLIC_SITE_URL, routePhotos, type SharedRoute } from "@/lib/share/route-share-page";
import { renderRouteCollage } from "@/lib/share/route-collage";

export const runtime = "nodejs";

function fallback() {
  return NextResponse.redirect(`${PUBLIC_SITE_URL}/pwa-icon.jpg`, { status: 302, headers: { "Cache-Control": "public, max-age=300" } });
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const id = Number.parseInt((await params).id, 10);
  if (!Number.isInteger(id) || id <= 0) return fallback();
  try {
    const route = await getRouteById(id);
    if (!route || !(await canViewRoute(route, null))) return fallback();
    const jpeg = await renderRouteCollage(routePhotos(route as unknown as SharedRoute));
    if (!jpeg) return fallback();
    return new NextResponse(new Uint8Array(jpeg), {
      status: 200,
      // The URL carries a version of the photo list, so a long cache is safe.
      headers: { "Content-Type": "image/jpeg", "Cache-Control": "public, max-age=86400, s-maxage=86400" },
    });
  } catch (err) {
    console.error("[GET /api/share/route/:id/image]", err);
    return fallback();
  }
}
