import { afterEach, describe, it, expect, vi } from 'vitest';
import {
  formatBytes,
  formatDate,
  formatDateTime,
  formatMoney,
  formatTimeLeft,
  todayISO,
} from './format.js';

describe('formatMoney', () => {
  it('groups digits and keeps two decimals with the currency code', () => {
    expect(formatMoney(123456789, 'THB')).toBe('1,234,567.89 THB');
  });

  it('formats small amounts', () => {
    expect(formatMoney(19999, 'USD')).toBe('199.99 USD');
    expect(formatMoney(0, 'EUR')).toBe('0.00 EUR');
  });

  it('returns an em dash when amount or currency is missing', () => {
    expect(formatMoney(null, 'THB')).toBe('—');
    expect(formatMoney(100, null)).toBe('—');
    expect(formatMoney(undefined, undefined)).toBe('—');
  });
});

describe('formatDate', () => {
  it('formats a date-only ISO string without shifting the day', () => {
    expect(formatDate('2026-04-15')).toBe('15 Apr 2026');
    expect(formatDate('2026-01-01')).toBe('1 Jan 2026');
    expect(formatDate('2026-09-30')).toBe('30 Sep 2026');
  });

  it('formats a full timestamp by its date', () => {
    expect(formatDate('2026-12-15T10:00:00.000Z')).toMatch(/15 Dec 2026/);
  });

  it('returns an em dash for empty values and echoes unparseable input', () => {
    expect(formatDate(null)).toBe('—');
    expect(formatDate('')).toBe('—');
    expect(formatDate('not a date')).toBe('not a date');
  });
});

describe('formatDateTime', () => {
  it('includes date and 24h time', () => {
    expect(formatDateTime('2026-12-15T14:02:00')).toMatch(/15 Dec 2026, 14:02/);
  });

  it('returns an em dash for empty values and echoes unparseable input', () => {
    expect(formatDateTime(null)).toBe('—');
    expect(formatDateTime('nope')).toBe('nope');
  });
});

describe('formatTimeLeft', () => {
  const now = new Date('2026-03-01T00:00:00.000Z');
  it.each([
    ['2026-03-30T23:59:59.000Z', '30 days left'],
    ['2026-03-03T00:00:00.000Z', '2 days left'],
    ['2026-03-02T06:00:00.000Z', '1 day left'],
    ['2026-03-01T23:59:00.000Z', 'Less than a day left'],
    ['2026-02-28T00:00:00.000Z', 'Less than a day left'],
  ])('%s', (until, expected) => {
    expect(formatTimeLeft(until, now)).toBe(expected);
  });
});

describe('formatBytes', () => {
  it('uses bytes below 1 KB', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(812)).toBe('812 B');
  });

  it('uses one decimal for KB, MB and GB', () => {
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(14.2 * 1024 * 1024)).toBe('14.2 MB');
    expect(formatBytes(3 * 1024 ** 3)).toBe('3.0 GB');
  });
});

describe('todayISO', () => {
  const zone = process.env.TZ;
  afterEach(() => {
    vi.useRealTimers();
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  });

  it.each([
    ['Asia/Bangkok', '2026-12-22'],
    ['America/New_York', '2026-12-21'],
  ])("is the date where the user is, not London's (%s)", (tz, expected) => {
    process.env.TZ = tz;
    vi.useFakeTimers({ now: new Date('2026-12-21T23:30:00.000Z'), toFake: ['Date'] });
    expect(todayISO()).toBe(expected);
  });
});
