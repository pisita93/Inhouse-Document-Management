import { describe, it, expect } from 'vitest';
import { isAnswerLost, storedCopyFrom } from './uploadErrors.js';

describe('storedCopyFrom', () => {
  const fields = { documentId: 'd1', documentName: 'Lease 2026' };

  it('reads which document has the file', () => {
    expect(storedCopyFrom({ code: 'DUPLICATE_FILE', fields })).toEqual(fields);
  });

  it.each([
    ['another error', { code: 'VALIDATION', fields }],
    ['no fields', { code: 'DUPLICATE_FILE' }],
    ['a missing id', { code: 'DUPLICATE_FILE', fields: { documentName: 'Lease 2026' } }],
    ['something that is not an error', undefined],
  ])('gives null for %s', (_name, err) => {
    expect(storedCopyFrom(err)).toBeNull();
  });
});

describe('isAnswerLost', () => {
  it.each([
    ['the connection dropped after the last byte', { code: 'NETWORK' }, true, true],
    ['the connection dropped before that', { code: 'NETWORK' }, false, false],
    ['the proxy gave up', { code: 'INTERNAL', status: 504 }, false, true],
    ["the server's own error", { code: 'INTERNAL', status: 500 }, true, false],
    ['a refusal', { code: 'DUPLICATE_FILE', status: 409 }, true, false],
    ['something that is not an error', undefined, true, false],
  ])('%s', (_name, err, isSent, expected) => {
    expect(isAnswerLost(err, isSent)).toBe(expected);
  });
});
