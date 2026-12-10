// GET /api/share/route/:id — the short share link /r/:id (the site proxies it here).
// Link-preview crawlers get an HTML card with the route's title, summary and photo; people are
// redirected to the route. Details only for routes anyone may view (canViewRoute).

import { NextRequest, NextResponse } from "next/server";
import { getRouteById, canViewRoute } from "@/lib/routes/route-service";
import { buildSharePage, isPreviewBot, renderSharePage, type SharedRoute } from "@/lib/share/route-share-page";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const id = Number.parseInt((await params).id, 10);
  if (!Number.isInteger(id) || id <= 0) {
    return new NextResponse(null, { status: 302, headers: { Location: "/trips", "Cache-Control": "no-store" } });
  }

  let route: SharedRoute | null = null;
  try {
    const found = await getRouteById(id);
    // No viewer: what a stranger opening the link may see.
    if (found && (await canViewRoute(found, null))) route = found as unknown as SharedRoute;
  } catch (err) {
    console.error("[GET /api/share/route/:id]", err);
  }
  const page = buildSharePage(id, route);

  if (!isPreviewBot(req.headers.get("user-agent"))) {
    // Relative, so it resolves against the site's domain the link was opened on.
    return new NextResponse(null, { status: 302, headers: { Location: page.target, "Cache-Control": "no-store" } });
  }
  return new NextResponse(renderSharePage(page), {
    status: 200,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=300" },
  });
}
