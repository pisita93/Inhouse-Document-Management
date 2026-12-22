import { describe, it, expect, vi, afterEach } from 'vitest';
import { isBackupDue, startBackupSchedule } from '../src/backup/schedule.js';
import { NOT_CONFIGURED, type BackupService } from '../src/backup/service.js';

/** Local time on 14, 15, … January 2026. */
const at = (day: number, hour: number, minute = 0): Date => new Date(2026, 0, day, hour, minute);

describe('isBackupDue', () => {
  it.each([
    ['done tonight', at(15, 23), at(15, 2, 1), null, false],
    ['before 02:00', at(15, 1, 59), at(14, 2, 1), null, false],
    ['at 02:00', at(15, 2), at(14, 2, 1), null, true],
    ['after missed nights', at(15, 12), at(12, 2, 1), null, true],
    ['never backed up', at(15, 1), null, null, true],
    ['failed 59 minutes ago', at(15, 2, 59), at(14, 2, 1), at(15, 2), false],
    ['failed an hour ago', at(15, 3), at(14, 2, 1), at(15, 2), true],
  ])('%s', (_name, now, lastSuccessAt, lastAttemptAt, expected) => {
    expect(isBackupDue(now, lastSuccessAt, lastAttemptAt)).toBe(expected);
  });
});

describe('startBackupSchedule', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  function fakeService() {
    let attemptedAt: Date | null = null;
    const run = vi.fn(() => {
      attemptedAt = new Date();
      return Promise.resolve();
    });
    const service: BackupService = {
      run,
      status: () => ({ ...NOT_CONFIGURED, configured: true }),
      lastAttemptAt: () => attemptedAt,
    };
    return { service, run };
  }

  it('checks every minute, retries hourly, and stop() ends it', () => {
    vi.useFakeTimers({ now: at(15, 12) });
    const { service, run } = fakeService();
    const stop = startBackupSchedule(service);
    expect(run).not.toHaveBeenCalled();

    vi.advanceTimersByTime(60_000);
    expect(run).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(59 * 60_000);
    expect(run).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(60_000);
    expect(run).toHaveBeenCalledTimes(2);

    stop();
    vi.advanceTimersByTime(24 * 60 * 60_000);
    expect(run).toHaveBeenCalledTimes(2);
  });
});
