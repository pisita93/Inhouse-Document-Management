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

  it('words the sign-in and session errors', () => {
    expect(errorMessage({ code: 'BAD_CREDENTIALS' })).toBe('Wrong username or password.');
    expect(errorMessage({ code: 'UNAUTHENTICATED' })).toBe(
      'Your session has ended. Sign in again.',
    );
    expect(errorMessage({ code: 'FORBIDDEN_ORIGIN' })).toBe(
      'This request came from another site and was blocked.',
    );
  });

  it('words the own-password refusal', () => {
    expect(errorMessage({ code: 'USE_CHANGE_PASSWORD', message: 'x' })).toBe(
      'Change your own password in Settings → Accounts.',
    );
  });

  it('words the refusal of a file that is stored already', () => {
    expect(errorMessage({ code: 'SAME_FILE', message: 'x' })).toBe(
      'This is the file the document already has.',
    );
    expect(errorMessage({ code: 'DUPLICATE_FILE', message: 'x' })).toBe(
      'This file is already stored.',
    );
  });

  it('passes on the advice about an .xls that is a web page', () => {
    const advice = 'This .xls file is really a web page. Open it in Excel and save it as .xlsx.';
    expect(errorMessage({ code: 'OFFICE_WEB_PAGE', message: advice })).toBe(advice);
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

describe('messages about rights', () => {
  it.each([
    ['FORBIDDEN', 'Only admins can do this.'],
    ['LAST_ADMIN', 'There must be at least one admin.'],
    ['UNKNOWN_OR_DISABLED_CATEGORY', "This category can't be used any more. Choose another one."],
  ])('%s', (code, text) => {
    expect(errorMessage({ code, message: 'x' })).toBe(text);
  });
});
