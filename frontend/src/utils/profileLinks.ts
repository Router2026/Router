/** Where a user's public page is: /u/<username>; by id only when the username can't be shown (an old one that is an email). */
export function profilePath(username: string | null | undefined, id: number | string): string {
  return username && !username.includes('@') ? `/u/${encodeURIComponent(username)}` : `/profile/${id}`;
}

/** A personal site as people type it ("mysite.co.il"), as a link that opens; null for anything but http(s). */
export function webUrl(site: string | null | undefined): string | null {
  const s = site?.trim();
  if (!s) return null;
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(s) && !/^[^/]*:\d/.test(s) ? s : `https://${s}`);
    return /^https?:$/.test(url.protocol) && url.hostname.includes('.') ? url.href : null;
  } catch { return null; }
}

/** The handle out of "@name", "name" or a pasted Instagram link; null when it isn't one. */
export function instagramHandle(value: string | null | undefined): string | null {
  const s = value?.trim().replace(/^(https?:\/\/)?(www\.)?instagram\.com\//i, '').replace(/^@/, '').split(/[/?#]/)[0];
  return s && /^[\w.]{1,30}$/.test(s) ? s : null;
}
