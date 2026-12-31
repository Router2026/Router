// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { expect, it } from 'vitest';
import { ApiError } from '../api';
import AiLimitNotice, { isAiLimit } from './AiLimitNotice';

it('knows an AI limit from other errors', () => {
  expect(isAiLimit(new ApiError('x', 'AI_QUOTA', 429))).toBe(true);
  expect(isAiLimit(new ApiError('x', 'RATE_LIMITED', 429))).toBe(false);
});

it('offers what stays free, and never a purchase or a price', () => {
  const { container } = render(<MemoryRouter><AiLimitNotice error={new ApiError('נגמרו התכנונים החודש', 'AI_QUOTA', 429)} /></MemoryRouter>);
  expect(screen.getByRole('alert')).toHaveTextContent('נגמרו התכנונים החודש');
  expect(screen.getByRole('link', { name: 'לבנות מסלול ידנית' })).toHaveAttribute('href', '/RouteGenerator');
  expect(container.textContent).not.toMatch(/₪|\$|קנייה|לקנות|לרכוש/);
});
