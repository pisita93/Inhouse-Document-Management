import { describe, it, expect } from 'vitest';
import { errorMessage } from './errors.js';

describe('errorMessage', () => {
  it('maps a known code to a readable sentence', () => {
    expect(errorMessage({ code: 'NAME_TAKEN', message: 'category already exists' })).toBe(
      'That name is already in use. Choose a different one.',
    );
    expect(errorMessage({ code: 'UNSUPPORTED_MEDIA_TYPE', message: 'x' })).toMatch(
      /isn't supported/,
    );
  });

  it('uses a context-specific override when given', () => {
    expect(
      errorMessage(
        { code: 'NAME_TAKEN', message: 'x' },
        { NAME_TAKEN: 'A tag with that name exists.' },
      ),
    ).toBe('A tag with that name exists.');
  });

  it('falls back to the server message for unknown codes', () => {
    expect(errorMessage({ code: 'SOMETHING', message: 'Server said no' })).toBe('Server said no');
  });

  it('handles Error instances, strings and unknown values', () => {
    expect(errorMessage(new Error('boom'))).toBe('boom');
    expect(errorMessage('plain')).toBe('plain');
    expect(errorMessage(undefined)).toBe('Something went wrong. Try again.');
    expect(errorMessage({ code: 'X' })).toBe('Something went wrong. Try again.');
  });
});
