import { describe, it, expect } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ConfirmHost } from './ConfirmDialog';
import { askConfirm } from '../utils/confirm';

describe('askConfirm + ConfirmHost', () => {
  it('resolves true when the confirm button is pressed', async () => {
    render(<ConfirmHost />);
    let p!: Promise<boolean>;
    act(() => { p = askConfirm({ message: 'לצאת מהתוכנית?', confirmText: 'יציאה' }); });
    expect(await screen.findByText('לצאת מהתוכנית?')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'יציאה' }));
    await expect(p).resolves.toBe(true);
    expect(screen.queryByText('לצאת מהתוכנית?')).not.toBeInTheDocument();
  });

  it('resolves false on cancel', async () => {
    render(<ConfirmHost />);
    let p!: Promise<boolean>;
    act(() => { p = askConfirm('למחוק?'); });
    await userEvent.click(await screen.findByRole('button', { name: 'ביטול' }));
    await expect(p).resolves.toBe(false);
  });

  it('a second request cancels the first instead of leaving it hanging', async () => {
    render(<ConfirmHost />);
    let first!: Promise<boolean>;
    act(() => { first = askConfirm('ראשון'); });
    act(() => { void askConfirm('שני'); });
    await expect(first).resolves.toBe(false);
    expect(await screen.findByText('שני')).toBeInTheDocument();
  });
});
