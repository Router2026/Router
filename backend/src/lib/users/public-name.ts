/**
 * SQL for the name other people see (users aliased `u`): the display name, else the name from the
 * profile, else the username. Some old accounts have their email as the name; it is never shown.
 */
export const PUBLIC_NAME = `COALESCE(
  CASE WHEN u.display_name NOT LIKE '%@%' THEN NULLIF(TRIM(u.display_name), '') END,
  CASE WHEN u.full_name NOT LIKE '%@%' THEN NULLIF(TRIM(u.full_name), '') END,
  NULLIF(u.username, ''), 'מטייל')`;
