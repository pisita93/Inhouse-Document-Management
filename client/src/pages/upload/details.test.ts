import { describe, it, expect } from 'vitest';
import { checkFile, checkShared, type SharedDetails } from './details.js';

const SHARED: SharedDetails = {
  type: 'contract',
  categoryId: '',
  tagNames: ['home'],
  currency: 'THB',
  shortNote: '',
  note: '',
};

describe('checkShared', () => {
  it('accepts what the server accepts', () => {
    expect(checkShared(SHARED)).toBeNull();
  });

  it.each([
    [{ tagNames: ['2026/01'] }, 'Tags can only have letters, digits, spaces, _ and -.'],
    [{ tagNames: ['x'.repeat(41)] }, 'A tag can have up to 40 characters.'],
    [{ tagNames: Array.from({ length: 21 }, (_, i) => `t${i}`) }, 'Use up to 20 tags.'],
    [{ note: 'x'.repeat(2001) }, 'The note can have up to 2,000 characters.'],
    [{ type: '' }, 'Choose a type.'],
    [{ categoryId: 'nope' }, 'Check this field: Category.'],
  ])('%o', (change, message) => {
    expect(checkShared({ ...SHARED, ...change })).toBe(message);
  });
});

describe('checkFile', () => {
  it('refuses a date the server would refuse', () => {
    const file = { documentName: 'a', invoiceDate: '202026-01-02', amountMajor: '1' };
    expect(checkFile(file, true)).toEqual({ invoiceDate: 'Enter a date' });
    expect(checkFile(file, false)).toEqual({});
  });
});
