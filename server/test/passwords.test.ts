import { describe, it, expect } from 'vitest';
import { hashPassword, verifyPassword, burnPasswordCheck } from '../src/auth/passwords.js';

describe('passwords', () => {
  it('verifies the password it hashed', async () => {
    expect(await verifyPassword('secret12', await hashPassword('secret12'))).toBe(true);
  });

  it('rejects a different password', async () => {
    expect(await verifyPassword('other-pass', await hashPassword('secret12'))).toBe(false);
  });

  it('keeps surrounding spaces significant', async () => {
    expect(await verifyPassword('secret12', await hashPassword(' secret12 '))).toBe(false);
  });

  it('salts each hash', async () => {
    const a = await hashPassword('secret12');
    const b = await hashPassword('secret12');
    expect(a).not.toBe(b);
    expect(await verifyPassword('secret12', a)).toBe(true);
    expect(await verifyPassword('secret12', b)).toBe(true);
  });

  it('uses the documented format', async () => {
    expect(await hashPassword('secret12')).toMatch(
      /^scrypt\$\d+\$\d+\$\d+\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/,
    );
  });

  it('returns false for a malformed stored hash', async () => {
    expect(await verifyPassword('secret12', 'nonsense')).toBe(false);
  });

  it('returns false for absurd cost parameters instead of throwing', async () => {
    const salt = Buffer.alloc(16).toString('base64');
    const key = Buffer.alloc(64).toString('base64');
    expect(await verifyPassword('x', `scrypt$4294967296$8$1$${salt}$${key}`)).toBe(false);
    expect(await verifyPassword('x', `scrypt$16384$99999$99999$${salt}$${key}`)).toBe(false);
  });

  it('burnPasswordCheck resolves without a result', async () => {
    await expect(burnPasswordCheck('whatever')).resolves.toBeUndefined();
  });
});
