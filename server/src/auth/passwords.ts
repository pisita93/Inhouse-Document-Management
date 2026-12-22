import crypto from 'node:crypto';

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SALT_BYTES = 16;
const KEY_BYTES = 64;

// Bounds applied to a stored hash before it is trusted, so a corrupt row can't make a sign-in
// allocate gigabytes or burn minutes of CPU.
const MAX_N = 65536;
const MAX_R = 16;
const MAX_P = 4;
const MAX_MEMORY_BYTES = 128 * 1024 * 1024;

function deriveKey(
  password: string,
  salt: Buffer,
  n: number,
  r: number,
  p: number,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(
      password,
      salt,
      KEY_BYTES,
      { N: n, r, p, maxmem: MAX_MEMORY_BYTES },
      (err, key) => (err ? reject(err) : resolve(key)),
    );
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(SALT_BYTES);
  const key = await deriveKey(password, salt, SCRYPT_N, SCRYPT_R, SCRYPT_P);
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString('base64')}$${key.toString('base64')}`;
}

function parseDigits(value: string): number {
  return /^\d+$/.test(value) ? Number(value) : NaN;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 6) return false;
  const [scheme = '', nText = '', rText = '', pText = '', saltText = '', keyText = ''] = parts;
  if (scheme !== 'scrypt') return false;
  const n = parseDigits(nText);
  const r = parseDigits(rText);
  const p = parseDigits(pText);
  const validN = Number.isInteger(n) && n >= 2 && n <= MAX_N && (n & (n - 1)) === 0;
  const validR = Number.isInteger(r) && r >= 1 && r <= MAX_R;
  const validP = Number.isInteger(p) && p >= 1 && p <= MAX_P;
  if (!validN || !validR || !validP) return false;
  const salt = Buffer.from(saltText, 'base64');
  const expected = Buffer.from(keyText, 'base64');
  if (salt.length === 0 || expected.length !== KEY_BYTES) return false;
  try {
    const actual = await deriveKey(password, salt, n, r, p);
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

/** Costs the same as a verify; used when the username is unknown so timing doesn't reveal it. */
export async function burnPasswordCheck(password: string): Promise<void> {
  await deriveKey(password, Buffer.alloc(SALT_BYTES), SCRYPT_N, SCRYPT_R, SCRYPT_P);
}
