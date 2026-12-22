export const CATEGORIES = [
    { id: 'טבע', icon: '🌿', label: 'טבע' },
    { id: 'מים', icon: '💧', label: 'מים ומעיינות' },
    { id: 'היסטוריה', icon: '🏛️', label: 'היסטוריה' },
    { id: 'נוף', icon: '🏔️', label: 'נוף ומצפה' },
    { id: 'חוף', icon: '🏖️', label: 'חוף וים' },
    { id: 'מחנאות', icon: '⛺', label: 'מחנאות' },
    { id: 'אוכל', icon: '🍽️', label: 'מסעדה / קפה' },
    { id: 'אחר', icon: '📌', label: 'אחר' },
];

/** Hero photo for Home and the landing page: Makhtesh Ramon, hosted with the app (CC BY-SA 4.0, credit required). */
export const HERO_IMAGE = {
  src: '/hero-makhtesh-ramon.jpg',
  credit: 'Makhtesh Ramon · Rhododendrites · CC BY-SA 4.0',
  creditUrl: 'https://commons.wikimedia.org/wiki/File:Makhtesh_Ramon_(50785).jpg',
} as const;

/**
 * Where users reach the team: contact, privacy, accessibility and account-deletion requests.
 * OWNER DECISION: a mailbox on routeril.com (e.g. a contact@ address) does not exist yet, so this is
 * the team's current address. Change it here once the domain mailbox is set up; every page reads it.
 */
export const CONTACT_EMAIL = 'routerappil@gmail.com';
