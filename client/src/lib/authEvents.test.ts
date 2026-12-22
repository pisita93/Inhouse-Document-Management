import { describe, it, expect, vi } from 'vitest';
import { notifyUnauthenticated, onUnauthenticated } from './authEvents.js';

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
});
