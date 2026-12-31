// The name shown for someone on public routes: what they call themselves, not their username.

type Author = { author_name?: string | null; username?: string | null };
type Creator = { creator_name?: string | null; creator_username?: string | null };

export const nameOf = (a: Author) => a.author_name?.trim() || a.username || 'מטייל';
export const creatorName = (t: Creator) => t.creator_name?.trim() || t.creator_username || 'מטייל';
