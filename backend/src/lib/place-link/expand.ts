// Expanding a short Google Maps link (maps.app.goo.gl/…) to the full URL, on the server.
//
// Only the redirect chain is read (Location headers), never a page body. Every hop must stay on
// a Google maps host over https: anything else stops the walk, so a pasted link cannot make the
// server fetch an internal or third-party address (SSRF).

import { isGoogleMapsHost, isShortLink } from "./parse";

const MAX_HOPS = 5;
const HOP_TIMEOUT_MS = 5000;

export class LinkExpandError extends Error {
  /** invalid: not a Google Maps https link (or a redirect left Google); unreachable: the short link failed. */
  constructor(public code: "invalid" | "unreachable", message: string) {
    super(message);
    this.name = "LinkExpandError";
  }
}

function checkedUrl(raw: string, base?: URL): URL {
  let url: URL;
  try {
    url = new URL(raw, base);
  } catch {
    throw new LinkExpandError("invalid", "not a valid link");
  }
  if (url.protocol !== "https:" || !isGoogleMapsHost(url.hostname) || url.username || url.password || url.port) {
    throw new LinkExpandError("invalid", "not a Google Maps link");
  }
  return url;
}

/**
 * Google may send a request to its cookie-consent page first, with the real target in
 * ?continue=. Read the target from there instead of fetching the consent page.
 */
function unwrapConsent(location: string, base: URL): string {
  try {
    const u = new URL(location, base);
    if (u.protocol === "https:" && u.hostname === "consent.google.com") return u.searchParams.get("continue") ?? location;
  } catch { /* checkedUrl reports it */ }
  return location;
}

/**
 * Follow a short link's redirects until it reaches a full maps URL.
 * A full link is returned as is, without any request.
 */
export async function expandMapsLink(raw: string, fetchImpl: typeof fetch = fetch): Promise<string> {
  let url = checkedUrl(raw);
  for (let hop = 0; hop < MAX_HOPS && isShortLink(url); hop++) {
    const res = await fetchImpl(url, {
      method: "GET",
      redirect: "manual",
      signal: AbortSignal.timeout(HOP_TIMEOUT_MS),
      headers: { "User-Agent": "Mozilla/5.0 (compatible; RouterBot/1.0)" },
    }).catch(() => {
      throw new LinkExpandError("unreachable", "short link did not answer");
    });
    // The body is never read: release it.
    await res.body?.cancel().catch(() => undefined);
    const location = res.headers.get("location");
    if (res.status < 300 || res.status >= 400 || !location) {
      throw new LinkExpandError("unreachable", res.status === 404 ? "short link not found" : "short link did not redirect");
    }
    url = checkedUrl(unwrapConsent(location, url), url);
  }
  if (isShortLink(url)) throw new LinkExpandError("unreachable", "too many redirects");
  return url.toString();
}
