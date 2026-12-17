import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

import { shareLink } from './share';

const input = { title: 'מסלול', url: 'https://example.test/TripDetail?id=5' };
const writeText = vi.fn<(text: string) => Promise<void>>();

function setShare(fn: ((data: ShareData) => Promise<void>) | undefined) {
  Object.defineProperty(navigator, 'share', { value: fn, configurable: true, writable: true });
}

beforeEach(() => {
  writeText.mockReset().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  toast.success.mockReset();
  toast.error.mockReset();
});
afterEach(() => setShare(undefined));

describe('shareLink', () => {
  it('opens the share sheet synchronously, before any await', () => {
    const share = vi.fn().mockResolvedValue(undefined);
    setShare(share);
    void shareLink(input);
    // Called within the same tick as the click: Safari needs that.
    expect(share).toHaveBeenCalledWith({ title: input.title, url: input.url });
  });

  it('reports shared and copies nothing when the share succeeds', async () => {
    setShare(vi.fn().mockResolvedValue(undefined));
    await expect(shareLink(input)).resolves.toBe('shared');
    expect(writeText).not.toHaveBeenCalled();
  });

  it('stays quiet when the person closes the share sheet', async () => {
    setShare(vi.fn().mockRejectedValue(new DOMException('cancel', 'AbortError')));
    await expect(shareLink(input)).resolves.toBe('cancelled');
    expect(writeText).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('copies the link when the browser refuses the share sheet', async () => {
    setShare(vi.fn().mockRejectedValue(new DOMException('no', 'NotAllowedError')));
    await expect(shareLink(input)).resolves.toBe('copied');
    expect(writeText).toHaveBeenCalledWith(input.url);
    expect(toast.success).toHaveBeenCalled();
  });

  it('copies the link where there is no share sheet', async () => {
    setShare(undefined);
    await expect(shareLink(input)).resolves.toBe('copied');
    expect(writeText).toHaveBeenCalledWith(input.url);
  });

  it('says so when copying fails too', async () => {
    setShare(undefined);
    writeText.mockRejectedValue(new Error('denied'));
    await expect(shareLink(input)).resolves.toBe('failed');
    expect(toast.error).toHaveBeenCalled();
  });
});
