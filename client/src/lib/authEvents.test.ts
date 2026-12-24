import { describe, it, expect, vi } from 'vitest';
import {
  notifyForbidden,
  notifyUnauthenticated,
  onForbidden,
  onUnauthenticated,
} from './authEvents.js';
import { apiErrorFromBody } from './apiError.js';

describe('authEvents', () => {
  it('notifies listeners and stops after unsubscribe', () => {
    const first = vi.fn();
    const second = vi.fn();
    const offFirst = onUnauthenticated(first);
    const offSecond = onUnauthenticated(second);

    notifyUnauthenticated();
    offFirst();
    notifyUnauthenticated();
    offSecond();

    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(2);
  });

  it('keeps the two events apart', () => {
    const signedOut = vi.fn();
    const forbidden = vi.fn();
    const off = [onUnauthenticated(signedOut), onForbidden(forbidden)];
    notifyForbidden();
    expect(signedOut).not.toHaveBeenCalled();
    expect(forbidden).toHaveBeenCalledTimes(1);
    off.forEach((stop) => stop());
  });

  it('only a 403 for lack of rights says so, not one for a request from another site', () => {
    const forbidden = vi.fn();
    const off = onForbidden(forbidden);
    apiErrorFromBody({ error: { code: 'FORBIDDEN_ORIGIN', message: '' } }, 403, '');
    expect(forbidden).not.toHaveBeenCalled();
    apiErrorFromBody({ error: { code: 'FORBIDDEN', message: '' } }, 403, '');
    expect(forbidden).toHaveBeenCalledTimes(1);
    off();
  });
});
