// "What's around me" on the map: asks the browser where the user is, only when they press the button.
// The position stays in memory. It is never written to the page address, so a copied link can't give it away.

import { haversineDistance } from '../api';
import { inIsrael } from './tripWizard';

export interface MyPosition {
  lat: number;
  lng: number;
  /** Metres the position may be off by. */
  accuracy: number;
  /** A new value for every press, so pressing again moves the map again. */
  at: number;
}

let last: MyPosition | null = null;
/** The last position found, for coming back to the map from a place page. */
export const lastPosition = () => last;

function reasonText(code: number): string {
  if (code === 1) return 'אין הרשאה למיקום. אפשר לאשר אותה בהגדרות הדפדפן ולנסות שוב.';
  if (code === 3) return 'איתור המיקום נמשך יותר מדי זמן. כדאי לנסות שוב.';
  return 'לא הצלחנו לאתר את המיקום. כדאי לבדוק שהמיקום פועל במכשיר.';
}

/** Rejects with an Error whose message is ready to show. */
export function findMe(): Promise<MyPosition> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) { reject(new Error('הדפדפן לא תומך באיתור מיקום.')); return; }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const me = { lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy, at: Date.now() };
        if (!inIsrael(me)) { reject(new Error('נראה שהמיקום שלך מחוץ לישראל, והמפה מציגה רק מקומות בארץ.')); return; }
        last = me;
        resolve(me);
      },
      err => reject(new Error(reasonText(err.code))),
      { enableHighAccuracy: true, timeout: 12_000, maximumAge: 30_000 },
    );
  });
}

export const metresFrom = (me: { lat: number; lng: number }, p: { latitude: number; longitude: number }) =>
  haversineDistance(me.lat, me.lng, p.latitude, p.longitude);

/** "350 מ׳", "3.2 ק״מ", "18 ק״מ". */
export function distanceText(metres: number): string {
  if (metres < 1000) return `${Math.max(10, Math.round(metres / 10) * 10)} מ׳`;
  const km = metres / 1000;
  return `${km < 9.95 ? Number(km.toFixed(1)) : Math.round(km)} ק״מ`;
}
