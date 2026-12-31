import { expect, it } from 'vitest';
import { instagramHandle, profilePath, webUrl } from './profileLinks';

it('links to a profile by username, never by an email', () => {
  expect(profilePath('hasayir', 5)).toBe('/u/hasayir');
  expect(profilePath('dana@x.com', 5)).toBe('/profile/5');
  expect(profilePath(null, 5)).toBe('/profile/5');
});

it('opens only web links', () => {
  expect(webUrl('mysite.co.il')).toBe('https://mysite.co.il/');
  expect(webUrl('http://a.com/x')).toBe('http://a.com/x');
  expect(webUrl('a.com:8080')).toBe('https://a.com:8080/');
  for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'שלום', '', null]) expect(webUrl(bad)).toBeNull();
});

it('reads an Instagram name however it was typed', () => {
  for (const v of ['@dana.k', 'dana.k', 'https://www.instagram.com/dana.k/?hl=he']) expect(instagramHandle(v)).toBe('dana.k');
  expect(instagramHandle('a b')).toBeNull();
});
