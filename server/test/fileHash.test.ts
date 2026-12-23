import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { hashBuffer, hashStream } from '../src/storage/fileHash.js';

const wholeHash = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex');

describe('hashBuffer', () => {
  it.each([0, 1, 3, 10])('gives the hash of all %i bytes, in chunks of 3', async (size) => {
    const bytes = Buffer.from('0123456789').subarray(0, size);
    expect(await hashBuffer(bytes, 3)).toBe(wholeHash(bytes));
  });

  it('uses the whole buffer when no chunk size is given', async () => {
    const bytes = Buffer.from('a contract');
    expect(await hashBuffer(bytes)).toBe(wholeHash(bytes));
  });

  it('gives other work a turn between chunks', async () => {
    const order: string[] = [];
    setImmediate(() => order.push('other work'));
    await hashBuffer(Buffer.alloc(10), 3);
    order.push('hash');
    expect(order).toEqual(['other work', 'hash']);
  });
});

describe('hashStream', () => {
  it('gives the same hash as the whole buffer', async () => {
    const parts = [Buffer.from('012'), Buffer.from('3456'), Buffer.from('789')];
    expect(await hashStream(Readable.from(parts))).toBe(wholeHash(Buffer.concat(parts)));
  });

  it('rejects when the file cannot be read', async () => {
    const broken = new Readable({
      read() {
        this.destroy(new Error('disk error'));
      },
    });
    await expect(hashStream(broken)).rejects.toThrow('disk error');
  });
});
