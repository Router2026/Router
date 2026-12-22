import { describe, expect, it, vi } from 'vitest';
import { isValidEmail, withTimeout, routeNameError, ROUTE_NAME_MAX } from './validation';

describe('isValidEmail', () => {
  it('accepts normal addresses', () => {
    expect(isValidEmail('dana@example.com')).toBe(true);
    expect(isValidEmail(' dana.k+trips@mail.co.il ')).toBe(true);
  });
  it('rejects broken ones', () => {
    for (const e of ['', 'dana', 'dana@', '@x.com', 'dana@x', 'da na@x.com', 'dana@@x.com', 'dana@x..com']) {
      expect(isValidEmail(e), e).toBe(false);
    }
  });
});

describe('withTimeout', () => {
  it('rejects with TIMEOUT when the promise is slow', async () => {
    vi.useFakeTimers();
    const p = withTimeout(new Promise(() => {}), 1000);
    vi.advanceTimersByTime(1001);
    await expect(p).rejects.toMatchObject({ code: 'TIMEOUT' });
    vi.useRealTimers();
  });
  it('passes the value through', async () => {
    await expect(withTimeout(Promise.resolve(5), 1000)).resolves.toBe(5);
  });
});

describe('routeNameError', () => {
  it('needs 2 to ROUTE_NAME_MAX characters after trimming', () => {
    expect(routeNameError('   ')).not.toBeNull()
    expect(routeNameError('א')).not.toBeNull()
    expect(routeNameError('א'.repeat(ROUTE_NAME_MAX + 1))).not.toBeNull()
    expect(routeNameError('  טיול בגליל ')).toBeNull()
  })
})
