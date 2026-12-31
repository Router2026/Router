import { expect, it } from 'vitest';
import { creatorName, nameOf } from './publicName';

it('shows the display name, and the username only without one', () => {
  expect(nameOf({ author_name: 'דנה כהן', username: 'dana1' })).toBe('דנה כהן');
  expect(nameOf({ author_name: ' ', username: 'dana1' })).toBe('dana1');
  expect(creatorName({ creator_name: 'דנה כהן', creator_username: 'dana1' })).toBe('דנה כהן');
  expect(creatorName({ creator_username: 'dana1' })).toBe('dana1');
  expect(creatorName({})).toBe('מטייל');
});
