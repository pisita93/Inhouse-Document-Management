import { describe, it, expect } from 'vitest';
import { readCookie, sessionCookie, clearedSessionCookie } from '../src/auth/cookies.js';

describe('cookies', () => {
  it('reads one cookie among several', () => {
    expect(readCookie('a=1; dms_session=tok; b=2', 'dms_session')).toBe('tok');
  });

  it('returns null when missing', () => {
    expect(readCookie('a=1; b=2', 'dms_session')).toBeNull();
    expect(readCookie(undefined, 'dms_session')).toBeNull();
  });

  it('sessionCookie has the exact attributes', () => {
    expect(sessionCookie('tok')).toBe(
      'dms_session=tok; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000',
    );
  });

  it('clearedSessionCookie expires it', () => {
    const c = clearedSessionCookie();
    expect(c).toContain('Max-Age=0');
    expect(c.startsWith('dms_session=;')).toBe(true);
  });
});
