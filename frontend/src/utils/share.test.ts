import { describe, expect, it } from 'vitest';
import { communityShareTrip, placeShareText, tripShareText, tripShareUrl, tripSummaryLine, whatsappUrl, withLink } from './share';

const trip = {
  id: '42', name: 'יום בגליל', region: 'גליל עליון', total_duration_hours: 5.3,
  stops: [{ poi_name: 'נחל עמוד', arrival_time: '09:00' }, { poi_name: 'הר מירון', arrival_time: '' }],
};

describe('trip share', () => {
  it('builds the short link the server answers', () => {
    expect(tripShareUrl('42', 'https://x.app')).toBe('https://x.app/r/42');
    expect(tripShareUrl(7, 'https://x.app')).toBe('https://x.app/r/7');
  });

  it('credits the author of a community route', () => {
    const t = communityShareTrip({ id: 5, title: 'סובב כנרת', creator_username: 'dana', total_duration_hours: 3, locations: [{ name: 'טבחה' }], user_description: 'שקיעה מושלמת' });
    expect(t.id).toBe('5');
    const text = tripShareText(t);
    expect(text).toContain('מסלול של dana מקהילת ראוטר');
    expect(text).toContain('1. טבחה');
    expect(text).toContain('שקיעה מושלמת');
  });

  it('summarises region, stops and hours', () => {
    expect(tripSummaryLine(trip)).toBe('גליל עליון · 2 עצירות · כ-5.5 שעות');
    expect(tripSummaryLine({ id: '1', name: 'x', stops: [{ poi_name: 'a' }], total_duration_hours: 1 })).toBe('עצירה אחת · כשעה');
    expect(tripSummaryLine({ id: '1', name: 'x' })).toBe('');
  });

  it('lists stops with times and ends with the link line', () => {
    const text = tripShareText(trip);
    expect(text.split('\n')[0]).toBe('*יום בגליל*');
    expect(text).toContain('1. נחל עמוד (09:00)');
    expect(text).toContain('2. הר מירון');
    expect(text).not.toContain('הר מירון (');
    expect(text.endsWith('המסלול המלא עם מפה, זמנים וניווט:')).toBe(true);
  });

  it('caps the stop list', () => {
    const stops = Array.from({ length: 11 }, (_, i) => ({ poi_name: `מקום ${i + 1}` }));
    const text = tripShareText({ id: '1', name: 'ארוך', stops });
    expect(text).toContain('8. מקום 8');
    expect(text).not.toContain('9. מקום 9');
    expect(text).toContain('ועוד 3 עצירות');
  });

  it('shortens a long description', () => {
    const text = tripShareText({ id: '1', name: 'x', description: 'מילה '.repeat(80) });
    const desc = text.split('\n')[2];
    expect(desc.length).toBeLessThanOrEqual(141);
    expect(desc.endsWith('…')).toBe(true);
  });
});

describe('place share', () => {
  it('names the place with category and region', () => {
    expect(placeShareText({ name: 'עין גדי', category: 'מעיין', region: 'ים המלח' }).split('\n').slice(0, 2))
      .toEqual(['*עין גדי*', 'מעיין · ים המלח']);
  });
});

describe('whatsapp', () => {
  it('encodes the whole message with the link', () => {
    const url = whatsappUrl(withLink('*שלום*\nעולם', 'https://x.app/a?id=1'));
    expect(url.startsWith('https://wa.me/?text=')).toBe(true);
    expect(decodeURIComponent(url.slice('https://wa.me/?text='.length))).toBe('*שלום*\nעולם\nhttps://x.app/a?id=1');
  });
});
